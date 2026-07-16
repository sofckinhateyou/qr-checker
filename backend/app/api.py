from fastapi import APIRouter, HTTPException
import httpx
import os
import logging # Добавим логирование
from typing import Dict, Any


# Настроим логирование
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

router = APIRouter()

# --- Настройки вебхука Bitrix24 (из переменных окружения, см. .env) ---
HOOK_BASE_URL = os.getenv("BITRIX24_HOOK_BASE_URL", "https://lk.tgmu.ru")
USER_ID = os.getenv("BITRIX24_USER_ID")
WEBHOOK_KEY = os.getenv("BITRIX24_WEBHOOK_KEY")
METHOD = os.getenv("BITRIX24_METHOD", "pass.validate")

# Проверяем обязательные переменные при старте — лучше упасть сразу
# с понятной ошибкой, чем получать 500 на каждом запросе.
if not USER_ID or not WEBHOOK_KEY:
    raise RuntimeError(
        "Не заданы переменные окружения BITRIX24_USER_ID и/или BITRIX24_WEBHOOK_KEY. "
        "Проверьте файл .env и секцию env_file в docker-compose.yml."
    )

async def call_bitrix24_webhook_api(method: str, user_id: str, webhook_key: str, params: Dict[str, Any]) -> Dict[str, Any]:
    """
    Выполняет вызов API Bitrix24 через вебхук.
    URL формируется как: {HOOK_BASE_URL}/rest/{user_id}/{webhook_key}/{method}
    """
    url = f"{HOOK_BASE_URL}/rest/{user_id}/{webhook_key}/{method}"
    logger.info(f"Попытка подключения к: {url} с параметрами: {params}") # Логируем URL и параметры

    try:
        # Используем httpx для асинхронного HTTP-запроса
        # verify=False для отключения проверки SSL
        async with httpx.AsyncClient(timeout=30.0, verify=False) as client:
            logger.info("Создан httpx клиент с verify=False") # Логируем создание клиента
            response = await client.post(url, json=params)
            logger.info(f"Получен ответ: статус {response.status_code}") # Логируем статус
            response.raise_for_status()
            logger.info("Тело ответа до парсинга JSON") # Логируем перед парсингом
            json_data = response.json()
            logger.info(f"JSON ответа: {json_data}") # Логируем тело
            return json_data
    except httpx.TimeoutException as e:
        logger.error(f"Таймаут запроса к Bitrix24: {e}")
        raise HTTPException(status_code=408, detail="Таймаут запроса к серверу Bitrix24")
    except httpx.RequestError as e:
        logger.error(f"Ошибка запроса к Bitrix24 через вебхук: {e}")
        raise HTTPException(status_code=503, detail=f"Ошибка подключения к серверу Bitrix24: {str(e)}")
    except httpx.HTTPStatusError as e:
        logger.error(f"HTTP ошибка от Bitrix24: {e.response.status_code} - {e.response.text}")
        try:
            error_detail = e.response.json()
        except Exception:
            error_detail = e.response.text
        raise HTTPException(status_code=e.response.status_code, detail=error_detail)
    except Exception as e:
        logger.error(f"Неожиданная ошибка при обработке ответа от Bitrix24: {e}")
        raise HTTPException(status_code=500, detail=f"Ошибка при обработке ответа от Bitrix24: {str(e)}")


@router.post("/validate")
async def validate_scan(payload: Dict[str, str]):
    """
    Принимает хэш от фронтенда, делает запрос к Bitrix24 через вебхук, возвращает результат.
    """
    hash_value = payload.get("hash")

    if not hash_value:
        raise HTTPException(status_code=400, detail="Поле 'hash' обязательно")

    logger.info(f"Получен хэш для проверки: {hash_value}") # Логируем полученный хэш

    bitrix_params = {"hash": hash_value}

    try:
        bitrix_response = await call_bitrix24_webhook_api(METHOD, USER_ID, WEBHOOK_KEY, bitrix_params)
    except HTTPException:
        # Если в call_bitrix24_webhook_api уже выброшено HTTPException, пробрасываем дальше
        raise
    except Exception as e:
        # На всякий случай, если произошла другая ошибка
        logger.error(f"Неожиданная ошибка при вызове API Bitrix24: {e}")
        raise HTTPException(status_code=500, detail="Внутренняя ошибка при обращении к Bitrix24")

    logger.info(f"Получен ответ от Bitrix24: {bitrix_response}") # Логируем полученный ответ

    result_data = bitrix_response.get("result", bitrix_response)

    if isinstance(result_data, dict):
        is_ok = result_data.get("ok")
        error_code = result_data.get("error")
        data = result_data.get("data", {})

        if is_ok:
            return {
                "ok": True,
                "data": data
            }
        elif error_code:
            return {
                "ok": False,
                "error": error_code,
                "data": data
            }
        else:
            logger.warning(f"Неожиданная структура ответа от Bitrix24: {result_data}")
            raise HTTPException(status_code=502, detail="Получен неожиданный ответ от сервера Bitrix24")
    else:
        logger.warning(f"Ответ от Bitrix24 не является объектом: {result_data}")
        raise HTTPException(status_code=502, detail="Получен неожиданный ответ от сервера Bitrix24")

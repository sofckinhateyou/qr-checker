# Используем официальный образ Python
FROM python:3.11-slim

# Устанавливаем рабочую директорию в контейнере
WORKDIR /app

# Копируем файл зависимостей
COPY ./backend/requirements.txt .

# Устанавливаем зависимости
RUN pip install --no-cache-dir -r requirements.txt

# Копируем исходный код приложения FastAPI
COPY ./backend/app ./app

# --- Добавлено: копируем SSL-сертификаты ---
COPY key.pem cert.pem ./
# --- Конец добавления ---

# Копируем статические файлы (фроненд) из корня проекта (где находится docker-compose.yml)
# Контекст сборки - корень проекта, поэтому static/ ищется в корне
COPY static/ ./static

# Открываем порт, на котором будет работать приложение
EXPOSE 8000

# --- Изменено: запуск uvicorn с SSL ---
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--ssl-keyfile", "./key.pem", "--ssl-certfile", "./cert.pem", "--reload"]
# --- Конец изменения ---
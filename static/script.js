// --- Настройки ---
// Указываем URL вашего бэкенда (контейнера)
const BACKEND_API_BASE = ""; // Замените, если бэкенд запущен на другом порту или хосте
const VALIDATE_ENDPOINT = "/validate";

// --- Вспомогательные функции (скопированы из Electron-кода, но без node.js специфики) ---
function isHex64(s) {
  return typeof s === "string" && /^[a-f0-9]{64}$/i.test(s.trim());
}

function normalizeHash(s) {
  if (!s) return "";
  return s.trim().toLowerCase();
}

function parseScanToHash(raw) {
  const s = (raw || "").trim();

  // 1) Чистый hash
  if (isHex64(s)) return normalizeHash(s);

  // 2) QR-ссылка с параметром hash или h
  try {
    const u = new URL(s);
    const h = u.searchParams.get("hash") || u.searchParams.get("h");
    if (isHex64(h)) return normalizeHash(h);
  } catch (_) {
    // не URL
  }

  return ""; // не смогли распознать
}

// --- Функции для работы с DOM ---
function paint(state, title, sub, meta = []) {
  const result = document.getElementById("result");
  const body = document.body;
  const stateNames = {
    ok: "ДЕЙСТВИТЕЛЕН",
    warn: "ОЖИДАЕТ НАЧАЛА",
    fail: "НЕДЕЙСТВИТЕЛЕН",
    neutral: "ОЖИДАНИЕ"
  };
  const symbols = { ok: "✓", warn: "!", fail: "×", neutral: "…" };

  result.className = `result-panel ${state}`;
  body.className = `state-${state}`;

  const resultContent = result.querySelector(".result-content");
  const symbol = document.getElementById("resultSymbol");
  const titleNode = result.querySelector(".big");
  const subNode = result.querySelector(".sub");
  const stateNode = document.getElementById("resultState");
  const metaNode = result.querySelector(".meta");

  symbol.textContent = symbols[state] || "•";
  titleNode.textContent = title;
  subNode.textContent = sub || "";
  stateNode.textContent = stateNames[state] || "РЕЗУЛЬТАТ";

  metaNode.replaceChildren();
  meta.forEach(value => {
    const chip = document.createElement("div");
    chip.className = "chip";
    chip.textContent = String(value);
    metaNode.appendChild(chip);
  });
}

function showRaw(obj){
  const $raw = document.getElementById("raw");
  try{
    $raw.textContent = typeof obj === "string" ? obj : JSON.stringify(obj, null, 2);
  } catch{
    $raw.textContent = String(obj);
  }
}

// --- Вспомогательные функции для отображения данных ---
function buildPassChips(d) {
  const chips = [];
  if (!d || typeof d !== "object") return chips;

  // d - это объект с данными пропуска, полученный от бэкенда
  // Структура: { elementId: ..., uid: ..., hash: ..., status: ..., validFrom: ..., validTo: ..., payload: {...}, ... }

  // Извлекаем вложенный payload из payload (если он есть)
  const innerPayload = d.payload?.payload || d.payload || {};

  // 1) КАТЕГОРИЯ / ИНИЦИАТОР
  if (innerPayload.whoPass) {
    chips.push("Категория: " + innerPayload.whoPass);
  }
  if (innerPayload.initiator) {
    chips.push("Инициатор: " + innerPayload.initiator);
  }

  // 2) КОМУ ВЫДАН ПРОПУСК (один или несколько)
  const holders = [];

  if (Array.isArray(innerPayload.holders) && innerPayload.holders.length > 0) {
    innerPayload.holders.forEach(h => {
      if (h && typeof h === "string") holders.push(h.trim());
    });
  }

  // fallback на старое поле target
  if (holders.length === 0 && innerPayload.target) {
    holders.push(String(innerPayload.target).trim());
  }

  if (holders.length > 0) {
    chips.push("Получатель: " + holders.join(", "));
  }

  // 3) Остальные поля (из innerPayload)
  if (innerPayload.reason) {
    chips.push("Причина: " + innerPayload.reason);
  }
  if (innerPayload.cargo) {
    chips.push("Внос/вынос материальных ценностей: " + innerPayload.cargo);
  }
  if (innerPayload.building) {
    chips.push("Здание: " + innerPayload.building);
  }

  // 4) Период действия (берём сначала из innerPayload, потом из самого d на всякий случай)
  const validFrom = innerPayload.validFrom || d.validFrom || "";
  const validTo   = innerPayload.validTo   || d.validTo   || "";

  if (validFrom || validTo) {
    chips.push(
      "Период действия: " +
      (validFrom ? "с " + validFrom : "") +
      (validTo   ? " по " + validTo   : "")
    );
  }

  // 5) Служебная информация (из самого d)
  if (d.elementId) {
    chips.push("Номер записи: " + d.elementId);
  }
  if (d.hash) {
    chips.push("Хэш: " + String(d.hash).slice(0,16) + "…");
  }

  return chips;
}

function drawSuccess(d){
  const title = "Пропуск действителен";
  const sub   = "Доступ разрешён";

  // Передаём в buildPassChips сам объект d, который уже содержит данные пропуска
  // Структура: { elementId: ..., uid: ..., hash: ..., payload: { header: {...}, payload: {...} }, ... }
  const chips = buildPassChips(d);

  paint("ok", title, sub, chips);
  // const sndOk = new Audio("audio/mp3;base64,...");
  // try{ sndOk.currentTime = 0; sndOk.play().catch(()=>{}); }catch{}
}

function drawKnownFail(code, row){
  let title, sub, state;

  switch(code){
    case "EXPIRED":
      state = "fail";
      title = "Срок действия пропуска истёк";
      sub   = "Обратитесь к ответственному";
      break;
    case "BEFORE_START":
      state = "warn";
      title = "Пропуск ещё не вступил в силу";
      sub   = "Дождитесь начала действия";
      break;
    case "REVOKED_OR_INACTIVE":
      state = "fail";
      title = "Пропуск отозван";
      sub   = "";
      break;
    case "NOT_FOUND":
      state = "fail";
      title = "Пропуск не найден";
      sub   = "Проверьте QR";
      break;
    case "NETWORK_ERROR":
      state = "fail";
      title = "Ошибка соединения";
      sub   = "Проверьте подключение к интернету или доступность сервера";
      break;
    default:
      state = "fail";
      title = "Пропуск недействителен";
      sub   = code || "Ошибка";
      break;
  }

  const chips = buildPassChips(row || {});
  paint(state, title, sub, chips);
  // const sndFail = new Audio("audio/mp3;base64,...");
  // try{ sndFail.currentTime = 0; sndFail.play().catch(()=>{}); }catch{}
}

async function validate(raw){
  const $input = document.getElementById("manualInput");
  paint("neutral", "Выполняется проверка", "Получаем сведения о пропуске…");
  showRaw({sending: raw});

  try {
    // Отправляем запрос на ваш бэкенд (теперь по HTTPS)
    const response = await fetch(`${BACKEND_API_BASE}${VALIDATE_ENDPOINT}`, { // Используем обновлённый BACKEND_API_BASE
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ hash: raw }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: "Failed to parse error response" }));
      throw new Error(`HTTP error! status: ${response.status}, details: ${JSON.stringify(errorData)}`);
    }

    const result = await response.json();

    if (result.ok && result.data) {
      drawSuccess(result.data);
    } else if (result.error) {
      drawKnownFail(result.error, result.data);
    } else {
      paint("fail", "Не удалось обработать ответ", "Получен неожиданный ответ сервера");
    }
    showRaw(result);

  } catch (error) {
    console.error("Ошибка при проверке:", error);
    drawKnownFail("NETWORK_ERROR");
    showRaw({ error: error.toString() });
  }
}

// --- Инициализация ---
document.addEventListener('DOMContentLoaded', (event) => {
  // Инициализируем элементы для QR-сканера
  // Передаём id элементов video и canvas
  window.QRScanner.init('video', 'canvas');
  
  // Добавляем обработчик для кнопки сканирования
  const startScannerBtn = document.getElementById("startScannerBtn");
  if (startScannerBtn) {
    startScannerBtn.addEventListener("click", () => {
      if (!window.QRScanner) {
        alert("Модуль сканирования не загрузился. Используйте ручной ввод.");
        return;
      }
      if (window.QRScanner.scanning) {
        window.QRScanner.stop();
        startScannerBtn.innerHTML = '<span class="button-icon" aria-hidden="true">▣</span> Запустить сканирование';
        document.getElementById("cameraPlaceholder").style.display = "flex";
      } else {
        document.getElementById("cameraPlaceholder").style.display = "none";
        window.QRScanner.start((value) => {
          startScannerBtn.innerHTML = '<span class="button-icon" aria-hidden="true">▣</span> Запустить сканирование';
          document.getElementById("cameraPlaceholder").style.display = "flex";
          validate(value);
        });
        startScannerBtn.innerHTML = '<span class="button-icon" aria-hidden="true">■</span> Остановить сканирование';
      }
    });
  }

  const $input = document.getElementById("manualInput");
  const $close = document.getElementById("closeBtn"); // Кнопка не используется, но можно оставить

  $input.addEventListener("keydown", (e)=>{
    if (e.key === "Enter"){
      const s = $input.value.trim();
      $input.value = "";
      if (s) validate(s);
    } else if (e.key === "Escape"){
      $input.value = ""; paint("neutral", "Ожидаю сканирование", "Результат проверки появится здесь"); showRaw("");
    }
  });

  // Обработка F11 для полноэкранного режима (в браузере)
  document.addEventListener("keydown", (e)=>{
    if (e.key === "F11"){
      e.preventDefault(); // Предотвращаем стандартное поведение
      // В браузере полноэкранный режим управляется встроенным API
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
          console.warn(`Error attempting to enable fullscreen: ${err.message}`);
        });
      } else {
       document.exitFullscreen();
      }
    }
  });

  // Кнопка "Закрыть" не нужна в веб-интерфейсе, но можно оставить для совместимости
  // $close.addEventListener("click", ()=> window.close()); // window.close() может не сработать

  $input.focus();
});

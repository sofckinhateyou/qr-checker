// --- Настройки ---
// Используем относительный путь: запрос уходит на тот же хост/порт, откуда открыта страница.
// nginx сам проксирует /validate на backend, поэтому привязки к IP и порту больше нет.
const BACKEND_API_BASE = "";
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
// Чип может быть строкой или объектом { text: "...", scroll: true }.
// scroll: true — чип рендерится как блок с ограниченной высотой и скролл-баром
// (для длинных списков ФИО).
function paint(state, title, sub, meta = []) {
  const $result = document.getElementById("result");
  $result.className = state;   // ok / warn / fail / neutral
  $result.id = "result";
  $result.innerHTML = `
    <div class="big">${title}</div>
    <div class="sub">${sub || ""}</div>
    <div class="meta ${state === 'ok' ? '' : 'dark'}">
      ${meta.map(x => {
        if (x && typeof x === "object") {
          return `<span class="chip ${x.scroll ? "chip-scroll" : ""}">${x.text}</span>`;
        }
        return `<span class="chip">${x}</span>`;
      }).join("")}
    </div>
  `;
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

  // 1) ФИО (из whoPass) / ИНИЦИАТОР
  if (innerPayload.whoPass) {
    // whoPass содержит список ФИО (может быть многострочным) — скроллируемый блок
    chips.push({ text: "👥 ФИО: " + innerPayload.whoPass, scroll: true });
  }
  if (innerPayload.initiator) {
    chips.push("👤 Инициатор: " + innerPayload.initiator);
  }

  // 2) КОМУ ВЫДАН ПРОПУСК (один или несколько)
  const holders = [];

  if (Array.isArray(innerPayload.holders) && innerPayload.holders.length > 0) {
    innerPayload.holders.forEach(h => {
      if (h && typeof h === "string") holders.push(h.trim());
    });
  }

  // Поле target намеренно не отображаем (решение от 2026-07-16):
  // в нём приходит сырой многострочный список ФИО, для показа используем только holders.

  if (holders.length > 0) {
    // Список получателей может быть очень длинным — выводим в скроллируемом блоке
    chips.push({ text: "🎫 Кому выдан: " + holders.join(", "), scroll: true });
  }

  // 3) Остальные поля (из innerPayload)
  if (innerPayload.reason) {
    chips.push("📌 Причина: " + innerPayload.reason);
  }
  if (innerPayload.cargo) {
    chips.push("📦 Внос/вынос МЦ: " + innerPayload.cargo);
  }
  if (innerPayload.building) {
    chips.push("🏢 Здание: " + innerPayload.building);
  }

  // Инвентарные номера техники: метод отдаёт их в data.inventoryNumbers,
  // на всякий случай смотрим и во вложенном payload.
  const inventory = innerPayload.inventoryNumbers || d.inventoryNumbers || "";
  if (inventory) {
    const invStr = String(inventory).trim();
    if (invStr) {
      // Длинный/многострочный список — в скроллируемый блок, короткий — обычный чип
      const isLong = /\r|\n/.test(invStr) || invStr.length > 80;
      chips.push({ text: "🔢 Инвентарные номера: " + invStr, scroll: isLong });
    }
  }

  // 4) Период действия (берём сначала из innerPayload, потом из самого d на всякий случай)
  const validFrom = innerPayload.validFrom || d.validFrom || "";
  const validTo   = innerPayload.validTo   || d.validTo   || "";

  if (validFrom || validTo) {
    chips.push(
      "🕒 Действует: " +
      (validFrom ? "с " + validFrom : "") +
      (validTo   ? " по " + validTo   : "")
    );
  }

  // Служебные поля elementId и hash намеренно не отображаем (решение от 2026-07-16) —
  // они остаются доступны в блоке «Показать технические детали».

  return chips;
}

function drawSuccess(d){
  const title = "✅ Пропуск действителен";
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
      title = "⛔ Срок действия пропуска истёк";
      sub   = "Обратитесь к ответственному";
      break;
    case "BEFORE_START":
      state = "warn";
      title = "⏳ Пропуск ещё не вступил в силу";
      sub   = "Дождитесь начала действия";
      break;
    case "REVOKED_OR_INACTIVE":
      state = "fail";
      title = "🚫 Пропуск отозван";
      sub   = "";
      break;
    case "NOT_FOUND":
      state = "fail";
      title = "❓ Не найден";
      sub   = "Проверьте QR";
      break;
    case "NETWORK_ERROR":
      state = "fail";
      title = "🌐 Ошибка сети";
      sub   = "Проверьте подключение к интернету или доступность сервера";
      break;
    default:
      state = "fail";
      title = "❌ Недействительно";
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
  paint("neutral", "🔍 Проверка…", "");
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
      paint("fail", "❌ Непредвиденный ответ", "");
    }
    showRaw(result);

  } catch (error) {
    console.error("Ошибка при проверке:", error);
    drawKnownFail("NETWORK_ERROR");
    showRaw({ error: error.toString() });
  }

  // Возвращаем фокус в поле ввода, чтобы следующий скан сразу попал в него
  refocusInput();
}

// --- Поле ввода всегда активно ---
// Сканер штрих-кодов эмулирует клавиатуру, поэтому поле ввода должно
// держать фокус постоянно. Возвращаем фокус, если он ушёл.
function refocusInput() {
  const $input = document.getElementById("manualInput");
  if (!$input) return;
  // Не перехватываем фокус, пока работает сканирование камерой (поле скрыто)
  if (window.QRScanner && window.QRScanner.scanning) return;
  if ($input.style.display === "none") return;
  $input.focus();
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
        // Передаём функцию validate как callback для вызова при успешном сканировании
        window.QRScanner.start(validate);
    });
  }

  const $input = document.getElementById("manualInput");
  const $close = document.getElementById("closeBtn"); // Кнопка не используется, но можно оставить

  // Кнопка "Обновить" — полная перезагрузка страницы
  const $reload = document.getElementById("reloadBtn");
  if ($reload) {
    $reload.addEventListener("click", () => location.reload());
  }

  // --- Поле ввода всегда активно ---
  // 1) Если фокус ушёл из поля (клик мимо, Tab и т.п.) — возвращаем его.
  //    Небольшая задержка нужна, чтобы не мешать кликам по кнопкам и <details>.
  $input.addEventListener("blur", () => {
    setTimeout(refocusInput, 100);
  });
  // 2) При возврате на вкладку/окно — тоже возвращаем фокус.
  window.addEventListener("focus", refocusInput);
  // 3) Клик в любом месте страницы — фокус обратно в поле.
  document.addEventListener("click", () => {
    setTimeout(refocusInput, 100);
  });

  $input.addEventListener("keydown", (e)=>{
    if (e.key === "Enter"){
      const s = $input.value.trim();
      $input.value = "";
      if (s) validate(s);
    } else if (e.key === "Escape"){
      $input.value = ""; paint("neutral","Ожидаю сканирование…",""); showRaw("");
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
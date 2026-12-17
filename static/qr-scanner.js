// --- qr-scanner.js ---

// --- Глобальные переменные для сканера (внутри модуля) ---
let video = null;
let canvas = null;
let canvasContext = null;
let scanning = false;
let scanAnimationFrameId = null;
let validateCallback = null; // Функция для вызова при успешном сканировании

// --- Инициализация элементов ---
function initializeElements(videoId, canvasId) {
    video = document.getElementById(videoId);
    canvas = document.getElementById(canvasId);
    if (!video || !canvas) {
        console.error("Элементы video или canvas не найдены.");
        return false;
    }
    canvasContext = canvas.getContext('2d');
    if (!canvasContext) {
        console.error("Не удалось получить 2D контекст canvas.");
        return false;
    }
    return true;
}

// --- Функция для запуска сканера ---
async function startQRScanner(validateFn) {
    if (scanning) {
        console.warn("Сканирование уже запущено.");
        return;
    }

    if (!video || !canvas || !canvasContext) {
        console.error("Элементы сканера не инициализированы.");
        return;
    }

    validateCallback = validateFn; // Сохраняем ссылку на функцию validate

    try {
        // Запрашиваем доступ к камере (желательно задней)
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        video.srcObject = stream;
        video.setAttribute("playsinline", true); // Важно для iOS
        await video.play();

        scanning = true;
        // Скрываем поле ввода, показываем видео (по желанию)
        const inputElement = document.getElementById("manualInput");
        if (inputElement) inputElement.style.display = 'none';
        video.style.display = 'block';

        // Запускаем цикл сканирования
        scanQRCode();
    } catch (err) {
        console.error("Ошибка доступа к камере: ", err);
        alert("Не удалось получить доступ к камере. Проверьте разрешения браузера.");
        scanning = false;
        const startButton = document.getElementById("startScannerBtn");
        const placeholder = document.getElementById("cameraPlaceholder");
        if (startButton) startButton.innerHTML = '<span class="button-icon" aria-hidden="true">▣</span> Запустить сканирование';
        if (placeholder) placeholder.style.display = "flex";
        if (video) video.style.display = "none";
    }
}

// --- Функция для остановки сканера ---
function stopQRScanner() {
    if (scanAnimationFrameId) {
        cancelAnimationFrame(scanAnimationFrameId);
        scanAnimationFrameId = null;
    }
    scanning = false;
    // Останавливаем все дорожки потока
    if (video && video.srcObject) {
        const tracks = video.srcObject.getTracks();
        tracks.forEach(track => track.stop());
        video.srcObject = null;
    }
    // Скрываем видео, показываем поле ввода (по желанию)
    video.style.display = 'none';
    const inputElement = document.getElementById("manualInput");
    if (inputElement) inputElement.style.display = 'block';
}

// --- Цикл сканирования ---
function scanQRCode() {
    if (!scanning) return;

    // Проверяем, что video и canvas инициализированы
    if (!video || !canvas || !canvasContext) {
        console.error("Элементы сканера не инициализированы.");
        stopQRScanner(); // Останавливаем сканирование при ошибке
        return;
    }

    // Проверяем, что jsQR доступна
    if (typeof window.jsQR === 'undefined') {
        console.error("jsQR библиотека не загружена.");
        stopQRScanner(); // Останавливаем сканирование при ошибке
        return;
    }

    // Проверяем, что видео загружено
    if (video.readyState !== video.HAVE_ENOUGH_DATA) {
        // Видео не готово, запрашиваем следующий кадр позже
        scanAnimationFrameId = requestAnimationFrame(scanQRCode);
        return;
    }

    // Устанавливаем размеры canvas равными размерам видео
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    // Рисуем текущий кадр видео на canvas
    canvasContext.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Получаем изображение из canvas
    const imageData = canvasContext.getImageData(0, 0, canvas.width, canvas.height);

    // Пытаемся декодировать QR-код
    const code = window.jsQR(imageData.data, imageData.width, imageData.height); // window.jsQR, так как библиотека подключена глобально

    if (code) {
        console.log("Найден QR-код: ", code.data);
        // Найден QR-код, останавливаем сканирование
        stopQRScanner();
        // Вызываем сохранённую функцию validate с данными из QR-кода
        if (validateCallback) {
            validateCallback(code.data); // Передаём строку из QR-кода
        }
        return; // Выходим из функции, чтобы не запускать следующий кадр
    }

    // Запрашиваем следующий кадр для сканирования
    scanAnimationFrameId = requestAnimationFrame(scanQRCode);
}

// --- Экспортируем функции ---
// Добавляем объект QRScanner в глобальный объект window сразу, не дожидаясь DOMContentLoaded
// Проверяем, что jsQR доступна перед созданием QRScanner
if (typeof window.jsQR !== 'undefined') {
    window.QRScanner = {
        init: initializeElements,
        start: startQRScanner,
        stop: stopQRScanner
    };

    // Опционально: можно добавить глобальный флаг scanning
    // window.QRScanner.scanning = scanning; // Это не будет обновляться динамически
    // Для динамического отслеживания, можно добавить геттер:
    Object.defineProperty(window.QRScanner, 'scanning', {
        get: function() { return scanning; }
    });
} else {
    console.error("jsQR не найдена при загрузке qr-scanner.js. window.QRScanner не будет создан.");
}
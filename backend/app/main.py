# backend/app/main.py
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .api import router # или from app.api import router

app = FastAPI(title="QR Checker Backend")

# --- Настройка CORS для HTTPS фронтенда ---
app.add_middleware(
    CORSMiddleware,
    # Разрешаем HTTPS-адрес фронтенда
    allow_origins=["https://192.168.21.170:8080"], # Замените на ваш фактический адрес
    # Или, более рискованно, ["*"], но только для тестирования!
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)

@app.get("/")
def read_root():
    return {"message": "QR Checker Backend is running!"}
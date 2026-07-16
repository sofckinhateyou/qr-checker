# backend/app/main.py
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .api import router # или from app.api import router

app = FastAPI(title="QR Checker Backend")

# --- Настройка CORS ---
# При относительном пути /validate запрос идёт через nginx с того же origin,
# поэтому CORS фактически не задействуется. Оставляем на случай прямых обращений.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://192.168.21.170"],  # Адрес фронтенда (без порта, HTTPS на 443)
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)

@app.get("/")
def read_root():
    return {"message": "QR Checker Backend is running!"}
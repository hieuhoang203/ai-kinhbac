# Kiến trúc hệ thống AiShop

## 1. Tổng quan giao tiếp

```text
[User on Telegram] <──Webhook (HTTPS)──> [Java Spring Boot Backend] <──JPA──> [PostgreSQL]
                                                    ^
                                                    │ REST API (JSON + JWT)
                                                    v
                                         [Next.js Frontend (Vercel)]
```

## 2. Phân tách trách nhiệm

- **Frontend (`frontend/`)**:
  - Giao diện quản trị (Dashboard): quản lý sản phẩm, đơn hàng, lịch sử chat Telegram, cấu hình kịch bản bot.
  - Deploy độc lập trên **Vercel** (`Root Directory: frontend`).
- **Backend (`backend/`)**:
  - REST API phục vụ Frontend (`/api/v1/**`).
  - Endpoint Webhook nhận update từ Telegram (`/api/v1/telegram/webhook`), xác thực bằng header `X-Telegram-Bot-Api-Secret-Token`.
  - Xử lý nghiệp vụ cốt lõi (Order, Product, Customer, Conversation State).
  - Deploy độc lập qua **Docker** trên Render / Railway / Fly.io.

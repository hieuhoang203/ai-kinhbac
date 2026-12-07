# AiShop — Full-Stack Platform + Telegram Chatbot

Monorepo chứa toàn bộ mã nguồn **Frontend (Next.js)** và **Backend (Java Spring Boot + Telegram Bot)** cho hệ thống AiShop.

## Cấu trúc thư mục

```text
AiShop/
├── frontend/          # Next.js (App Router, TypeScript) -> Deploy lên Vercel
├── backend/           # Java 21 + Spring Boot 3 + Telegram Bot -> Deploy qua Docker (Render/Railway/Fly.io)
├── docs/              # Tài liệu kiến trúc, luồng Telegram Bot, API contract
├── scripts/           # Script tiện ích (đăng ký Telegram Webhook, ...)
├── docker-compose.yml # Chạy local toàn bộ hệ thống (PostgreSQL + Backend + Frontend)
└── .env.example       # Biến môi trường mẫu
```

## Lưu ý quan trọng về Deploy Backend (Java vs Netlify)

- **Frontend (`frontend/`)**: Deploy trực tiếp lên **Vercel** (cấu hình **Root Directory** là `frontend`).
- **Backend (`backend/`)**: **Netlify không hỗ trợ chạy server Java / Spring Boot** (Netlify chỉ hỗ trợ static site và serverless functions Node.js/Go/Rust).
  - Với **Java Spring Boot + Telegram Bot**, hãy deploy thư mục `backend/` bằng `backend/Dockerfile` lên **Render**, **Railway**, **Fly.io**, hoặc **Koyeb** (hỗ trợ HTTPS mặc định để nhận Telegram Webhook).
  - Nếu bạn bắt buộc muốn dùng **Netlify** cho Backend, Backend cần chuyển sang **Node.js / TypeScript (Netlify Functions)** thay vì Java.

## Chạy nhanh môi trường Local

1. Copy `.env.example` thành `.env` và điền thông tin `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`.
2. Chạy Backend:
   ```bash
   cd backend
   mvn spring-boot:run
   ```
3. Chạy Frontend:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
4. Hoặc chạy toàn bộ bằng Docker:
   ```bash
   docker compose up --build
   ```

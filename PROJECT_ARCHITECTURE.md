# AI KINH BẮC STORE — Tài Liệu Kiến Trúc & Luồng Nghiệp Vụ

> **Phạm vi tài liệu**: Tổng hợp toàn bộ công nghệ, kiến trúc hệ thống, cấu trúc dữ liệu và các luồng nghiệp vụ vận hành của nền tảng bán tài khoản số tự động **AI Kinh Bắc Store** (Telegram Mini App + Web Storefront + Trang quản trị Admin).
>
> **Lưu ý bảo mật**: Tài liệu này **không chứa** bất kỳ API key, token, mật khẩu hay chuỗi kết nối thực tế nào — chỉ liệt kê tên biến môi trường để phục vụ vận hành và bàn giao kỹ thuật.

---

## 1. Tổng Quan Hệ Thống

**AI Kinh Bắc Store** là hệ thống thương mại điện tử bán tài khoản AI & dịch vụ số tự động 24/7, vận hành song song trên 2 kênh khách hàng và 1 cổng quản trị tập trung:

1. **Telegram Mini App**: Chạy trực tiếp bên trong Telegram (`@aikinhbac_bot`), nhận diện khách tự động qua Telegram WebApp `initData`, gửi tài khoản & thông báo qua Bot Telegram.
2. **Web Storefront**: Dành cho khách hàng không dùng Telegram — hỗ trợ mua nhanh không cần đăng nhập (tra cứu đơn theo mã/email) hoặc đăng ký tài khoản Web (Email + Mật khẩu) để lưu lịch sử đơn, Thẻ Bảo Hành, giới thiệu bạn bè và rút hoa hồng.
3. **Admin Portal (`/admin/pricing`)**: Quản trị tập trung toàn bộ hệ thống — Dashboard doanh thu/lợi nhuận, định giá sản phẩm, bật/tắt & gộp danh mục kho nguồn, quản lý đơn hàng & bảo hành, mã giảm giá chống bán lỗ, giao dịch SePay, nhật ký API nguồn, thông báo tức thì & hẹn giờ định kỳ, duyệt rút hoa hồng.

---

## 2. Công Nghệ & Hạ Tầng Sử Dụng

| Nhóm | Công nghệ / Dịch vụ | Vai trò trong hệ thống |
|---|---|---|
| **Framework Full-stack** | Next.js 15 (App Router), React 19, TypeScript 5.7 | Render giao diện SSR/CSR và toàn bộ REST API / SSE / Webhook |
| **Cơ sở dữ liệu** | PostgreSQL (Supabase Pooler) + `pg` driver | Lưu đơn hàng, giao dịch, khách hàng, cấu hình giá, voucher, thông báo, log API |
| **Cache phân tán** | Upstash Redis (REST API) + L1 RAM Cache | Cache catalog sản phẩm, đồng bộ invalidation tức thì giữa nhiều Vercel Serverless instances |
| **Cổng thanh toán** | SePay (VietQR Ngân hàng + Webhook + API đối soát) | Tạo mã VietQR động (hiệu lực 3 phút), tự động bắt tiền vào qua Webhook & Polling fallback |
| **Nguồn hàng (Supplier)** | Altivox API (nguồn hợp nhất duy nhất) | Cung cấp danh mục sản phẩm thời gian thực, kiểm tra số dư ví nguồn và mua/giao tự động |
| **Kênh thông báo & Bot** | Telegram Bot API (HTML formatting + WebApp button) | Giao tài khoản cho khách, cảnh báo đơn & số dư cho Admin, broadcast khuyến mãi & lời chào hẹn giờ |
| **Lưu trữ hình ảnh** | Cloudinary | Lưu ảnh bìa danh mục sản phẩm (kế thừa tự động) và ảnh QR ngân hàng rút hoa hồng của khách |
| **Xuất báo cáo** | `xlsx` (SheetJS) | Xuất file Excel `.xlsx` toàn bộ đơn hàng theo kỳ tháng và trạng thái đã lọc |
| **UI & Icon** | CSS Design System (Dark Emerald Glass) + `lucide-react` | Giao diện thống nhất với `CustomSelect`, `ConfirmModal`, `.ui-switch`, biểu đồ SVG tương tác |
| **Triển khai & Lập lịch** | Vercel Serverless + Cron (`cron-job.org` / Vercel Cron) | Hosting production, chạy Auto-Retry đơn lỗi, dọn đơn rác quá 24h và bắn thông báo định kỳ |

---

## 3. Kiến Trúc Thư Mục Chính (`frontend/`)

```text
frontend/src/
├── app/
│   ├── page.tsx                              # Entrypoint tự nhận diện Telegram Mini App vs Web Storefront
│   ├── login/ & register/                    # Trang đăng nhập / đăng ký tài khoản Web
│   ├── admin/pricing/page.tsx                # Cổng quản trị Admin (9 tab nghiệp vụ)
│   └── api/
│       ├── source/catalog/                   # API catalog đã áp giá bán & mã hóa payload
│       ├── payments/                         # create, qr, status/[orderCode], events/[orderCode] (SSE), webhook (SePay)
│       ├── orders/                           # Lịch sử đơn hàng & gửi yêu cầu bảo hành
│       ├── coupons/validate/                 # Kiểm tra mã giảm giá + khóa chống bán lỗ
│       ├── referral/ & wallet/               # Hoa hồng giới thiệu, tải QR ngân hàng, gửi lệnh rút tiền
│       ├── web/auth/                         # Đăng ký, đăng nhập, phiên đăng nhập Web (HTTP-only cookie)
│       ├── notifications/                    # Chuông thông báo & đánh dấu đã đọc
│       ├── public/recent-orders/             # Ticker đơn hàng gần đây trong tháng (hiển thị dạng X phút trước)
│       ├── admin/                            # analytics, pricing, categories, source-categories, orders, retry, export,
│       │                                     # source-logs, coupons, notifications, scheduled-notifications, withdrawals
│       └── cron/
│           ├── retry-orders/                 # Auto-Retry đơn lỗi nguồn + auto-expire (10p) + dọn đơn rác (24h)
│           └── scheduled-notifications/      # Bắn thông báo định kỳ theo khung giờ VN (08:00 & 15:00)
├── components/
│   ├── layout/                               # StorefrontSwitch, MiniAppStore, WebStorefront
│   ├── admin/                                # AdminAnalyticsDashboard, ScheduledNotificationsCard
│   └── ui/                                   # CustomSelect, ConfirmModal, Pagination, ClampedText, AccountCredentialsBox
└── lib/
    ├── db.ts & redis.ts                      # Kết nối PostgreSQL & Upstash Redis
    ├── sources.ts & altivox-server.ts        # Gọi API kho nguồn Altivox + ghi source_api_logs
    ├── catalog-cache.ts                      # Cache L1/L2 + cơ chế version đồng bộ đa instance
    ├── source-category-filters.ts            # Luật bật/tắt & gộp nhóm danh mục Altivox
    ├── pricing.ts & coupons.ts               # Định giá bán lẻ & động cơ tính giảm giá chống bán lỗ
    ├── payos-server.ts                       # Luồng thanh toán SePay, khóa atomic giao hàng, retry & thông báo
    ├── warranty.ts                           # Bộ phân tích & đếm ngược bảo hành linh hoạt (NW/H/D/W/M/Y)
    ├── order-cleanup.ts                      # Tự động hết hạn (10p) & dọn đơn chưa thanh toán (24h)
    ├── scheduled-notifications.ts            # Quản lý & phát thông báo định kỳ (mẫu Quan họ Kinh Bắc)
    ├── telegram-notify.ts                    # Gửi tin nhắn Telegram HTML kèm fallback an toàn
    ├── format.ts                             # Định dạng tiền tệ VNĐ & thời gian chuẩn múi giờ Việt Nam (UTC+7)
    └── admin-auth.ts & web-auth.ts           # Xác thực Admin token & Web session cookie (HMAC/PBKDF2)
```

---

## 4. Cấu Trúc Cơ Sở Dữ Liệu (PostgreSQL)

| Bảng | Mục đích lưu trữ |
|---|---|
| `orders` | Đơn hàng chi tiết: mã đơn, mã SePay, mã nguồn Altivox, khách hàng (Telegram/Web), giá vốn/giá bán/lợi nhuận, tài khoản bàn giao (`delivered_text`), chính sách bảo hành, trạng thái thanh toán & giao hàng |
| `payment_transactions` | Giao dịch VietQR / SePay: mã đối soát (`AIKB...`), số tiền yêu cầu, số tiền thực nhận (`amount_paid`), trạng thái (`PENDING`/`PAID`/`EXPIRED`), payload webhook |
| `customers` | Hồ sơ khách hàng Telegram: `telegram_user_id`, tên, tổng đơn/chi tiêu, người giới thiệu, số dư ví hoa hồng, QR ngân hàng |
| `web_users` | Hồ sơ khách hàng bản Web: email, mật khẩu băm, họ tên, mã giới thiệu, số dư ví hoa hồng, QR ngân hàng |
| `product_pricing` & `pricing_settings` | Giá vốn đồng bộ từ Altivox, giá bán ghi đè theo từng sản phẩm, biên lợi nhuận mặc định |
| `product_categories` | Danh mục hiển thị trên Shop, mô tả, thứ tự sắp xếp và **ảnh bìa kế thừa** (upload 1 ảnh dùng cho toàn bộ sản phẩm trong nhóm) |
| `source_category_filters` | Cấu hình **bật/tắt** từng danh mục từ kho Altivox và luật **gộp nhiều danh mục vào 1 nhóm hiển thị** (`target_group_name`) |
| `source_api_logs` | Nhật ký toàn bộ request/response/HTTP status/thời gian phản hồi giữa AI Kinh Bắc và Altivox |
| `coupons` & `coupon_usages` | Mã giảm giá (tiền mặt hoặc % có trần), điều kiện đơn tối thiểu, giới hạn tổng lượt/mỗi khách, hạn dùng và lịch sử sử dụng |
| `notifications` & `notification_reads` | Thông báo hiển thị trên chuông Mini App & Web và trạng thái đã đọc của từng khách |
| `scheduled_notifications` | Lịch bắn thông báo định kỳ theo giờ VN (`send_hour_vn`, `send_minute_vn`), khóa chống gửi trùng (`last_sent_slot`) |
| `warranty_claims` | Phiếu yêu cầu bảo hành của khách hàng |
| `withdrawal_requests` | Yêu cầu rút tiền hoa hồng giới thiệu về tài khoản ngân hàng (hỗ trợ cả khách Telegram và khách Web) |

---

## 5. Các Luồng Nghiệp Vụ Chính

### 5.1. Luồng Đồng Bộ Sản Phẩm, Bật/Tắt & Gộp Danh Mục

```mermaid
flowchart LR
    A[Kho nguồn Altivox /catalog] --> B[Áp luật source_category_filters<br/>Bật/Tắt + Gộp nhóm]
    B --> C[Áp giá bán product_pricing<br/>& kế thừa ảnh product_categories]
    C --> D[Cache L2 Upstash Redis<br/>+ L1 RAM gắn Version Key]
    D --> E[Mini App & Web Storefront]
    F[Admin bật/tắt hoặc gộp nhóm] -->|Tăng REDIS_CATALOG_VERSION_KEY| D
```

- Mọi sản phẩm lấy từ nguồn hợp nhất **Altivox**, tự động lọc các sản phẩm còn hàng (`available > 0`).
- Admin có thể bật/tắt bất kỳ danh mục nào của Altivox hoặc gộp nhiều danh mục nhỏ (ví dụ `Pro`, `Plus`, `Go`, `Trial offer`, `Bussiness`) vào 1 nhóm duy nhất (ví dụ `Chat GPT`).
- Khi Admin thay đổi cấu hình, hệ thống cập nhật `REDIS_CATALOG_VERSION_KEY` giúp **toàn bộ các Vercel Serverless instance** bỏ cache RAM cũ ngay lập tức và đồng bộ danh mục mới ra Mini App/Web.

---

### 5.2. Luồng Mã Giảm Giá & Khóa Chống Bán Lỗ (Anti-Loss Guard)

- Hỗ trợ 2 kiểu giảm: **Giảm tiền trực tiếp (VNĐ)** *(khuyến nghị)* và **Giảm theo %** *(bắt buộc đặt trần giảm tối đa bằng VNĐ)*.
- Kiểm tra đầy đủ điều kiện ở phía Server: mã đang bật, còn hạn sử dụng, chưa vượt tổng lượt dùng (`max_uses`), chưa vượt số lượt/khách (`per_user_limit`), đạt đơn tối thiểu (`min_order_amount`), điều kiện khách mới (`first_order_only`).
- **Khóa chống bán lỗ tuyệt đối**: Server luôn tính `biên lãi = giá bán - giá vốn`. Nếu số tiền giảm làm giá cuối thấp hơn giá vốn, hệ thống tự động giới hạn mức giảm để **không bao giờ bán lỗ**.
- Khi Admin tạo mã mới có thể bật tùy chọn **tự động đăng thông báo `PROMO` lên Mini App/Web** và/hoặc **bắn tin nhắn Telegram** (kèm mã dạng chạm-để-copy và nút mở Shop).

---

### 5.3. Luồng Thanh Toán Tự Động SePay & Giao Hàng Chống Mua Đúp

```mermaid
sequenceDiagram
    participant U as Khách hàng (Mini App / Web)
    participant S as Server AI Kinh Bắc
    participant SP as SePay (VietQR / Ngân hàng)
    participant AV as Kho nguồn Altivox
    participant TG as Telegram Bot

    U->>S: Chọn sản phẩm (+ mã giảm giá) -> Tạo thanh toán
    S->>AV: Kiểm tra nhanh số dư ví nguồn (nếu thiếu -> cảnh báo Admin)
    S->>S: Tạo đơn PENDING + giao dịch PENDING (mã AIKBxxxxxxxx)
    S-->>U: Trả ảnh VietQR (đếm ngược 3 phút + nút tải ảnh QR)
    U->>SP: Quét VietQR & chuyển khoản
    par Tự động phát hiện tiền vào
        SP->>S: Webhook báo nhận tiền (Apikey / X-Secret-Key)
    and Fallback chủ động
        S->>SP: Polling API giao dịch SePay khi khách chờ màn QR
    end
    S->>S: Khóa Atomic DB (PENDING -> PROCESSING)<br/>Đảm bảo chỉ gọi mua Altivox DUY NHẤT 1 lần
    S->>AV: POST /orders mua tài khoản (+ ghi source_api_logs)
    AV-->>S: Trả thông tin bàn giao
    S->>S: Lưu PAID + FULFILLED + delivered_text
    S-->>U: Đẩy kết quả realtime qua SSE / Polling + hiện tài khoản
    S->>TG: Gửi thông tin đơn & tài khoản cho Khách<br/>Gửi báo cáo đơn + số dư ví nguồn cho Admin
```

- **Chống mua đúp tuyệt đối**: Sử dụng câu lệnh SQL nguyên tử `UPDATE orders SET fulfillment_status = 'PROCESSING' WHERE payos_order_code = $1 AND fulfillment_status = 'PENDING' RETURNING *`. Dù Webhook và Polling chạy song song cùng thời điểm, chỉ duy nhất 1 luồng chiếm được khóa và gọi API mua bên Altivox.
- **Tài khoản bàn giao linh hoạt**: Giữ nguyên thông tin tài khoản thực tế mà nguồn trả về (hỗ trợ cả dạng `user|pass`, link đọc OTP, token, hay nâng cấp trực tiếp qua email).

---

### 5.4. Luồng Xử Lý Khi Ví Nguồn Altivox Không Đủ Tiền (3 Lớp Bảo Vệ)

1. **Lớp 1 — Cảnh báo sớm trước khi gen QR**: Kiểm tra số dư ví Altivox; nếu thấp hơn giá vốn đơn hàng, hệ thống bắn cảnh báo khẩn về Telegram Admin để kịp nạp tiền.
2. **Lớp 2 — Trấn an khách khi đã chuyển tiền nhưng nguồn lỗi**: Nếu khách đã chuyển tiền thành công (`PAID`) mà Altivox trả lỗi (hết số dư / lỗi tạm thời), đơn được đánh dấu `PAID` + `FAILED`, hiển thị thông báo trấn an cho khách (tiền đã được ghi nhận an toàn) và báo Admin kèm chi tiết lỗi.
3. **Lớp 3 — Giao lại chính xác tuyệt đối**:
   - **Thủ công (1-Click)**: Sau khi nạp tiền vào ví Altivox, Admin bấm nút **Mua & giao lại** (có `ConfirmModal` xác nhận đúng mã đơn, tên khách nhận, giá vốn).
   - **Tự động (Cron Auto-Retry)**: Endpoint `/api/cron/retry-orders` định kỳ tự động kiểm tra và mua giao lại các đơn `PAID + FAILED` chưa có `delivered_text` bằng khóa atomic (không bao giờ giao nhầm người hay giao trùng 2 lần).

---

### 5.5. Luồng Bảo Hành Điện Tử Linh Hoạt

- Tự động phân tích chính sách bảo hành từ tên sản phẩm / cấu hình nguồn (`warranty.ts`):
  - **Không bảo hành**: Nhận diện `NW`, `KBH`, `Không bảo hành` → đặt `warranty_status = 'NONE'` và **ẩn hoàn toàn nút Bảo hành** trên cả phía khách hàng lẫn Admin.
  - **Có bảo hành**: Nhận diện định dạng `W` hoặc `BH` + `{số}` + hậu tố:
    - `H` = Giờ (vd: `BH24H`, `W5H`)
    - `D` = Ngày (vd: `BH7D`, `W3D`)
    - `W` = Tuần (vd: `BH2W`)
    - `M` = Tháng (vd: `BH1M`, `BH3M`, `BH6M`, `BH12M`)
    - `Y` = Năm (vd: `BH1Y`, `BH2Y`)
- Tự động đếm ngược thời gian bảo hành còn lại theo múi giờ Việt Nam (`Asia/Ho_Chi_Minh`) và tính giá trị hoàn theo ngày còn lại trên Thẻ Bảo Hành.

---

### 5.6. Luồng Dọn Dẹp Đơn Bỏ Ngang (Abandoned QR)

1. **Tự động hết hạn sau 10 phút**: Đơn & giao dịch `PENDING` chưa nhận tiền quá 10 phút tự động chuyển sang `EXPIRED` (màu xám). Nếu khách lỡ chụp QR chuyển muộn ở phút 12–15, SePay vẫn khớp được đơn và giao hàng bình thường.
2. **Ẩn mặc định trên Admin**: Cả tab **Đơn hàng** và **Giao dịch** bật sẵn nút gạt ẩn các bản ghi chưa thanh toán / hết hạn để Admin chỉ thấy 100% đơn thật; khi cần đối soát chỉ cần gạt tắt.
3. **Tự động dọn sau 24 giờ & Dọn tay 1 bấm**: Cron tự xóa sạch đơn/giao dịch rác chưa nhận đồng nào quá 24 giờ; Admin cũng có nút **Dọn đơn hết hạn** (xác nhận qua `ConfirmModal`). Khóa an toàn SQL tuyệt đối không bao giờ xóa đơn `PAID` hoặc `amount_paid > 0`.

---

### 5.7. Luồng Giới Thiệu Bạn Bè & Rút Hoa Hồng (Mini App & Web)

- Áp dụng đồng bộ trên cả **Telegram Mini App** và **Web Storefront**:
  - Khách chia sẻ link giới thiệu cá nhân (`?ref=...` hoặc link bot Telegram).
  - Khi bạn bè hoàn tất đơn hàng đủ điều kiện (từ 50.000₫), hệ thống tự động cộng **+5.000₫** vào ví hoa hồng của người giới thiệu.
  - Khách tải ảnh QR ngân hàng cá nhân lên (lưu trên Cloudinary) và gửi lệnh rút tiền khi số dư đạt tối thiểu **50.000₫**.
  - Admin duyệt / từ chối lệnh rút ngay trong tab **Rút tiền**, hệ thống tự đồng bộ trạng thái về cho khách.

---

### 5.8. Luồng Thông Báo Chủ Động & Hẹn Giờ Định Kỳ

- **Thông báo tức thì**: Admin tạo thông báo (Shop / Hàng về / Ưu đãi / Hệ thống) qua Modal, hiển thị trên Chuông Mini App & Web (hiển thị gọn 3 dòng + nút *Đọc thêm*, phân trang theo mới nhất) và tùy chọn broadcast Telegram theo batch 20 người/lượt.
- **Thông báo hẹn giờ định kỳ (Quan họ Kinh Bắc)**:
  - Sẵn 2 mẫu lời chào trữ tình xứ Kinh Bắc tách rõ **Title** và **Body** (câu hát Quan họ đặt trong `<blockquote><i>...</i></blockquote>`, kèm nút WebApp mở Shop):
    - **08:00 sáng**: Chào buổi sáng an lành, chúc ngày mới hanh thông + mời ghé Shop.
    - **15:00 chiều**: Tiếp năng lượng buổi chiều sau giờ nghỉ trưa + mời ghé Shop.
  - Quản lý trực tiếp trên Admin (bật/tắt, chỉnh sửa nội dung/giờ, gửi thử về Telegram Admin).
  - Kích hoạt qua `/api/cron/scheduled-notifications` với khóa chống gửi trùng `last_sent_slot` theo từng khung giờ VN.

---

### 5.9. Luồng Dashboard Thống Kê & Báo Cáo Admin

- **Dashboard Tổng quan**: Hiển thị 4 thẻ KPI (Tổng Doanh Thu, Lợi Nhuận Thực & Biên Lãi, Đơn Thành Công & AOV, Tỷ trọng kênh Telegram vs Web), biểu đồ **Doanh thu & Lợi nhuận theo ngày** (chế độ Cột đôi / Đường xu hướng, lọc 7 ngày / 30 ngày / 90 ngày / Toàn bộ), bảng **Top sản phẩm bán chạy** và cảnh báo nhanh đơn lỗi nguồn cần xử lý.
- **Xuất Excel (`.xlsx`)**: Xuất toàn bộ đơn hàng theo kỳ tháng và trạng thái đang lọc (không bị giới hạn bởi phân trang giao diện).

---

## 6. Danh Mục Biến Môi Trường (Environment Variables)

> Chỉ liệt kê **tên biến** và vai trò; các giá trị bí mật được cấu hình riêng trên Vercel / `.env.local`.

| Nhóm | Tên biến môi trường | Vai trò |
|---|---|---|
| **Cơ sở dữ liệu** | `DATABASE_URL` | Chuỗi kết nối PostgreSQL (Supabase Pooler) |
| **Cache Redis** | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Kết nối Upstash Redis cho cache catalog & version sync |
| **Nguồn hàng Altivox** | `ALTIVOX_BASE_URL`, `ALTIVOX_API_KEY` | Endpoint và khóa xác thực gọi API kho Altivox |
| **Thanh toán SePay** | `SEPAY_BANK_CODE`, `SEPAY_ACCOUNT_NUMBER`, `SEPAY_ACCOUNT_NAME`, `SEPAY_SECRET_KEY`, `SEPAY_API_TOKEN` | Thông tin tài khoản nhận VietQR, xác thực Webhook và gọi API đối soát giao dịch SePay |
| **Telegram Bot** | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_IDS`, `TELEGRAM_OWNER_USERNAME`, `TELEGRAM_MINI_APP_URL` | Gửi tin nhắn giao hàng, cảnh báo Admin, broadcast và gắn nút mở Mini App |
| **Web & Bảo mật** | `NEXT_PUBLIC_APP_URL`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `WEB_AUTH_SECRET`, `CRON_SECRET` | Đường dẫn ứng dụng, xác thực Admin, ký session Web và bảo vệ các endpoint Cron |
| **Cloudinary** | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Upload ảnh danh mục sản phẩm và ảnh QR rút tiền của khách |
| **Hỗ trợ CSKH** | `NEXT_PUBLIC_ZALO_SUPPORT_URL` | Đường dẫn nút nổi liên hệ Zalo trên Web Storefront |

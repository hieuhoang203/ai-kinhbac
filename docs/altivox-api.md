# Tài liệu tích hợp Altivox Internal Source API

- **Base URL**: `https://api.altivoxai.com/api/v1`
- **Swagger Docs**: `https://api.altivoxai.com/api/docs`
- **Xác thực (Authentication)**: Header bắt buộc cho mọi request:
  ```http
  X-Source-Api-Key: <ALTIVOX_API_KEY>
  ```

---

## 1. Đăng ký kết nối Bot ngoài (`POST /internal-source/v1/connect`)
- **Mô tả**: Đăng ký tên shop và username Telegram Bot sử dụng API key với nguồn cấp hàng.
- **Request Body (`application/json`)**:
  ```json
  {
    "clientName": "AI Kinh Bắc",
    "botUsername": "aikinhbac_bot"
  }
  ```
  - `botUsername` *(required)*: Username bot Telegram.
  - `clientName` *(optional)*: Tên hiển thị của shop.
- **Response**: `201 Created`

---

## 2. Lấy danh mục & danh sách sản phẩm (`GET /internal-source/v1/catalog`)
- **Mô tả**: Trả về toàn bộ cây danh mục (`categories`) và danh sách sản phẩm (`products`) đang mở bán qua API nguồn.
- **Response `200 OK`**:
  ```json
  {
    "success": true,
    "categories": [
      {
        "id": "cmvm1451ivpkccatvbfv4r52p",
        "name": "Spotify",
        "parentId": null,
        "parentName": null,
        "path": ["Spotify"],
        "description": null,
        "icon": "Spotify",
        "position": 106,
        "productCount": 3
      }
    ],
    "products": [
      {
        "id": "cmvm3q5r3w43ocatv4m7svslr",
        "name": "Nâng cấp Spotify Premium 3 tháng",
        "nameRaw": "Nâng cấp Spotify Premium",
        "description": "...",
        "price": 70000,
        "available": 40,
        "categoryId": "cmvm1451ivpkccatvbfv4r52p",
        "category": "Spotify",
        "categoryName": "Spotify",
        "parentCategoryId": null,
        "parentCategoryName": null,
        "categoryPath": ["Spotify"],
        "position": 907,
        "accountType": "add_family",
        "durationType": "month_3",
        "deliveryMode": "add_mail",
        "warrantyPolicy": "bh3m",
        "isUpgradeAccount": true,
        "requiresCustomerEmail": false
      }
    ]
  }
  ```
- **Mã lỗi**: `401` (thiếu header), `403` (key không hợp lệ / bị thu hồi).

---

## 3. Lấy riêng cây danh mục (`GET /internal-source/v1/categories`)
- **Mô tả**: Trả về danh sách danh mục theo thứ tự cha trước con kèm số lượng sản phẩm (`productCount`).
- **Response `200 OK`**: `{ "success": true, "categories": [...] }`

---

## 4. Kiểm tra số dư ví nguồn (`GET /internal-source/v1/balance`)
- **Mô tả**: Trả về số dư khả dụng của ví gắn với API key dùng để mua hàng tự động.
- **Response `200 OK`**:
  ```json
  {
    "success": true,
    "connectionId": "cmxcx75yo02r4caarggmz5yac",
    "balance": 0,
    "currency": "VND",
    "updatedAt": "2026-12-07T06:59:42.960Z"
  }
  ```

---

## 5. Tạo đơn hàng từ nguồn (`POST /internal-source/v1/orders`)
- **Mô tả**: Trừ số dư ví nguồn và giao hàng tự động. Nếu hết hàng, hệ thống tự hoàn tiền.
- **Request Body (`application/json`)**:
  ```json
  {
    "productId": "cmvm3q5r3w43ocatv4m7svslr",
    "quantity": 1,
    "clientOrderCode": "AKB-123456",
    "customerEmail": "user1@gmail.com:passspotify1"
  }
  ```
  - `productId` *(required)*: ID sản phẩm từ `/catalog`.
  - `quantity` *(required, >= 1)*: Số lượng mua.
  - `clientOrderCode` *(optional)*: Mã đơn tham chiếu nội bộ của shop.
  - `customerEmail` *(optional / bắt buộc với gói nâng cấp)*: Mỗi dòng 1 tài khoản/email tương ứng số lượng mua, ngăn cách bằng `\n`.
- **Response `201 Created`**:
  - Thành công: `{ "success": true, "orderCode": "SRC-...", "deliveredText": "..." }`
  - Hết hàng tự hoàn tiền: `{ "success": false, "refunded": true, "message": "..." }`
- **Mã lỗi**:
  - `400`: Số dư không đủ, số lượng sai, hoặc sản phẩm không khả dụng.
  - `401`: Thiếu header `X-Source-Api-Key`.
  - `403`: Key hết hạn/thu hồi, hoặc ví đang bằng `0` (cần nạp tiền trước).
  - `404`: Không tìm thấy sản phẩm.

---

## 6. Tra cứu đơn hàng theo mã (`GET /internal-source/v1/orders/{code}`)
- **Mô tả**: Lấy trạng thái xử lý và thông tin bàn giao (`deliveredText`) theo `orderCode` trả về từ `POST /orders`.
- **Path Param**: `code` (vd: `SRC-20260427-ABCD`).
- **Response `200 OK`**: Chi tiết đơn hàng.
- **Mã lỗi**: `401`, `403`, `404` (không tìm thấy hoặc không thuộc API key này).

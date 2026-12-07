# Luồng nghiệp vụ Telegram Chatbot

## Danh sách lệnh cơ bản

| Lệnh | Mô tả | Handler |
| :--- | :--- | :--- |
| `/start` | Chào mừng khách hàng, hiển thị menu chính (Inline Keyboard) | `StartCommand` |
| `/menu` | Xem danh mục sản phẩm | `MenuCommand` |
| `/orders` | Tra cứu đơn hàng của khách | `OrderCommand` |
| `/help` | Hướng dẫn sử dụng & kết nối CSKH | `HelpCommand` |

## Quản lý trạng thái hội thoại (Conversation State)

Các luồng nhiều bước (ví dụ: chọn sản phẩm -> nhập số lượng -> nhập địa chỉ -> xác nhận đơn) được quản lý trong package `com.aishop.bot.state`.

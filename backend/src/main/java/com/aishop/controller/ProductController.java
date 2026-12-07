package com.aishop.controller;

import com.aishop.dto.response.ApiResponse;
import com.aishop.dto.response.ProductDto;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/products")
public class ProductController {

    private static final List<ProductDto> SEED_PRODUCTS = List.of(
            new ProductDto(
                    "ai-assistant-pro",
                    "Gói Trợ Lý AI Bán Hàng Pro",
                    "Công nghệ AI",
                    490_000,
                    690_000L,
                    "BÁN CHẠY",
                    4.9,
                    312,
                    "Tự động tư vấn & chốt đơn 24/7 trên Telegram.",
                    "Tích hợp AI trả lời khách hàng tự nhiên theo kịch bản riêng của shop, tự động đồng bộ giỏ hàng và gửi thông báo đơn mới về Telegram quản trị.",
                    List.of(
                            "Hoạt động 24/7 không giới hạn tin nhắn",
                            "Đồng bộ đơn hàng trực tiếp về Telegram",
                            "Hỗ trợ cài đặt & tùy biến theo ngành hàng"
                    ),
                    List.of("1 Tháng", "6 Tháng", "1 Năm"),
                    "linear-gradient(135deg, #0b2919 0%, #07120c 100%)",
                    "bot"
            ),
            new ProductDto(
                    "smart-earbuds-x1",
                    "Tai Nghe Chống Ồn GreenPulse X1",
                    "Phụ kiện",
                    890_000,
                    1_250_000L,
                    "-29%",
                    4.8,
                    184,
                    "ANC 45dB, pin 36 giờ, thiết kế đen nhám viền xanh.",
                    "Tai nghe không dây chống ồn chủ động thế hệ mới, âm trầm sâu, độ trễ thấp cho làm việc và giải trí, bảo hành 12 tháng 1 đổi 1.",
                    List.of(
                            "Chống ồn chủ động ANC 45dB",
                            "Thời lượng pin lên tới 36 giờ",
                            "Sạc nhanh USB-C 10 phút dùng 4 giờ"
                    ),
                    List.of("Đen Obsidian", "Đen Xanh Neon"),
                    "linear-gradient(135deg, #102a1d 0%, #090e0b 100%)",
                    "headphones"
            ),
            new ProductDto(
                    "powerbank-20k",
                    "Pin Sạc Dự Phòng CyberVolt 20.000mAh",
                    "Phụ kiện",
                    550_000,
                    720_000L,
                    "MỚI",
                    4.9,
                    240,
                    "Sạc nhanh PD 65W, màn hình LED hiển thị công suất.",
                    "Sạc nhanh cho cả điện thoại và laptop mỏng nhẹ, vỏ hợp kim chống trầy phủ đen mờ cao cấp, đạt chuẩn an toàn hàng không.",
                    List.of(
                            "Công suất sạc nhanh 65W PD",
                            "Màn hình LED xanh hiển thị % pin & Watt",
                            "Cáp Type-C tích hợp tiện lợi"
                    ),
                    List.of("20.000mAh", "30.000mAh"),
                    "linear-gradient(135deg, #0f2418 0%, #080c0a 100%)",
                    "zap"
            ),
            new ProductDto(
                    "combo-creator-kit",
                    "Combo Khởi Nghiệp Shop Online 4.0",
                    "Combo Tiết Kiệm",
                    1_290_000,
                    1_890_000L,
                    "TIẾT KIỆM 32%",
                    5.0,
                    95,
                    "Mini App + Bot CSKH + Bộ kịch bản chăm sóc khách.",
                    "Giải pháp trọn gói giúp chủ shop vận hành cửa hàng trực tiếp trong Telegram, tăng tỷ lệ chuyển đổi và giữ chân khách cũ tự động.",
                    List.of(
                            "Mini App chuẩn thương hiệu riêng",
                            "Tự động nhắc đơn & gửi mã giảm giá",
                            "Hỗ trợ kỹ thuật 1-1 trong 90 ngày"
                    ),
                    List.of("Gói Tiêu Chuẩn", "Gói Doanh Nghiệp"),
                    "linear-gradient(135deg, #123320 0%, #06100a 100%)",
                    "sparkles"
            ),
            new ProductDto(
                    "ai-box-hub",
                    "Bộ Điều Khiển Nhà Thông Minh EcoHub AI",
                    "Công nghệ AI",
                    1_450_000,
                    1_790_000L,
                    "HOT",
                    4.7,
                    128,
                    "Điều khiển thiết bị qua giọng nói & Telegram Bot.",
                    "Kết nối tối đa 64 thiết bị Zigbee/Wi-Fi, nhận cảnh báo an ninh và bật tắt thiết bị từ xa chỉ bằng 1 chạm trong Telegram.",
                    List.of(
                            "Kết nối Zigbee 3.0 & Wi-Fi băng tần kép",
                            "Cảnh báo tức thời qua Telegram",
                            "Lắp đặt nhanh trong 5 phút"
                    ),
                    List.of("Bản Standard", "Bản Pro Zigbee"),
                    "linear-gradient(135deg, #0d2b1c 0%, #080d0b 100%)",
                    "cpu"
            ),
            new ProductDto(
                    "security-vpn-1y",
                    "Gói Bảo Mật & Cloud Storage 1TB",
                    "Dịch vụ số",
                    350_000,
                    490_000L,
                    "GIAO NGAY",
                    4.8,
                    410,
                    "Kích hoạt tức thì qua Telegram sau khi thanh toán.",
                    "Lưu trữ dữ liệu tốc độ cao, mã hóa đầu cuối bảo vệ tài khoản kinh doanh và đồng bộ đa thiết bị iOS/Android/Windows/macOS.",
                    List.of(
                            "Kích hoạt tự động trong 60 giây",
                            "Dung lượng 1TB tốc độ cao",
                            "Hỗ trợ tối đa 5 thiết bị cùng lúc"
                    ),
                    List.of("6 Tháng", "12 Tháng"),
                    "linear-gradient(135deg, #0b2416 0%, #060908 100%)",
                    "shield"
            )
    );

    @GetMapping
    public ApiResponse<List<ProductDto>> listProducts() {
        return ApiResponse.ok(SEED_PRODUCTS);
    }

    @GetMapping("/{id}")
    public ApiResponse<ProductDto> getProduct(@PathVariable String id) {
        return SEED_PRODUCTS.stream()
                .filter(p -> p.id().equals(id))
                .findFirst()
                .map(ApiResponse::ok)
                .orElseGet(() -> ApiResponse.error("Không tìm thấy sản phẩm"));
    }
}

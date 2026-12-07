package com.aishop.controller;

import com.aishop.bot.service.TelegramApiClient;
import com.aishop.dto.request.CreateOrderRequest;
import com.aishop.dto.response.ApiResponse;
import com.aishop.dto.response.OrderResponse;
import jakarta.validation.Valid;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

@RestController
@RequestMapping("/api/v1/orders")
public class OrderController {

    private static final Logger log = LoggerFactory.getLogger(OrderController.class);
    private static final DateTimeFormatter FORMATTER = DateTimeFormatter.ofPattern("HH:mm dd/MM/yyyy");

    private final TelegramApiClient telegramApiClient;
    private final List<OrderResponse> orders = new CopyOnWriteArrayList<>();

    public OrderController(TelegramApiClient telegramApiClient) {
        this.telegramApiClient = telegramApiClient;
    }

    @GetMapping
    public ApiResponse<List<OrderResponse>> listOrders() {
        return ApiResponse.ok(orders);
    }

    @PostMapping
    public ApiResponse<OrderResponse> createOrder(@Valid @RequestBody CreateOrderRequest request) {
        long subtotal = request.items().stream()
                .mapToLong(i -> i.unitPrice() * i.quantity())
                .sum();
        long discount = "KINHBAC10".equalsIgnoreCase(request.promoCode())
                ? Math.round(subtotal * 0.10)
                : 0;
        long total = Math.max(0, subtotal - discount);

        String orderCode = "AKB-" + String.valueOf(System.currentTimeMillis()).substring(7);
        OrderResponse order = new OrderResponse(
                orderCode,
                request.customerName(),
                request.phone(),
                request.address(),
                request.paymentMethod(),
                "CHỜ XÁC NHẬN",
                subtotal,
                discount,
                total,
                ZonedDateTime.now().format(FORMATTER),
                request.items()
        );
        orders.add(0, order);

        if (request.telegramUserId() != null) {
            try {
                String msg = "Xác nhận đơn hàng #" + orderCode + "\n"
                        + "Khách hàng: " + request.customerName() + "\n"
                        + "Tổng thanh toán: " + String.format("%,d", total) + "đ\n"
                        + "Trạng thái: CHỜ XÁC NHẬN\n\n"
                        + "Cảm ơn bạn đã mua sắm tại AI Kinh Bắc!";
                telegramApiClient.sendMessage(request.telegramUserId(), msg);
            } catch (Exception e) {
                log.warn("Could not send Telegram order confirmation: {}", e.getMessage());
            }
        }

        return ApiResponse.ok("Đặt hàng thành công", order);
    }
}

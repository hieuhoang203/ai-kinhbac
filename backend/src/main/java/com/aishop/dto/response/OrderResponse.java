package com.aishop.dto.response;

import com.aishop.dto.request.CreateOrderRequest;

import java.util.List;

public record OrderResponse(
        String orderCode,
        String customerName,
        String phone,
        String address,
        String paymentMethod,
        String status,
        long subtotal,
        long discount,
        long totalAmount,
        String createdAt,
        List<CreateOrderRequest.OrderItemRequest> items
) {
}

package com.aishop.dto.request;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;

import java.util.List;

public record CreateOrderRequest(
        Long telegramUserId,
        String telegramUsername,
        @NotBlank String customerName,
        @NotBlank String phone,
        @NotBlank String address,
        String note,
        @NotBlank String paymentMethod,
        String promoCode,
        @NotEmpty @Valid List<OrderItemRequest> items
) {
    public record OrderItemRequest(
            @NotBlank String productId,
            @NotBlank String productName,
            String variant,
            @Min(1) int quantity,
            @Min(0) long unitPrice
    ) {
    }
}

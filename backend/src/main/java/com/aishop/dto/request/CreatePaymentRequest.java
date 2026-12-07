package com.aishop.dto.request;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;

public record CreatePaymentRequest(
        @NotBlank String productId,
        @NotBlank String productName,
        @Min(1) int quantity,
        @Min(1000) long amount,
        String customerEmail,
        Long telegramUserId,
        String returnUrl,
        String cancelUrl
) {
}

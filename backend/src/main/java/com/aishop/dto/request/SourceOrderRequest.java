package com.aishop.dto.request;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;

public record SourceOrderRequest(
        @NotBlank String productId,
        @Min(1) int quantity,
        String clientOrderCode,
        String customerEmail,
        Long telegramUserId
) {
}

package com.aishop.controller;

import com.aishop.bot.service.TelegramApiClient;
import com.aishop.config.TelegramProperties;
import com.aishop.dto.request.SourceOrderRequest;
import com.aishop.dto.response.ApiResponse;
import com.aishop.service.AltivoxClientService;
import com.aishop.service.PricingService;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.Valid;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/v1/source")
public class AltivoxController {

    private static final Logger log = LoggerFactory.getLogger(AltivoxController.class);

    private final AltivoxClientService altivoxClientService;
    private final PricingService pricingService;
    private final TelegramApiClient telegramApiClient;
    private final TelegramProperties telegramProperties;

    public AltivoxController(
            AltivoxClientService altivoxClientService,
            PricingService pricingService,
            TelegramApiClient telegramApiClient,
            TelegramProperties telegramProperties
    ) {
        this.altivoxClientService = altivoxClientService;
        this.pricingService = pricingService;
        this.telegramApiClient = telegramApiClient;
        this.telegramProperties = telegramProperties;
    }

    @PostMapping("/connect")
    public ApiResponse<JsonNode> connect(@RequestBody(required = false) Map<String, String> body) {
        String clientName = body != null ? body.getOrDefault("clientName", "AI Kinh Bắc") : "AI Kinh Bắc";
        String botUsername = body != null && body.get("botUsername") != null
                ? body.get("botUsername")
                : telegramProperties.botUsername();
        return ApiResponse.ok(altivoxClientService.connectExternalClient(clientName, botUsername));
    }

    @GetMapping("/catalog")
    public ApiResponse<JsonNode> getCatalog() {
        return ApiResponse.ok(pricingService.applyMarkupToCatalog(altivoxClientService.getCatalog()));
    }

    @GetMapping("/categories")
    public ApiResponse<JsonNode> getCategories() {
        return ApiResponse.ok(altivoxClientService.getCategories());
    }

    @GetMapping("/balance")
    public ApiResponse<JsonNode> getBalance() {
        return ApiResponse.ok(altivoxClientService.getBalance());
    }

    @PostMapping("/orders")
    public ApiResponse<JsonNode> createOrder(@Valid @RequestBody SourceOrderRequest request) {
        JsonNode result = altivoxClientService.createOrder(request);

        if (request.telegramUserId() != null && result != null && result.path("success").asBoolean(false)) {
            String orderCode = result.path("orderCode").asText("");
            String deliveredText = result.path("deliveredText").asText("");
            String msg = "Đặt hàng thành công!\n"
                    + "Mã đơn: " + orderCode + "\n"
                    + (deliveredText.isBlank() ? "" : "\nThông tin bàn giao:\n" + deliveredText);
            try {
                telegramApiClient.sendMessage(request.telegramUserId(), msg);
            } catch (Exception e) {
                log.warn("Failed to notify Telegram user {}: {}", request.telegramUserId(), e.getMessage());
            }
        }

        return ApiResponse.ok(result);
    }

    @GetMapping("/orders/{code}")
    public ApiResponse<JsonNode> getOrderByCode(@PathVariable String code) {
        return ApiResponse.ok(altivoxClientService.getOrderByCode(code));
    }
}

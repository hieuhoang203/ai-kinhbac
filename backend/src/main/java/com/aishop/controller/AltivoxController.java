package com.aishop.controller;

import com.aishop.dto.request.SourceOrderRequest;
import com.aishop.dto.response.ApiResponse;
import com.aishop.service.AltivoxClientService;
import com.aishop.service.PricingService;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.Valid;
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

    private final AltivoxClientService altivoxClientService;
    private final PricingService pricingService;

    public AltivoxController(
            AltivoxClientService altivoxClientService,
            PricingService pricingService
    ) {
        this.altivoxClientService = altivoxClientService;
        this.pricingService = pricingService;
    }

    @PostMapping("/connect")
    public ApiResponse<JsonNode> connect(@RequestBody(required = false) Map<String, String> body) {
        String clientName = body != null ? body.getOrDefault("clientName", "AI Kinh Bắc") : "AI Kinh Bắc";
        String botUsername = body != null && body.get("botUsername") != null
                ? body.get("botUsername")
                : null;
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
        // Telegram buyer notification + source balance alert is handled by the frontend
        // (payos-server.ts) to avoid duplicate messages and to provide full balance summary
        // across all sources (Altivox, CatAI, Matrix Digital).
        JsonNode result = altivoxClientService.createOrder(request);
        return ApiResponse.ok(result);
    }

    @GetMapping("/orders/{code}")
    public ApiResponse<JsonNode> getOrderByCode(@PathVariable String code) {
        return ApiResponse.ok(altivoxClientService.getOrderByCode(code));
    }
}

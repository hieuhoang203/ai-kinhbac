package com.aishop.controller;

import com.aishop.dto.request.CreatePaymentRequest;
import com.aishop.dto.response.ApiResponse;
import com.aishop.service.PayOsService;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.Valid;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.Map;

@RestController
@RequestMapping("/api/v1/payments/payos")
public class PayOsController {

    private final PayOsService payOsService;

    public PayOsController(PayOsService payOsService) {
        this.payOsService = payOsService;
    }

    @PostMapping("/create")
    public ApiResponse<Map<String, Object>> createPayment(@Valid @RequestBody CreatePaymentRequest request) {
        return ApiResponse.ok(payOsService.createPayment(request));
    }

    @GetMapping("/{orderCode}/status")
    public ApiResponse<Map<String, Object>> checkStatus(@PathVariable long orderCode) {
        return ApiResponse.ok(payOsService.checkStatusAndFulfill(orderCode));
    }

    @GetMapping(value = "/{orderCode}/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamOrderEvents(@PathVariable long orderCode) {
        return payOsService.subscribeOrderEvents(orderCode);
    }

    @PostMapping("/webhook")
    public ApiResponse<Map<String, Object>> handleWebhook(@RequestBody JsonNode payload) {
        return ApiResponse.ok(payOsService.handleWebhook(payload));
    }
}

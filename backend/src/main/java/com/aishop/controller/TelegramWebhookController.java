package com.aishop.controller;

import com.aishop.bot.handler.TelegramUpdateDispatcher;
import com.aishop.bot.service.TelegramApiClient;
import com.aishop.config.TelegramProperties;
import com.aishop.dto.response.ApiResponse;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/telegram")
public class TelegramWebhookController {

    private final TelegramProperties telegramProperties;
    private final TelegramUpdateDispatcher dispatcher;
    private final TelegramApiClient telegramApiClient;

    public TelegramWebhookController(
            TelegramProperties telegramProperties,
            TelegramUpdateDispatcher dispatcher,
            TelegramApiClient telegramApiClient
    ) {
        this.telegramProperties = telegramProperties;
        this.dispatcher = dispatcher;
        this.telegramApiClient = telegramApiClient;
    }

    @GetMapping("/me")
    public ApiResponse<JsonNode> getBotInfo() {
        return ApiResponse.ok(telegramApiClient.getMe().path("result"));
    }

    @PostMapping("/webhook")
    public ResponseEntity<Void> onUpdateReceived(
            @RequestHeader(value = "X-Telegram-Bot-Api-Secret-Token", required = false) String secretToken,
            @RequestBody JsonNode update
    ) {
        String expectedSecret = telegramProperties.webhookSecret();
        if (expectedSecret != null && !expectedSecret.isBlank() && !expectedSecret.equals(secretToken)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }

        dispatcher.dispatch(update);
        return ResponseEntity.ok().build();
    }
}

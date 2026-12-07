package com.aishop.bot.service;

import com.aishop.config.TelegramProperties;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.util.Map;

@Service
public class TelegramApiClient {

    private final TelegramProperties properties;
    private final RestClient restClient;

    public TelegramApiClient(TelegramProperties properties) {
        this.properties = properties;
        this.restClient = RestClient.builder()
                .baseUrl("https://api.telegram.org")
                .build();
    }

    public JsonNode getMe() {
        ensureToken();
        return restClient.get()
                .uri("/bot{token}/getMe", properties.botToken())
                .retrieve()
                .body(JsonNode.class);
    }

    public JsonNode getUpdates(long offset, int timeoutSeconds) {
        ensureToken();
        return restClient.get()
                .uri("/bot{token}/getUpdates?offset={offset}&timeout={timeout}",
                        properties.botToken(), offset, timeoutSeconds)
                .retrieve()
                .body(JsonNode.class);
    }

    public void deleteWebhook() {
        ensureToken();
        restClient.post()
                .uri("/bot{token}/deleteWebhook", properties.botToken())
                .retrieve()
                .toBodilessEntity();
    }

    public void sendMessage(Long chatId, String text) {
        String token = properties.botToken();
        if (token == null || token.isBlank()) {
            return;
        }

        restClient.post()
                .uri("/bot{token}/sendMessage", token)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("chat_id", chatId, "text", text))
                .retrieve()
                .toBodilessEntity();
    }

    public void sendMessageWithWebApp(Long chatId, String text, String buttonText, String webAppUrl) {
        String token = properties.botToken();
        if (token == null || token.isBlank()) {
            return;
        }

        Map<String, Object> button = Map.of(
                "text", buttonText,
                "web_app", Map.of("url", webAppUrl)
        );
        Map<String, Object> replyMarkup = Map.of(
                "inline_keyboard", java.util.List.of(java.util.List.of(button))
        );

        restClient.post()
                .uri("/bot{token}/sendMessage", token)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "chat_id", chatId,
                        "text", text,
                        "reply_markup", replyMarkup
                ))
                .retrieve()
                .toBodilessEntity();
    }

    public void sendMessageWithUrl(Long chatId, String text, String buttonText, String url) {
        String token = properties.botToken();
        if (token == null || token.isBlank()) {
            return;
        }

        Map<String, Object> button = Map.of(
                "text", buttonText,
                "url", url
        );
        Map<String, Object> replyMarkup = Map.of(
                "inline_keyboard", java.util.List.of(java.util.List.of(button))
        );

        restClient.post()
                .uri("/bot{token}/sendMessage", token)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "chat_id", chatId,
                        "text", text,
                        "reply_markup", replyMarkup
                ))
                .retrieve()
                .toBodilessEntity();
    }

    private void ensureToken() {
        if (properties.botToken() == null || properties.botToken().isBlank()) {
            throw new IllegalStateException("TELEGRAM_BOT_TOKEN is not configured");
        }
    }
}

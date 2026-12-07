package com.aishop.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.telegram")
public record TelegramProperties(
        String mode,
        String botUsername,
        String botToken,
        String webhookUrl,
        String webhookSecret,
        String miniAppUrl,
        String adminIds
) {
    public boolean isAdminUser(Long userId) {
        if (adminIds == null || adminIds.isBlank()) {
            return true;
        }
        if (userId == null) {
            return false;
        }
        for (String part : adminIds.split(",")) {
            if (part.trim().equals(String.valueOf(userId))) {
                return true;
            }
        }
        return false;
    }
}

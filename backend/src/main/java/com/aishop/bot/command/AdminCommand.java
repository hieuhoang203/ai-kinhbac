package com.aishop.bot.command;

import com.aishop.bot.service.TelegramApiClient;
import com.aishop.config.TelegramProperties;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Component;

/**
 * Hidden admin command (/admin) — intentionally NOT registered in Telegram's setMyCommands menu.
 * Silently ignores non-admin users when TELEGRAM_ADMIN_IDS is configured.
 */
@Component
public class AdminCommand implements BotCommand {

    private final TelegramApiClient telegramApiClient;
    private final TelegramProperties telegramProperties;

    public AdminCommand(TelegramApiClient telegramApiClient, TelegramProperties telegramProperties) {
        this.telegramApiClient = telegramApiClient;
        this.telegramProperties = telegramProperties;
    }

    @Override
    public String command() {
        return "/admin";
    }

    @Override
    public void handle(Long chatId, JsonNode message) {
        Long userId = message.path("from").path("id").asLong(0L);
        if (!telegramProperties.isAdminUser(userId)) {
            // Silently ignore so regular users never discover this command exists
            return;
        }

        String baseUrl = telegramProperties.miniAppUrl();
        if (baseUrl != null && baseUrl.startsWith("https://")) {
            String adminUrl = baseUrl.replaceAll("/+$", "") + "/admin/pricing";
            telegramApiClient.sendMessageWithUrl(
                    chatId,
                    "Chào Admin! Nhấn nút bên dưới để mở trang Web Quản lý giá bán:\n" + adminUrl,
                    "Mở Web Quản Trị Admin",
                    adminUrl
            );
        } else {
            telegramApiClient.sendMessage(
                    chatId,
                    "Chưa cấu hình TELEGRAM_MINI_APP_URL (HTTPS) để mở trang Admin."
            );
        }
    }
}

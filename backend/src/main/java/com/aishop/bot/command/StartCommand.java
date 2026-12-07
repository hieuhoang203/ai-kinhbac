package com.aishop.bot.command;

import com.aishop.bot.service.TelegramApiClient;
import com.aishop.config.TelegramProperties;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Component;

@Component
public class StartCommand implements BotCommand {

    private final TelegramApiClient telegramApiClient;
    private final TelegramProperties telegramProperties;

    public StartCommand(TelegramApiClient telegramApiClient, TelegramProperties telegramProperties) {
        this.telegramApiClient = telegramApiClient;
        this.telegramProperties = telegramProperties;
    }

    @Override
    public String command() {
        return "/start";
    }

    @Override
    public void handle(Long chatId, JsonNode message) {
        String firstName = message.path("from").path("first_name").asText("bạn");
        String miniAppUrl = telegramProperties.miniAppUrl();

        String welcomeText = "Xin chào " + firstName + "!\n\n"
                + "Chào mừng bạn đến với AI Kinh Bắc Store.\n"
                + "Nhấn nút bên dưới để mở cửa hàng Mini App và nhận mã giảm giá KINHBAC10 (giảm 10%).";

        if (miniAppUrl != null && miniAppUrl.startsWith("https://")) {
            telegramApiClient.sendMessageWithWebApp(
                    chatId,
                    welcomeText,
                    "Mở Cửa Hàng AI Kinh Bắc",
                    miniAppUrl
            );
        } else {
            telegramApiClient.sendMessage(chatId, welcomeText);
        }
    }
}

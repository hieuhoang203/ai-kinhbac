package com.aishop.bot.command;

import com.fasterxml.jackson.databind.JsonNode;

public interface BotCommand {

    String command();

    void handle(Long chatId, JsonNode message);
}

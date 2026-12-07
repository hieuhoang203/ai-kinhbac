package com.aishop.bot.handler;

import com.aishop.bot.command.BotCommand;
import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

@Component
public class TelegramUpdateDispatcher {

    private static final Logger log = LoggerFactory.getLogger(TelegramUpdateDispatcher.class);
    private final Map<String, BotCommand> commands;

    public TelegramUpdateDispatcher(List<BotCommand> commandList) {
        this.commands = commandList.stream()
                .collect(Collectors.toMap(BotCommand::command, Function.identity()));
    }

    public void dispatch(JsonNode update) {
        if (update.has("message")) {
            JsonNode message = update.get("message");
            Long chatId = message.path("chat").path("id").asLong();
            String text = message.path("text").asText("").trim();

            String commandKey = text.split("\\s+")[0];
            BotCommand handler = commands.get(commandKey);
            if (handler != null) {
                handler.handle(chatId, message);
            } else {
                log.debug("Unhandled text message from chatId={}: {}", chatId, text);
            }
        } else if (update.has("callback_query")) {
            log.debug("Received callback_query update");
        }
    }
}

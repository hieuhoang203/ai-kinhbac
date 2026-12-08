package com.aishop.bot.service;

import com.aishop.bot.handler.TelegramUpdateDispatcher;
import com.aishop.config.TelegramProperties;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@Service
@ConditionalOnProperty(name = "app.telegram.mode", havingValue = "polling", matchIfMissing = false)
public class TelegramPollingService {

    private static final Logger log = LoggerFactory.getLogger(TelegramPollingService.class);

    private final TelegramProperties properties;
    private final TelegramApiClient apiClient;
    private final TelegramUpdateDispatcher dispatcher;
    private final AtomicBoolean running = new AtomicBoolean(false);
    private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "telegram-polling");
        t.setDaemon(true);
        return t;
    });

    public TelegramPollingService(
            TelegramProperties properties,
            TelegramApiClient apiClient,
            TelegramUpdateDispatcher dispatcher
    ) {
        this.properties = properties;
        this.apiClient = apiClient;
        this.dispatcher = dispatcher;
    }

    @PostConstruct
    public void start() {
        if (properties.botToken() == null || properties.botToken().isBlank()) {
            log.warn("Telegram polling disabled: TELEGRAM_BOT_TOKEN is empty.");
            return;
        }

        running.set(true);
        executor.submit(this::pollLoop);
    }

    private void pollLoop() {
        try {
            apiClient.deleteWebhook();
            JsonNode me = apiClient.getMe();
            log.info("Connected to Telegram Bot via Long Polling: @{}",
                    me.path("result").path("username").asText("unknown"));
        } catch (Exception e) {
            log.error("Failed to initialize Telegram polling: {}", e.getMessage());
            return;
        }

        long offset = 0;
        while (running.get()) {
            try {
                JsonNode response = apiClient.getUpdates(offset, 25);
                if (response != null && response.path("ok").asBoolean(false)) {
                    for (JsonNode update : response.path("result")) {
                        long updateId = update.path("update_id").asLong();
                        offset = Math.max(offset, updateId + 1);
                        dispatcher.dispatch(update);
                    }
                }
            } catch (Exception e) {
                log.warn("Error polling Telegram updates: {}", e.getMessage());
                try {
                    Thread.sleep(3000);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }
    }

    @PreDestroy
    public void stop() {
        running.set(false);
        executor.shutdownNow();
    }
}

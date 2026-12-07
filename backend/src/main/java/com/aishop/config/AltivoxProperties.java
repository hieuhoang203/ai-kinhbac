package com.aishop.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.altivox")
public record AltivoxProperties(
        String baseUrl,
        String apiKey,
        int markupPercent
) {
}

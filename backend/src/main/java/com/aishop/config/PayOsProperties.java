package com.aishop.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.payos")
public record PayOsProperties(
        String baseUrl,
        String clientId,
        String apiKey,
        String checksumKey
) {
}

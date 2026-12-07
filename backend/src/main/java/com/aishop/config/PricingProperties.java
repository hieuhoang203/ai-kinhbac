package com.aishop.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.pricing")
public record PricingProperties(
        double markupPercent,
        long markupFixed,
        long roundStep,
        String overridesJson
) {
}

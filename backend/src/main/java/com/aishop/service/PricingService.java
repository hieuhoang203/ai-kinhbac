package com.aishop.service;

import com.aishop.config.PricingProperties;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Service;

import java.util.Collections;
import java.util.Map;

@Service
public class PricingService {

    private final PricingProperties properties;
    private final ObjectMapper objectMapper;

    public PricingService(PricingProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    public long calculateSellingPrice(String productId, long costPrice) {
        Map<String, Long> overrides = parseOverrides();
        Long override = overrides.get(productId);
        // Anti-Loss Guard: fall back to markup formula if upstream cost >= hardcoded override
        if (override != null && override > costPrice) {
            return override;
        }

        double raw = costPrice * (1.0 + properties.markupPercent() / 100.0) + properties.markupFixed();
        long step = properties.roundStep() > 1 ? properties.roundStep() : 1;
        return (long) (Math.ceil(raw / step) * step);
    }

    public JsonNode applyMarkupToCatalog(JsonNode catalog) {
        if (catalog == null || !catalog.isObject() || !catalog.has("products")) {
            return catalog;
        }
        ObjectNode copy = catalog.deepCopy();
        JsonNode productsNode = copy.get("products");
        if (productsNode != null && productsNode.isArray()) {
            ArrayNode products = (ArrayNode) productsNode;
            for (JsonNode item : products) {
                if (item.isObject()) {
                    ObjectNode prod = (ObjectNode) item;
                    String id = prod.path("id").asText("");
                    long costPrice = prod.path("price").asLong(0);
                    prod.put("price", calculateSellingPrice(id, costPrice));
                }
            }
        }
        return copy;
    }

    private Map<String, Long> parseOverrides() {
        String json = properties.overridesJson();
        if (json == null || json.isBlank()) {
            return Collections.emptyMap();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return Collections.emptyMap();
        }
    }
}

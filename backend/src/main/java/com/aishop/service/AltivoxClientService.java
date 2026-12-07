package com.aishop.service;

import com.aishop.config.AltivoxProperties;
import com.aishop.dto.request.SourceOrderRequest;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.util.LinkedHashMap;
import java.util.Map;

@Service
public class AltivoxClientService {

    private static final String API_KEY_HEADER = "X-Source-Api-Key";
    private final AltivoxProperties properties;
    private final RestClient restClient;

    public AltivoxClientService(AltivoxProperties properties) {
        this.properties = properties;
        this.restClient = RestClient.builder()
                .baseUrl(properties.baseUrl())
                .defaultHeader("User-Agent", "AiShop-Backend/1.0")
                .build();
    }

    /**
     * 1. POST /internal-source/v1/connect
     */
    public JsonNode connectExternalClient(String clientName, String botUsername) {
        ensureApiKey();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("botUsername", botUsername);
        if (clientName != null && !clientName.isBlank()) {
            body.put("clientName", clientName);
        }

        return restClient.post()
                .uri("/internal-source/v1/connect")
                .header(API_KEY_HEADER, properties.apiKey())
                .contentType(MediaType.APPLICATION_JSON)
                .body(body)
                .retrieve()
                .body(JsonNode.class);
    }

    /**
     * 2. GET /internal-source/v1/catalog
     */
    public JsonNode getCatalog() {
        ensureApiKey();
        return restClient.get()
                .uri("/internal-source/v1/catalog")
                .header(API_KEY_HEADER, properties.apiKey())
                .retrieve()
                .body(JsonNode.class);
    }

    /**
     * 3. GET /internal-source/v1/categories
     */
    public JsonNode getCategories() {
        ensureApiKey();
        return restClient.get()
                .uri("/internal-source/v1/categories")
                .header(API_KEY_HEADER, properties.apiKey())
                .retrieve()
                .body(JsonNode.class);
    }

    /**
     * 4. GET /internal-source/v1/balance
     */
    public JsonNode getBalance() {
        ensureApiKey();
        return restClient.get()
                .uri("/internal-source/v1/balance")
                .header(API_KEY_HEADER, properties.apiKey())
                .retrieve()
                .body(JsonNode.class);
    }

    /**
     * 5. POST /internal-source/v1/orders
     */
    public JsonNode createOrder(SourceOrderRequest request) {
        ensureApiKey();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("productId", request.productId());
        body.put("quantity", request.quantity());
        if (request.clientOrderCode() != null && !request.clientOrderCode().isBlank()) {
            body.put("clientOrderCode", request.clientOrderCode());
        }
        if (request.customerEmail() != null && !request.customerEmail().isBlank()) {
            body.put("customerEmail", request.customerEmail());
        }

        return restClient.post()
                .uri("/internal-source/v1/orders")
                .header(API_KEY_HEADER, properties.apiKey())
                .contentType(MediaType.APPLICATION_JSON)
                .body(body)
                .retrieve()
                .body(JsonNode.class);
    }

    /**
     * 6. GET /internal-source/v1/orders/{code}
     */
    public JsonNode getOrderByCode(String code) {
        ensureApiKey();
        return restClient.get()
                .uri("/internal-source/v1/orders/{code}", code)
                .header(API_KEY_HEADER, properties.apiKey())
                .retrieve()
                .body(JsonNode.class);
    }

    private void ensureApiKey() {
        if (properties.apiKey() == null || properties.apiKey().isBlank()) {
            throw new IllegalStateException("ALTIVOX_API_KEY chưa được cấu hình");
        }
    }
}

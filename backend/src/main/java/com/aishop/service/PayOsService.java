package com.aishop.service;

import com.aishop.bot.service.TelegramApiClient;
import com.aishop.config.PayOsProperties;
import com.aishop.dto.request.CreatePaymentRequest;
import com.aishop.dto.request.SourceOrderRequest;
import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicBoolean;

@Service
public class PayOsService {

    private static final Logger log = LoggerFactory.getLogger(PayOsService.class);

    private final PayOsProperties properties;
    private final AltivoxClientService altivoxClientService;
    private final PricingService pricingService;
    private final TelegramApiClient telegramApiClient;
    private final RestClient restClient;
    private final Map<Long, PendingOrder> pendingOrders = new ConcurrentHashMap<>();
    private final Map<Long, List<SseEmitter>> sseEmitters = new ConcurrentHashMap<>();

    public PayOsService(
            PayOsProperties properties,
            AltivoxClientService altivoxClientService,
            PricingService pricingService,
            TelegramApiClient telegramApiClient
    ) {
        this.properties = properties;
        this.altivoxClientService = altivoxClientService;
        this.pricingService = pricingService;
        this.telegramApiClient = telegramApiClient;
        this.restClient = RestClient.builder()
                .baseUrl(properties.baseUrl())
                .build();
    }

    public Map<String, Object> createPayment(CreatePaymentRequest req) {
        // Compute authoritative retail price server-side from Altivox cost price + markup
        long authoritativeAmount = req.amount();
        JsonNode catalog = altivoxClientService.getCatalog();
        if (catalog != null && catalog.has("products")) {
            for (JsonNode p : catalog.path("products")) {
                if (req.productId().equals(p.path("id").asText())) {
                    long unitSelling = pricingService.calculateSellingPrice(
                            req.productId(),
                            p.path("price").asLong(0)
                    );
                    authoritativeAmount = unitSelling * req.quantity();
                    break;
                }
            }
        }

        long orderCode = Long.parseLong(String.valueOf(System.currentTimeMillis()).substring(5));
        String description = "AI_KinhBAC " + orderCode;
        String returnUrl = (req.returnUrl() != null && !req.returnUrl().isBlank())
                ? req.returnUrl()
                : "https://t.me/aikinhbac_bot";
        String cancelUrl = (req.cancelUrl() != null && !req.cancelUrl().isBlank())
                ? req.cancelUrl()
                : returnUrl;

        String rawSig = "amount=" + authoritativeAmount
                + "&cancelUrl=" + cancelUrl
                + "&description=" + description
                + "&orderCode=" + orderCode
                + "&returnUrl=" + returnUrl;
        String signature = hmacSha256(rawSig, properties.checksumKey());

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("orderCode", orderCode);
        body.put("amount", authoritativeAmount);
        body.put("description", description);
        body.put("items", List.of(Map.of(
                "name", req.productName(),
                "quantity", req.quantity(),
                "price", authoritativeAmount / req.quantity()
        )));
        body.put("returnUrl", returnUrl);
        body.put("cancelUrl", cancelUrl);
        body.put("signature", signature);

        JsonNode response = restClient.post()
                .uri("/v2/payment-requests")
                .header("x-client-id", properties.clientId())
                .header("x-api-key", properties.apiKey())
                .contentType(MediaType.APPLICATION_JSON)
                .body(body)
                .retrieve()
                .body(JsonNode.class);

        pendingOrders.put(orderCode, new PendingOrder(orderCode, description, req));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("orderCode", orderCode);
        result.put("description", description);
        result.put("payos", response);
        return result;
    }

    public Map<String, Object> checkStatusAndFulfill(long orderCode) {
        JsonNode payosResp = restClient.get()
                .uri("/v2/payment-requests/{orderCode}", orderCode)
                .header("x-client-id", properties.clientId())
                .header("x-api-key", properties.apiKey())
                .retrieve()
                .body(JsonNode.class);

        String status = payosResp != null
                ? payosResp.path("data").path("status").asText("PENDING")
                : "UNKNOWN";

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("orderCode", orderCode);
        out.put("status", status);
        out.put("payos", payosResp);

        if ("PAID".equalsIgnoreCase(status)) {
            out.put("fulfillment", fulfillOnce(orderCode));
        }

        return out;
    }

    public Map<String, Object> handleWebhook(JsonNode payload) {
        String signature = payload.path("signature").asText("");
        JsonNode dataNode = payload.path("data");
        if (!verifyWebhookSignature(dataNode, signature)) {
            throw new IllegalArgumentException("Invalid payOS webhook signature");
        }

        long orderCode = dataNode.path("orderCode").asLong(0);
        String code = payload.path("code").asText("");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("orderCode", orderCode);
        result.put("verified", true);

        if ("00".equals(code) && orderCode > 0) {
            result.put("fulfillment", fulfillOnce(orderCode));
        }
        return result;
    }

    public SseEmitter subscribeOrderEvents(long orderCode) {
        SseEmitter emitter = new SseEmitter(15 * 60 * 1000L);
        PendingOrder pending = pendingOrders.get(orderCode);
        if (pending != null && pending.fulfilled.get()) {
            try {
                emitter.send(SseEmitter.event()
                        .name("paid")
                        .data(Map.of(
                                "orderCode", orderCode,
                                "status", "PAID",
                                "fulfillment", pending.fulfillmentResult
                        )));
                emitter.complete();
            } catch (IOException e) {
                emitter.completeWithError(e);
            }
            return emitter;
        }

        List<SseEmitter> list = sseEmitters.computeIfAbsent(orderCode, k -> new CopyOnWriteArrayList<>());
        list.add(emitter);
        Runnable cleanup = () -> list.remove(emitter);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);
        emitter.onError(ex -> cleanup.run());

        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data(Map.of("orderCode", orderCode, "status", "PENDING")));
        } catch (IOException e) {
            cleanup.run();
        }
        return emitter;
    }

    private void pushPaidEvent(long orderCode, Map<String, Object> fulfillment) {
        List<SseEmitter> emitters = sseEmitters.remove(orderCode);
        if (emitters == null) return;
        Map<String, Object> payload = Map.of(
                "orderCode", orderCode,
                "status", "PAID",
                "fulfillment", fulfillment
        );
        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(SseEmitter.event().name("paid").data(payload));
                emitter.complete();
            } catch (IOException e) {
                emitter.completeWithError(e);
            }
        }
    }

    private Map<String, Object> fulfillOnce(long orderCode) {
        PendingOrder pending = pendingOrders.get(orderCode);
        if (pending == null) {
            return Map.of("success", false, "message", "Không tìm thấy thông tin đơn chờ cho mã " + orderCode);
        }

        if (pending.fulfilled.compareAndSet(false, true)) {
            try {
                SourceOrderRequest sourceReq = new SourceOrderRequest(
                        pending.request.productId(),
                        pending.request.quantity(),
                        "AI_KinhBAC_" + orderCode,
                        pending.request.customerEmail(),
                        pending.request.telegramUserId()
                );
                JsonNode sourceResp = altivoxClientService.createOrder(sourceReq);
                pending.fulfillmentResult = Map.of(
                        "success", sourceResp != null && sourceResp.path("success").asBoolean(false),
                        "sourceOrder", sourceResp != null ? sourceResp : Map.of()
                );

                if (pending.request.telegramUserId() != null && sourceResp != null
                        && sourceResp.path("success").asBoolean(false)) {
                    String msg = "Thanh toán thành công đơn #" + orderCode + "!\n"
                            + "Mã đơn nguồn: " + sourceResp.path("orderCode").asText("") + "\n\n"
                            + sourceResp.path("deliveredText").asText("");
                    telegramApiClient.sendMessage(pending.request.telegramUserId(), msg);
                }
            } catch (Exception e) {
                log.error("Altivox fulfillment failed for order {}: {}", orderCode, e.getMessage());
                pending.fulfillmentResult = Map.of(
                        "success", false,
                        "paid", true,
                        "message", "Đã thanh toán nhưng tạo đơn nguồn thất bại: " + e.getMessage()
                );
            } finally {
                pushPaidEvent(orderCode, pending.fulfillmentResult);
            }
        }

        return pending.fulfillmentResult;
    }

    private boolean verifyWebhookSignature(JsonNode dataNode, String expectedSignature) {
        if (dataNode == null || !dataNode.isObject() || expectedSignature == null || expectedSignature.isBlank()) {
            return false;
        }
        TreeMap<String, String> sorted = new TreeMap<>();
        dataNode.fields().forEachRemaining(entry -> {
            JsonNode v = entry.getValue();
            String val = (v == null || v.isNull()) ? "" : v.asText("");
            sorted.put(entry.getKey(), val);
        });
        StringBuilder sb = new StringBuilder();
        sorted.forEach((k, v) -> {
            if (!sb.isEmpty()) sb.append('&');
            sb.append(k).append('=').append(v);
        });
        String computed = hmacSha256(sb.toString(), properties.checksumKey());
        return computed.equalsIgnoreCase(expectedSignature);
    }

    private String hmacSha256(String data, String key) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] raw = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(raw.length * 2);
            for (byte b : raw) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception e) {
            throw new IllegalStateException("Failed to compute HMAC-SHA256", e);
        }
    }

    private static class PendingOrder {
        final long orderCode;
        final String description;
        final CreatePaymentRequest request;
        final AtomicBoolean fulfilled = new AtomicBoolean(false);
        volatile Map<String, Object> fulfillmentResult = Map.of("success", false, "message", "Đang xử lý...");

        PendingOrder(long orderCode, String description, CreatePaymentRequest request) {
            this.orderCode = orderCode;
            this.description = description;
            this.request = request;
        }
    }
}

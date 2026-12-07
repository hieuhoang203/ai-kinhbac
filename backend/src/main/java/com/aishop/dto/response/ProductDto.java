package com.aishop.dto.response;

import java.util.List;

public record ProductDto(
        String id,
        String name,
        String category,
        long price,
        Long originalPrice,
        String badge,
        double rating,
        int soldCount,
        String shortDesc,
        String description,
        List<String> highlights,
        List<String> variants,
        String accentGradient,
        String iconKey
) {
}

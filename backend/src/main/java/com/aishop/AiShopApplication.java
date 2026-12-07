package com.aishop;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class AiShopApplication {

    public static void main(String[] args) {
        SpringApplication.run(AiShopApplication.class, args);
    }
}

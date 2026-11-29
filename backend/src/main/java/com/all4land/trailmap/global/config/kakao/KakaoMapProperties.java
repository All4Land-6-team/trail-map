package com.all4land.trailmap.global.config.kakao;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

@ConfigurationProperties(prefix = "kakao.map")
public record KakaoMapProperties(String baseUrl, String restApiKey, Duration timeout, int placeSearchRadiusMeters) {

    public boolean configured() {
        return restApiKey != null && !restApiKey.isBlank() && !"not-configured".equals(restApiKey);
    }
}

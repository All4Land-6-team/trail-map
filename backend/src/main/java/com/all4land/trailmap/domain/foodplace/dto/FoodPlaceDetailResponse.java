package com.all4land.trailmap.domain.foodplace.dto;

public record FoodPlaceDetailResponse(
        boolean available,
        boolean matched,
        String roadAddress,
        String address,
        String category,
        String phone,
        String kakaoMapUrl,
        RouteSummary walking,
        TransitSummary publicTransit
) {
    public record RouteSummary(int durationSeconds, int distanceMeters, String kakaoMapUrl) {}
    public record TransitSummary(int durationSeconds, int distanceMeters, int transfers, Integer fareWon) {}
}

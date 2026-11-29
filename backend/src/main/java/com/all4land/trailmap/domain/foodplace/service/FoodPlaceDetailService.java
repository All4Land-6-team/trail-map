package com.all4land.trailmap.domain.foodplace.service;

import com.all4land.trailmap.domain.courseroute.exception.CourseRouteException;
import com.all4land.trailmap.domain.foodplace.dto.FoodPlaceDetailResponse;
import com.all4land.trailmap.domain.foodplace.repository.FoodPlaceRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.function.Supplier;

import static com.all4land.trailmap.domain.courseroute.error.CourseRouteErrorCode.INVALID_REQUEST;
import static com.all4land.trailmap.domain.courseroute.error.CourseRouteErrorCode.NOT_FOUND;

@Slf4j
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class FoodPlaceDetailService {
    private final FoodPlaceRepository repository;
    private final KakaoMapClient client;

    public FoodPlaceDetailResponse get(long courseId, String name, String kind, double longitude, double latitude) {
        validate(courseId, name, kind, longitude, latitude);
        var start = repository.findCourseStart(courseId).orElseThrow(() -> new CourseRouteException(NOT_FOUND));
        var destination = new FoodPlaceRepository.Coordinate(longitude, latitude);
        String fallbackMapUrl = kakaoSearchUrl(name);
        if (!client.configured()) {
            return new FoodPlaceDetailResponse(false, false, null, null, null, null,
                    fallbackMapUrl, null, null);
        }

        var place = call("장소", () -> client.findPlace(name, kind, destination)).orElse(null);
        var address = place == null || place.roadAddress() == null
                ? call("주소", () -> client.reverseAddress(destination)).orElse(null) : null;
        var walking = call("도보 경로", () -> client.walk(start, destination)).orElse(null);
        var transit = call("대중교통 경로", () -> client.publicTransit(start, destination)).orElse(null);

        return new FoodPlaceDetailResponse(true, place != null,
                place != null && place.roadAddress() != null ? place.roadAddress() : address == null ? null : address.roadAddress(),
                place != null && place.address() != null ? place.address() : address == null ? null : address.address(),
                place == null ? null : place.category(), place == null ? null : place.phone(),
                place == null ? fallbackMapUrl : place.mapUrl(),
                walking == null ? null : new FoodPlaceDetailResponse.RouteSummary(
                        walking.durationSeconds(), walking.distanceMeters(), walking.mapUrl()),
                transit == null ? null : new FoodPlaceDetailResponse.TransitSummary(
                        transit.durationSeconds(), transit.distanceMeters(), transit.transfers(), transit.fareWon()));
    }

    private <T> Optional<T> call(String label, Supplier<Optional<T>> request) {
        try {
            return request.get();
        } catch (RuntimeException exception) {
            log.warn("카카오 {} 조회 실패: {}", label, exception.getMessage());
            return Optional.empty();
        }
    }

    private static void validate(long courseId, String name, String kind, double longitude, double latitude) {
        if (courseId <= 0 || name == null || name.isBlank() || name.length() > 100
                || !("restaurant".equals(kind) || "cafe".equals(kind))
                || !Double.isFinite(longitude) || longitude < -180 || longitude > 180
                || !Double.isFinite(latitude) || latitude < -90 || latitude > 90) {
            throw new CourseRouteException(INVALID_REQUEST);
        }
    }

    private static String kakaoSearchUrl(String name) {
        String query = URLEncoder.encode(name.trim(), StandardCharsets.UTF_8).replace("+", "%20");
        return "https://map.kakao.com/link/search/" + query;
    }
}

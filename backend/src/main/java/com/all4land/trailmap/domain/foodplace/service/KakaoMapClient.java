package com.all4land.trailmap.domain.foodplace.service;

import com.all4land.trailmap.domain.foodplace.repository.FoodPlaceRepository.Coordinate;
import com.all4land.trailmap.global.config.kakao.KakaoMapProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

@Component
@RequiredArgsConstructor
public class KakaoMapClient {
    private final KakaoMapProperties properties;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder().build();

    public boolean configured() {
        return properties.configured();
    }

    public Optional<Place> findPlace(String name, String kind, Coordinate coordinate) {
        JsonNode response = get("/v2/local/search/keyword.json", Map.of(
                "query", name,
                "x", String.valueOf(coordinate.longitude()),
                "y", String.valueOf(coordinate.latitude()),
                "radius", String.valueOf(properties.placeSearchRadiusMeters()),
                "size", "5",
                "sort", "distance"
        ));
        return parsePlace(response, name, kind);
    }

    public Optional<Address> reverseAddress(Coordinate coordinate) {
        JsonNode response = get("/v2/local/geo/coord2address.json", Map.of(
                "x", String.valueOf(coordinate.longitude()),
                "y", String.valueOf(coordinate.latitude()),
                "input_coord", "WGS84"
        ));
        JsonNode document = first(response.path("documents"));
        if (document == null) return Optional.empty();
        String road = text(document.path("road_address"), "address_name");
        String address = text(document.path("address"), "address_name");
        return road == null && address == null ? Optional.empty() : Optional.of(new Address(road, address));
    }

    public Optional<Route> walk(Coordinate start, Coordinate destination) {
        return parseWalking(get("/v2/routing/walk", routeParameters(start, destination)));
    }

    public Optional<TransitRoute> publicTransit(Coordinate start, Coordinate destination) {
        return parseTransit(get("/v2/routing/publictraffic", routeParameters(start, destination)));
    }

    public static Optional<Place> parsePlace(JsonNode root, String requestedName, String kind) {
        String expectedGroup = "cafe".equals(kind) ? "CE7" : "FD6";
        String normalizedName = normalize(requestedName);
        JsonNode documents = root.path("documents");
        if (!documents.isArray()) return Optional.empty();
        for (JsonNode document : documents) {
            String name = text(document, "place_name");
            if (name == null || !normalize(name).equals(normalizedName)
                    || !expectedGroup.equals(text(document, "category_group_code"))) continue;
            String mapUrl = safeKakaoUrl(text(document, "place_url"));
            if (mapUrl == null) continue;
            return Optional.of(new Place(name, text(document, "category_name"), text(document, "phone"),
                    text(document, "road_address_name"), text(document, "address_name"), mapUrl));
        }
        return Optional.empty();
    }

    public static Optional<Route> parseWalking(JsonNode root) {
        JsonNode properties = root.path("route").path("properties");
        Integer duration = nonNegativeInt(properties, "totalTime");
        Integer distance = nonNegativeInt(properties, "totalDistance");
        if (duration == null || distance == null) return Optional.empty();
        return Optional.of(new Route(duration, distance, safeKakaoUrl(text(properties, "landingUrl"))));
    }

    public static Optional<TransitRoute> parseTransit(JsonNode root) {
        JsonNode route = first(root.path("routes"));
        if (route == null) return Optional.empty();
        JsonNode properties = route.path("properties");
        Integer duration = nonNegativeInt(properties, "totalTime");
        Integer distance = nonNegativeInt(properties, "totalDistance");
        Integer transfers = nonNegativeInt(properties, "transfers");
        if (duration == null || distance == null || transfers == null) return Optional.empty();
        return Optional.of(new TransitRoute(duration, distance, transfers,
                nonNegativeInt(properties.path("fare"), "value")));
    }

    private JsonNode get(String path, Map<String, String> parameters) {
        if (!configured()) throw new IllegalStateException("카카오 REST API 키가 설정되지 않았습니다.");
        String query = new LinkedHashMap<>(parameters).entrySet().stream()
                .map(entry -> encode(entry.getKey()) + "=" + encode(entry.getValue()))
                .reduce((left, right) -> left + "&" + right).orElse("");
        URI uri = URI.create(properties.baseUrl().replaceAll("/+$", "") + path + "?" + query);
        HttpRequest request = HttpRequest.newBuilder(uri)
                .timeout(properties.timeout())
                .header("Authorization", "KakaoAK " + properties.restApiKey())
                .header("Accept", "application/json")
                .GET().build();
        try {
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new IllegalStateException("카카오 지도 API가 " + response.statusCode() + " 상태를 반환했습니다.");
            }
            return objectMapper.readTree(response.body());
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("카카오 지도 API 요청이 중단되었습니다.", exception);
        } catch (IOException exception) {
            throw new IllegalStateException("카카오 지도 API 응답을 읽지 못했습니다.", exception);
        }
    }

    private static Map<String, String> routeParameters(Coordinate start, Coordinate destination) {
        return Map.of(
                "start_x", String.valueOf(start.longitude()),
                "start_y", String.valueOf(start.latitude()),
                "end_x", String.valueOf(destination.longitude()),
                "end_y", String.valueOf(destination.latitude())
        );
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private static JsonNode first(JsonNode array) {
        return array.isArray() && !array.isEmpty() ? array.get(0) : null;
    }

    private static String text(JsonNode node, String field) {
        if (node == null || !node.isObject()) return null;
        String value = node.path(field).asText("").trim();
        return value.isEmpty() ? null : value;
    }

    private static Integer nonNegativeInt(JsonNode node, String field) {
        if (node == null || !node.isObject() || !node.path(field).canConvertToInt()) return null;
        int value = node.path(field).intValue();
        return value >= 0 ? value : null;
    }

    private static String normalize(String value) {
        return value == null ? "" : value.replaceAll("[^\\p{L}\\p{N}]", "").toLowerCase();
    }

    private static String safeKakaoUrl(String value) {
        if (value == null) return null;
        try {
            URI uri = URI.create(value);
            String host = uri.getHost();
            return ("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
                    && host != null && (host.equals("kakao.com") || host.endsWith(".kakao.com")) ? value : null;
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    public record Place(String name, String category, String phone, String roadAddress, String address, String mapUrl) {}
    public record Address(String roadAddress, String address) {}
    public record Route(int durationSeconds, int distanceMeters, String mapUrl) {}
    public record TransitRoute(int durationSeconds, int distanceMeters, int transfers, Integer fareWon) {}
}

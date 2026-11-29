package com.all4land.trailmap.domain.foodplace;

import com.all4land.trailmap.domain.foodplace.service.KakaoMapClient;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class KakaoMapClientTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void 이름과_업종이_일치하는_가까운_장소만_선택한다() throws Exception {
        var root = mapper.readTree("""
                {"documents":[
                  {"place_name":"산아래식당","category_group_code":"CE7","category_name":"음식점 > 카페","phone":"",
                   "road_address_name":"서울 은평구 카페길 1","address_name":"서울 은평구 진관동 1","place_url":"https://place.map.kakao.com/1","distance":"10"},
                  {"place_name":"산 아래 식당","category_group_code":"FD6","category_name":"음식점 > 한식","phone":"02-1",
                   "road_address_name":"서울 은평구 대서문길 10","address_name":"서울 은평구 진관동 2","place_url":"https://place.map.kakao.com/2","distance":"20"}
                ]}
                """);

        var place = KakaoMapClient.parsePlace(root, "산아래식당", "restaurant").orElseThrow();

        assertThat(place.name()).isEqualTo("산 아래 식당");
        assertThat(place.roadAddress()).isEqualTo("서울 은평구 대서문길 10");
        assertThat(place.mapUrl()).isEqualTo("https://place.map.kakao.com/2");
    }

    @Test
    void 도보와_대중교통_요약을_공식_응답_필드에서_읽는다() throws Exception {
        var walk = mapper.readTree("{\"route\":{\"properties\":{\"totalTime\":780,\"totalDistance\":950,\"landingUrl\":\"https://map.kakao.com/walk\"}}}");
        var transit = mapper.readTree("{\"routes\":[{\"properties\":{\"totalTime\":1260,\"totalDistance\":2300,\"transfers\":1,\"fare\":{\"value\":1500}}}]}");

        assertThat(KakaoMapClient.parseWalking(walk).orElseThrow()).isEqualTo(new KakaoMapClient.Route(780, 950, "https://map.kakao.com/walk"));
        assertThat(KakaoMapClient.parseTransit(transit).orElseThrow()).isEqualTo(new KakaoMapClient.TransitRoute(1260, 2300, 1, 1500));
    }
}

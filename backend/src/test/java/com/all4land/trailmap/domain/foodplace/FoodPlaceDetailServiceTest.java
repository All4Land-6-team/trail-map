package com.all4land.trailmap.domain.foodplace;

import com.all4land.trailmap.domain.foodplace.dto.FoodPlaceDetailResponse;
import com.all4land.trailmap.domain.foodplace.repository.FoodPlaceRepository;
import com.all4land.trailmap.domain.foodplace.service.FoodPlaceDetailService;
import com.all4land.trailmap.domain.foodplace.service.KakaoMapClient;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class FoodPlaceDetailServiceTest {

    private final FoodPlaceRepository repository = mock(FoodPlaceRepository.class);
    private final KakaoMapClient client = mock(KakaoMapClient.class);
    private final FoodPlaceDetailService service = new FoodPlaceDetailService(repository, client);

    @Test
    void 카카오_장소와_코스_시작점_기준_도보_대중교통을_합친다() {
        var start = new FoodPlaceRepository.Coordinate(126.982, 37.658);
        var destination = new FoodPlaceRepository.Coordinate(126.9846, 37.6599);
        var place = new KakaoMapClient.Place("산아래식당", "음식점 > 한식", "02-123-4567",
                "서울 은평구 대서문길 10", "서울 은평구 진관동 1", "https://place.map.kakao.com/10");
        when(repository.findCourseStart(7)).thenReturn(Optional.of(start));
        when(client.configured()).thenReturn(true);
        when(client.findPlace("산아래식당", "restaurant", destination)).thenReturn(Optional.of(place));
        when(client.walk(start, destination)).thenReturn(Optional.of(new KakaoMapClient.Route(780, 950, "https://map.kakao.com/walk")));
        when(client.publicTransit(start, destination)).thenReturn(Optional.of(new KakaoMapClient.TransitRoute(1_260, 2_300, 1, 1_500)));

        FoodPlaceDetailResponse result = service.get(7, "산아래식당", "restaurant", 126.9846, 37.6599);

        assertThat(result.matched()).isTrue();
        assertThat(result.roadAddress()).isEqualTo("서울 은평구 대서문길 10");
        assertThat(result.category()).isEqualTo("음식점 > 한식");
        assertThat(result.phone()).isEqualTo("02-123-4567");
        assertThat(result.kakaoMapUrl()).isEqualTo("https://place.map.kakao.com/10");
        assertThat(result.walking()).isEqualTo(new FoodPlaceDetailResponse.RouteSummary(780, 950, "https://map.kakao.com/walk"));
        assertThat(result.publicTransit()).isEqualTo(new FoodPlaceDetailResponse.TransitSummary(1_260, 2_300, 1, 1_500));
    }

    @Test
    void 장소가_매칭되지_않으면_역지오코딩_주소와_음식점_검색링크를_사용한다() {
        var start = new FoodPlaceRepository.Coordinate(126.982, 37.658);
        var destination = new FoodPlaceRepository.Coordinate(126.9846, 37.6599);
        when(repository.findCourseStart(7)).thenReturn(Optional.of(start));
        when(client.configured()).thenReturn(true);
        when(client.findPlace("이름이 다른 식당", "restaurant", destination)).thenReturn(Optional.empty());
        when(client.reverseAddress(destination)).thenReturn(Optional.of(new KakaoMapClient.Address("서울 은평구 대서문길 9", "서울 은평구 진관동 2")));
        when(client.walk(start, destination)).thenThrow(new IllegalStateException("walking unavailable"));
        when(client.publicTransit(start, destination)).thenReturn(Optional.empty());

        FoodPlaceDetailResponse result = service.get(7, "이름이 다른 식당", "restaurant", 126.9846, 37.6599);

        assertThat(result.matched()).isFalse();
        assertThat(result.roadAddress()).isEqualTo("서울 은평구 대서문길 9");
        assertThat(result.address()).isEqualTo("서울 은평구 진관동 2");
        assertThat(result.kakaoMapUrl()).isEqualTo("https://map.kakao.com/link/search/%EC%9D%B4%EB%A6%84%EC%9D%B4%20%EB%8B%A4%EB%A5%B8%20%EC%8B%9D%EB%8B%B9");
        assertThat(result.walking()).isNull();
        assertThat(result.publicTransit()).isNull();
    }

    @Test
    void 키가_없으면_외부호출_없이_음식점_검색링크를_반환한다() {
        when(repository.findCourseStart(7)).thenReturn(Optional.of(new FoodPlaceRepository.Coordinate(126.982, 37.658)));
        when(client.configured()).thenReturn(false);

        FoodPlaceDetailResponse result = service.get(7, "산아래식당", "cafe", 126.9846, 37.6599);

        assertThat(result.available()).isFalse();
        assertThat(result.kakaoMapUrl()).isEqualTo("https://map.kakao.com/link/search/%EC%82%B0%EC%95%84%EB%9E%98%EC%8B%9D%EB%8B%B9");
        assertThat(result.walking()).isNull();
        verify(client, never()).findPlace(anyString(), anyString(), any());
    }
}

package com.all4land.trailmap.domain.foodplace;

import com.all4land.trailmap.domain.foodplace.controller.FoodPlaceController;
import com.all4land.trailmap.domain.foodplace.dto.FoodPlaceDetailResponse;
import com.all4land.trailmap.domain.foodplace.service.FoodPlaceDetailService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(FoodPlaceController.class)
class FoodPlaceControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean FoodPlaceDetailService service;

    @Test
    void 음식점_상세와_부분_경로_응답을_공통_형식으로_반환한다() throws Exception {
        var response = new FoodPlaceDetailResponse(true, true, "서울 은평구 대서문길 10", "서울 은평구 진관동 1",
                "음식점 > 한식", "02-123-4567", "https://place.map.kakao.com/10",
                new FoodPlaceDetailResponse.RouteSummary(780, 950, "https://map.kakao.com/walk"), null);
        when(service.get(7, "산아래식당", "restaurant", 126.9846, 37.6599)).thenReturn(response);

        mvc.perform(get("/v1/courses/7/food-place-detail")
                        .param("name", "산아래식당").param("kind", "restaurant")
                        .param("longitude", "126.9846").param("latitude", "37.6599"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.roadAddress").value("서울 은평구 대서문길 10"))
                .andExpect(jsonPath("$.data.walking.durationSeconds").value(780))
                .andExpect(jsonPath("$.data.publicTransit").doesNotExist());
    }

    @Test
    void 잘못된_업종과_좌표는_외부호출_전에_거부한다() throws Exception {
        mvc.perform(get("/v1/courses/7/food-place-detail")
                        .param("name", "산아래식당").param("kind", "other")
                        .param("longitude", "126.9846").param("latitude", "37.6599"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/v1/courses/7/food-place-detail")
                        .param("name", "산아래식당").param("kind", "restaurant")
                        .param("longitude", "181").param("latitude", "37.6599"))
                .andExpect(status().isBadRequest());
    }
}

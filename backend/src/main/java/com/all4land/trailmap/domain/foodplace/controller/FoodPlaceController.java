package com.all4land.trailmap.domain.foodplace.controller;

import com.all4land.trailmap.domain.foodplace.dto.FoodPlaceDetailResponse;
import com.all4land.trailmap.domain.foodplace.service.FoodPlaceDetailService;
import com.all4land.trailmap.global.response.SuccessResponse;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Validated
@RestController
@RequestMapping("/v1/courses")
@RequiredArgsConstructor
public class FoodPlaceController {
    private final FoodPlaceDetailService service;

    @GetMapping("/{courseId}/food-place-detail")
    public SuccessResponse<FoodPlaceDetailResponse> get(
            @PathVariable @Positive long courseId,
            @RequestParam @NotBlank @Size(max = 100) String name,
            @RequestParam @Pattern(regexp = "restaurant|cafe") String kind,
            @RequestParam @DecimalMin("-180") @DecimalMax("180") double longitude,
            @RequestParam @DecimalMin("-90") @DecimalMax("90") double latitude) {
        return SuccessResponse.ok(service.get(courseId, name, kind, longitude, latitude));
    }
}

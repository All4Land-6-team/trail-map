package com.all4land.trailmap.domain.foodplace.repository;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
@RequiredArgsConstructor
public class FoodPlaceRepository {
    private final JdbcTemplate jdbc;

    public Optional<Coordinate> findCourseStart(long courseId) {
        return jdbc.query("""
                SELECT ST_X(ST_StartPoint(course_geometry)) AS longitude,
                       ST_Y(ST_StartPoint(course_geometry)) AS latitude
                FROM course WHERE course_id = ?
                """, (result, row) -> new Coordinate(result.getDouble("longitude"), result.getDouble("latitude")), courseId)
                .stream().findFirst();
    }

    public record Coordinate(double longitude, double latitude) {}
}

package com.all4land.trailmap.domain.hike.dto.response;

import java.time.LocalDate;
import java.time.OffsetDateTime;

/**
 * 내 등산 기록 탭(REC-04) 목록의 완료한 등산 한 건. 이동 경로는 넣지 않는다(상세는 GET /hike-records/{id}).
 *
 * @param scheduleDate 등산 일정 날짜(Asia/Seoul). 기록 상세 화면 주소(`#hikes/record?date=`)에 쓴다
 */
public record HikeRecordSummaryResponse(
        long hikeRecordId,
        long scheduleId,
        LocalDate scheduleDate,
        long courseId,
        String courseName,
        String mountainName,
        OffsetDateTime startedAt,
        OffsetDateTime endedAt,
        Double traveledDistanceMeters,
        Integer actualDurationSeconds
) {
}

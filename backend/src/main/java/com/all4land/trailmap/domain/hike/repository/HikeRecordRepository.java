package com.all4land.trailmap.domain.hike.repository;

import com.all4land.trailmap.domain.hike.dto.response.HikeRecordSummaryResponse;
import java.time.LocalDate;

import com.all4land.trailmap.domain.hike.dto.response.HikeScheduleRecordResponse;
import com.all4land.trailmap.domain.hike.entity.HikeRecordStatus;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Repository
@RequiredArgsConstructor
public class HikeRecordRepository {

    private static final String RECORD_SELECT_SQL = """
            SELECT hike_record_id, schedule_id, course_id, hike_status, started_at, ended_at,
                   traveled_distance_meters, actual_duration_seconds,
                   ST_X(ST_EndPoint(traveled_path)) AS last_longitude,
                   ST_Y(ST_EndPoint(traveled_path)) AS last_latitude,
                   last_position_recorded_at,
                   ST_Length(recorded_course_geometry::geography) AS course_distance_meters
            FROM hike_record
            """;

    private static final RowMapper<HikeRecordRow> RECORD_ROW_MAPPER = (resultSet, rowNumber) -> new HikeRecordRow(
            resultSet.getLong("hike_record_id"),
            resultSet.getLong("schedule_id"),
            resultSet.getLong("course_id"),
            HikeRecordStatus.valueOf(resultSet.getString("hike_status")),
            resultSet.getObject("started_at", OffsetDateTime.class),
            resultSet.getObject("ended_at", OffsetDateTime.class),
            resultSet.getObject("traveled_distance_meters", Double.class),
            resultSet.getObject("actual_duration_seconds", Integer.class),
            resultSet.getObject("last_longitude", Double.class),
            resultSet.getObject("last_latitude", Double.class),
            resultSet.getObject("last_position_recorded_at", OffsetDateTime.class),
            resultSet.getObject("course_distance_meters", Double.class)
    );

    private final NamedParameterJdbcTemplate jdbcTemplate;

    /** 일정의 코스 번호·버전·경로를 그대로 복사해 진행 중 기록을 만든다. 이후 코스가 바뀌어도 기록은 덮어쓰지 않는다. */
    public Long start(Long userId, Long scheduleId, OffsetDateTime startedAt) {
        return jdbcTemplate.queryForObject("""
                INSERT INTO hike_record
                    (schedule_id, user_id, course_id, course_version, recorded_course_geometry, started_at, hike_status)
                SELECT schedule.schedule_id,
                       schedule.user_id,
                       schedule.course_id,
                       course.course_version,
                       course.course_geometry,
                       :startedAt,
                       'IN_PROGRESS'
                FROM hike_schedule schedule
                JOIN course ON course.course_id = schedule.course_id
                WHERE schedule.schedule_id = :scheduleId
                  AND schedule.user_id = :userId
                  AND schedule.deleted_at IS NULL
                RETURNING hike_record_id
                """, new MapSqlParameterSource()
                .addValue("userId", userId)
                .addValue("scheduleId", scheduleId)
                .addValue("startedAt", startedAt), Long.class);
    }

    public boolean existsBySchedule(Long scheduleId) {
        Boolean exists = jdbcTemplate.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM hike_record WHERE schedule_id = :scheduleId)",
                new MapSqlParameterSource("scheduleId", scheduleId),
                Boolean.class
        );
        return Boolean.TRUE.equals(exists);
    }

    /** 진행 중(등산 중·하산 중) 기록이 있는 일정이 하나라도 있는지 */
    public boolean existsActiveBySchedules(Collection<Long> scheduleIds) {
        return existsBySchedules(scheduleIds, List.of("IN_PROGRESS", "DESCENDING"));
    }

    /** 종료한 기록이 있는 일정인지 (일정을 바꾸거나 지우면 기록이 다른 코스·날짜에 붙거나 캘린더에서 사라진다) */
    public boolean existsCompletedBySchedules(Collection<Long> scheduleIds) {
        return existsBySchedules(scheduleIds, List.of("COMPLETED"));
    }

    private boolean existsBySchedules(Collection<Long> scheduleIds, Collection<String> statuses) {
        if (scheduleIds.isEmpty()) {
            return false;
        }
        Boolean exists = jdbcTemplate.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM hike_record
                    WHERE schedule_id IN (:scheduleIds) AND deleted_at IS NULL
                      AND hike_status IN (:statuses)
                )
                """, new MapSqlParameterSource("scheduleIds", scheduleIds).addValue("statuses", statuses), Boolean.class);
        return Boolean.TRUE.equals(exists);
    }

    /** 일정별 등산 기록 요약. 일정마다 기록은 최대 1개다(uq_hike_record_schedule). */
    public Map<Long, HikeScheduleRecordResponse> findSummariesBySchedules(Collection<Long> scheduleIds) {
        if (scheduleIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, HikeScheduleRecordResponse> summaries = new HashMap<>();
        jdbcTemplate.query("""
                SELECT schedule_id, hike_record_id, hike_status, started_at, ended_at,
                       traveled_distance_meters, actual_duration_seconds
                FROM hike_record
                WHERE schedule_id IN (:scheduleIds) AND deleted_at IS NULL
                """, new MapSqlParameterSource("scheduleIds", scheduleIds), resultSet -> {
            summaries.put(resultSet.getLong("schedule_id"), new HikeScheduleRecordResponse(
                    resultSet.getLong("hike_record_id"),
                    HikeRecordStatus.valueOf(resultSet.getString("hike_status")),
                    resultSet.getObject("started_at", OffsetDateTime.class),
                    resultSet.getObject("ended_at", OffsetDateTime.class),
                    resultSet.getObject("traveled_distance_meters", Double.class),
                    resultSet.getObject("actual_duration_seconds", Integer.class)
            ));
        });
        return summaries;
    }

    public Optional<HikeRecordRow> findOwned(Long userId, Long hikeRecordId) {
        return jdbcTemplate.query(RECORD_SELECT_SQL + """
                        WHERE hike_record_id = :hikeRecordId AND user_id = :userId AND deleted_at IS NULL
                        """, new MapSqlParameterSource()
                        .addValue("userId", userId)
                        .addValue("hikeRecordId", hikeRecordId), RECORD_ROW_MAPPER)
                .stream().findFirst();
    }

    /** 사용자의 진행 중(등산 중·하산 중) 기록. uq_hike_record_active_user로 최대 1개다. */
    /**
     * 내 등산 기록 탭(REC-04): 종료한 기록을 최근에 시작한 것부터. 이동 경로는 읽지 않는다.
     * 일정이 지워진 기록은 캘린더·기록 상세(일정 날짜로 찾음)에서 열 수 없으므로 뺀다.
     */
    public List<HikeRecordSummaryResponse> findCompletedSummaries(Long userId) {
        return jdbcTemplate.query("""
                SELECT r.hike_record_id, r.schedule_id,
                       (s.scheduled_starts_at AT TIME ZONE 'Asia/Seoul')::date AS schedule_date,
                       r.course_id, c.course_name, m.mountain_name,
                       r.started_at, r.ended_at, r.traveled_distance_meters, r.actual_duration_seconds
                FROM hike_record r
                JOIN hike_schedule s ON s.schedule_id = r.schedule_id
                JOIN course c ON c.course_id = r.course_id
                JOIN mountain m ON m.mountain_id = c.mountain_id
                WHERE r.user_id = :userId AND r.hike_status = 'COMPLETED' AND r.deleted_at IS NULL
                  AND s.deleted_at IS NULL
                ORDER BY r.started_at DESC, r.hike_record_id DESC
                """, new MapSqlParameterSource("userId", userId), (rs, rowNumber) -> new HikeRecordSummaryResponse(
                rs.getLong("hike_record_id"),
                rs.getLong("schedule_id"),
                rs.getObject("schedule_date", LocalDate.class),
                rs.getLong("course_id"),
                rs.getString("course_name"),
                rs.getString("mountain_name"),
                rs.getObject("started_at", OffsetDateTime.class),
                rs.getObject("ended_at", OffsetDateTime.class),
                rs.getObject("traveled_distance_meters", Double.class),
                rs.getObject("actual_duration_seconds", Integer.class)));
    }

    public Optional<HikeRecordRow> findActive(Long userId) {
        return jdbcTemplate.query(RECORD_SELECT_SQL + """
                        WHERE user_id = :userId AND deleted_at IS NULL AND hike_status IN ('IN_PROGRESS', 'DESCENDING')
                        """, new MapSqlParameterSource("userId", userId), RECORD_ROW_MAPPER)
                .stream().findFirst();
    }

    /** 이동 경로 좌표 [경도, 위도] 목록. 위치를 받지 않았으면 빈 목록이다. */
    public List<List<Double>> findTraveledPath(Long hikeRecordId) {
        return findPathPoints("traveled_path", hikeRecordId);
    }

    /** column은 이 클래스의 고정 컬럼 이름만 받는다. */
    private List<List<Double>> findPathPoints(String column, Long hikeRecordId) {
        return jdbcTemplate.query("""
                        SELECT ST_X(point.geom) AS longitude, ST_Y(point.geom) AS latitude
                        FROM hike_record, ST_DumpPoints(%s) AS point
                        WHERE hike_record_id = :hikeRecordId
                        ORDER BY point.path
                        """.formatted(column), new MapSqlParameterSource("hikeRecordId", hikeRecordId),
                (resultSet, rowNumber) -> List.of(resultSet.getDouble("longitude"), resultSet.getDouble("latitude")));
    }

    /** 기록 시작 시 저장한 코스 경로 좌표 [경도, 위도] 목록. 남은 거리 계산과 지도 표시에 쓴다. */
    public List<List<Double>> findCoursePath(Long hikeRecordId) {
        return findPathPoints("recorded_course_geometry", hikeRecordId);
    }

    /**
     * 이동 경로 뒤에 선분을 이어 붙이고 이동 거리를 경로 길이(구면 거리)로 갱신한다.
     * 경로가 비어 있으면 그 선분이 경로가 된다. 이어 붙인 지점의 중복 점은 지운다.
     * 마지막으로 붙인 위치의 측정 시각을 함께 저장해 같은 위치를 다시 받으면 거른다.
     */
    public void appendPath(Long hikeRecordId, String lineStringWkt, OffsetDateTime lastRecordedAt, OffsetDateTime updatedAt) {
        jdbcTemplate.update("""
                UPDATE hike_record record
                SET traveled_path = next.path,
                    traveled_distance_meters = ST_Length(next.path::geography),
                    last_position_recorded_at = :lastRecordedAt,
                    updated_at = :updatedAt
                FROM (
                    SELECT ST_RemoveRepeatedPoints(
                               CASE WHEN traveled_path IS NULL THEN ST_GeomFromText(:line, 4326)
                                    ELSE ST_MakeLine(traveled_path, ST_GeomFromText(:line, 4326)) END
                           ) AS path
                    FROM hike_record
                    WHERE hike_record_id = :hikeRecordId
                ) next
                WHERE record.hike_record_id = :hikeRecordId
                """, new MapSqlParameterSource()
                .addValue("hikeRecordId", hikeRecordId)
                .addValue("line", lineStringWkt)
                .addValue("lastRecordedAt", lastRecordedAt)
                .addValue("updatedAt", updatedAt));
    }

    public void descend(Long hikeRecordId, OffsetDateTime updatedAt) {
        jdbcTemplate.update("""
                UPDATE hike_record
                SET hike_status = 'DESCENDING', updated_at = :updatedAt
                WHERE hike_record_id = :hikeRecordId AND hike_status = 'IN_PROGRESS'
                """, new MapSqlParameterSource()
                .addValue("hikeRecordId", hikeRecordId)
                .addValue("updatedAt", updatedAt));
    }

    /** 진행 중인 기록을 종료한다. 소요 시간은 종료-시작 경과 초, 이동 거리는 최종 경로 길이로 남긴다. */
    public void finish(Long hikeRecordId, OffsetDateTime endedAt) {
        jdbcTemplate.update("""
                UPDATE hike_record
                SET hike_status = 'COMPLETED',
                    ended_at = :endedAt,
                    actual_duration_seconds = EXTRACT(EPOCH FROM (:endedAt - started_at))::integer,
                    traveled_distance_meters = ST_Length(traveled_path::geography),
                    updated_at = :endedAt
                WHERE hike_record_id = :hikeRecordId AND hike_status IN ('IN_PROGRESS', 'DESCENDING')
                """, new MapSqlParameterSource()
                .addValue("hikeRecordId", hikeRecordId)
                .addValue("endedAt", endedAt));
    }

    /**
     * 시작한 날(Asia/Seoul)이 지난 진행 중 기록을 모두 종료하고 종료한 건수를 돌려준다.
     * 종료 시각은 마지막으로 받은 위치의 측정 시각(그날 24시를 넘지 않게), 위치가 없으면 시작 시각이다.
     */
    public int finishStartedBefore(OffsetDateTime dayStart, OffsetDateTime updatedAt) {
        return jdbcTemplate.update("""
                UPDATE hike_record record
                SET hike_status = 'COMPLETED',
                    ended_at = past.ended_at,
                    actual_duration_seconds = EXTRACT(EPOCH FROM (past.ended_at - record.started_at))::integer,
                    traveled_distance_meters = ST_Length(record.traveled_path::geography),
                    updated_at = :updatedAt
                FROM (
                    SELECT hike_record_id,
                           GREATEST(started_at, LEAST(
                               COALESCE(last_position_recorded_at, started_at),
                               ((started_at AT TIME ZONE 'Asia/Seoul')::date + 1)::timestamp AT TIME ZONE 'Asia/Seoul'
                           )) AS ended_at
                    FROM hike_record
                    WHERE deleted_at IS NULL
                      AND hike_status IN ('IN_PROGRESS', 'DESCENDING')
                      AND started_at < :dayStart
                ) past
                WHERE record.hike_record_id = past.hike_record_id
                """, new MapSqlParameterSource()
                .addValue("dayStart", dayStart)
                .addValue("updatedAt", updatedAt));
    }

}

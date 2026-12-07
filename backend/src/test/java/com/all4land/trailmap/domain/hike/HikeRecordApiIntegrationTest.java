package com.all4land.trailmap.domain.hike;

import com.all4land.trailmap.domain.hike.service.HikeRecordAutoFinisher;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.hamcrest.Matchers.allOf;
import static org.hamcrest.Matchers.closeTo;
import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.lessThanOrEqualTo;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 실제 PostgreSQL + PostGIS에 Flyway migration을 적용하고 등산 기록 API를 시작부터 종료까지 호출한다. */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers(disabledWithoutDocker = true)
class HikeRecordApiIntegrationTest {

    private static final DockerImageName POSTGIS_IMAGE = DockerImageName
            .parse("pgrouting/pgrouting:16-3.5-3.8")
            .asCompatibleSubstituteFor("postgres");

    @Container
    @ServiceConnection
    private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>(POSTGIS_IMAGE)
            .withDatabaseName("trail_map")
            .withUsername("postgres")
            .withPassword("postgres");

    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final String TODAY = LocalDate.now(ZoneId.of("Asia/Seoul")).toString();
    private static final String TOMORROW = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(1).toString();

    @Autowired
    MockMvc mockMvc;

    @Autowired
    JdbcTemplate jdbcTemplate;

    @Autowired
    HikeRecordAutoFinisher autoFinisher;

    long userId;
    long otherUserId;
    long courseId;
    long mountainId;
    long sourceId;

    @BeforeEach
    void setUp() {
        userId = insertUser();
        otherUserId = insertUser();
        sourceId = jdbcTemplate.queryForObject(
                "INSERT INTO data_source (source_name, source_format) VALUES ('test', 'GEOJSON') RETURNING source_id",
                Long.class
        );
        mountainId = jdbcTemplate.queryForObject("""
                INSERT INTO mountain (mountain_name, mountain_display_location, source_id, source_hash, imported_at)
                VALUES ('북한산', ST_SetSRID(ST_MakePoint(126.98, 37.66), 4326), ?, ?, now())
                RETURNING mountain_id
                """, Long.class, sourceId, hash());
        courseId = jdbcTemplate.queryForObject("""
                INSERT INTO course (mountain_id, course_name, course_geometry, official_distance_meters,
                                    official_duration_seconds, source_id, source_hash, imported_at)
                VALUES (?, '백운대 코스', ST_GeomFromText('LINESTRING(126.97 37.65, 126.98 37.66)', 4326), 4200, 10800, ?, ?, now())
                RETURNING course_id
                """, Long.class, mountainId, sourceId, hash());
    }

    @Test
    void 등산을_시작하고_위치를_기록한_뒤_하산하고_종료한다() throws Exception {
        long scheduleId = createSchedule(userId, TODAY);

        long recordId = start(userId, scheduleId)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.status").value("IN_PROGRESS"))
                .andExpect(jsonPath("$.data.courseName").value("백운대 코스"))
                .andExpect(jsonPath("$.data.mountainName").value("북한산"))
                .andExpect(jsonPath("$.data.endedAt").value(nullValue()))
                .andExpect(jsonPath("$.data.traveledDistanceMeters").value(nullValue()))
                .andExpect(jsonPath("$.data.traveledPath.length()").value(0))
                // 남은 거리 계산용 코스 경로는 시작 시 저장한 코스 그대로다. 길이는 구면 거리(약 1.42km).
                .andExpect(jsonPath("$.data.coursePath.length()").value(2))
                .andExpect(jsonPath("$.data.coursePath[0][0]").value(126.97))
                .andExpect(jsonPath("$.data.coursePath[1][1]").value(37.66))
                .andExpect(jsonPath("$.data.courseDistanceMeters").value(closeTo(1418.0, 5.0)))
                .andReturn().getResponse().getContentAsString().transform(body -> id(body, "$.data.hikeRecordId"));

        // 첫 위치 하나만 받아도 저장한다. 이동 거리는 0이다.
        sendPositions(userId, recordId, position(126.9700, 37.6500, "06:00:00", 5))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.acceptedCount").value(1))
                .andExpect(jsonPath("$.data.traveledDistanceMeters").value(0.0));

        // 북쪽으로 약 111m씩 두 번 이동. 순서가 섞여 와도 측정 시각 순으로 잇는다.
        sendPositions(userId, recordId,
                position(126.9700, 37.6520, "06:10:00", 8),
                position(126.9700, 37.6510, "06:05:00", 8))
                .andExpect(jsonPath("$.data.acceptedCount").value(2))
                .andExpect(jsonPath("$.data.traveledDistanceMeters").value(closeTo(222.0, 2.0)));

        mockMvc.perform(asUser(userId, post("/v1/hike-records/" + recordId + "/descend")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("DESCENDING"));

        sendPositions(userId, recordId, position(126.9700, 37.6510, "06:30:00", 8))
                .andExpect(jsonPath("$.data.acceptedCount").value(1))
                .andExpect(jsonPath("$.data.traveledDistanceMeters").value(closeTo(333.0, 3.0)));

        mockMvc.perform(asUser(userId, post("/v1/hike-records/" + recordId + "/finish")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("COMPLETED"))
                .andExpect(jsonPath("$.data.endedAt").isNotEmpty())
                .andExpect(jsonPath("$.data.actualDurationSeconds").isNumber())
                .andExpect(jsonPath("$.data.traveledDistanceMeters").value(closeTo(333.0, 3.0)))
                .andExpect(jsonPath("$.data.traveledPath.length()").value(4))
                .andExpect(jsonPath("$.data.traveledPath[0][0]").value(126.97))
                .andExpect(jsonPath("$.data.traveledPath[0][1]").value(37.65))
                .andExpect(jsonPath("$.data.traveledPath[3][1]").value(37.651));

        assertThat(jdbcTemplate.queryForObject(
                "SELECT GeometryType(traveled_path) || ':' || ST_SRID(traveled_path) FROM hike_record WHERE hike_record_id = ?",
                String.class, recordId
        )).isEqualTo("LINESTRING:4326");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT ST_Equals(recorded_course_geometry, (SELECT course_geometry FROM course WHERE course_id = ?)) FROM hike_record WHERE hike_record_id = ?",
                Boolean.class, courseId, recordId
        )).isTrue();

        // 종료 재요청은 그대로 돌려주고, 종료 후 위치·하산 요청은 막는다.
        mockMvc.perform(asUser(userId, post("/v1/hike-records/" + recordId + "/finish")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("COMPLETED"));
        sendPositions(userId, recordId, position(126.9800, 37.6600, "07:00:00", 5))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("HIKE_409_5"));
        mockMvc.perform(asUser(userId, post("/v1/hike-records/" + recordId + "/descend")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("HIKE_409_5"));
        mockMvc.perform(asUser(userId, get("/v1/hike-records/active")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").value(nullValue()));
    }

    @Test
    void 정확도가_낮거나_직전_위치와_가까운_위치는_경로에서_뺀다() throws Exception {
        long recordId = startedRecord(userId);

        sendPositions(userId, recordId,
                position(126.9700, 37.6500, "06:00:00", 5),
                position(126.9700, 37.65002, "06:00:10", 5),
                position(126.9800, 37.6600, "06:00:20", 120),
                position(126.9700, 37.6510, "06:01:00", null))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.acceptedCount").value(2))
                .andExpect(jsonPath("$.data.traveledDistanceMeters").value(closeTo(111.0, 1.0)));

        Double length = jdbcTemplate.queryForObject(
                "SELECT ST_Length(traveled_path::geography) FROM hike_record WHERE hike_record_id = ?",
                Double.class, recordId
        );
        assertThat(length).isCloseTo(111.2, within(1.0));
    }

    @Test
    void 응답을_못_받아_같은_위치를_다시_보내도_경로에_두_번_붙지_않는다() throws Exception {
        long recordId = startedRecord(userId);
        String first = position(126.9700, 37.6500, "06:00:00", 5);
        String second = position(126.9700, 37.6510, "06:01:00", 5);

        sendPositions(userId, recordId, first, second)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.acceptedCount").value(2));
        // 오프라인에서 쌓아 둔 위치를 보낸 뒤 응답을 받기 전에 끊기면 기기는 같은 위치를 다시 보낸다.
        sendPositions(userId, recordId, first, second, position(126.9700, 37.6520, "06:02:00", 5))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.acceptedCount").value(1))
                .andExpect(jsonPath("$.data.traveledDistanceMeters").value(closeTo(222.0, 2.0)));

        Integer points = jdbcTemplate.queryForObject(
                "SELECT ST_NPoints(traveled_path) FROM hike_record WHERE hike_record_id = ?", Integer.class, recordId);
        assertThat(points).isEqualTo(3);
    }

    @Test
    void 오프라인에서_누른_종료는_기기가_보낸_종료_시각으로_소요_시간을_계산한다() throws Exception {
        long recordId = startedRecord(userId);
        jdbcTemplate.update("UPDATE hike_record SET started_at = now() - interval '2 hours' WHERE hike_record_id = ?", recordId);
        String endedAt = java.time.OffsetDateTime.now().minusHours(1).toString();

        mockMvc.perform(asUser(userId, post("/v1/hike-records/" + recordId + "/finish"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"endedAt\": \"%s\"}".formatted(endedAt)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("COMPLETED"))
                .andExpect(jsonPath("$.data.actualDurationSeconds", allOf(greaterThanOrEqualTo(3595), lessThanOrEqualTo(3605))));
    }

    @Test
    void 기기가_보낸_종료_시각이_미래면_지금으로_종료한다() throws Exception {
        long recordId = startedRecord(userId);
        jdbcTemplate.update("UPDATE hike_record SET started_at = now() - interval '30 minutes' WHERE hike_record_id = ?", recordId);
        String future = java.time.OffsetDateTime.now().plusHours(3).toString();

        mockMvc.perform(asUser(userId, post("/v1/hike-records/" + recordId + "/finish"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"endedAt\": \"%s\"}".formatted(future)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.actualDurationSeconds", allOf(greaterThanOrEqualTo(1795), lessThanOrEqualTo(1810))));
    }

    @Test
    void 종료하지_않은_기록은_시작한_날_24시가_지나면_마지막_위치_시각으로_종료한다() throws Exception {
        OffsetDateTime todayStart = LocalDate.now(SEOUL).atStartOfDay(SEOUL).toOffsetDateTime();
        OffsetDateTime tomorrowStart = todayStart.plusDays(1);
        // 마지막 위치가 11시 → 11시 종료 / 위치 없음(하산 중) → 시작 시각 종료 / 마지막 위치가 다음 날 1시 → 24시 종료
        long withPositions = pastRecord(userId, todayStart.plusHours(9), todayStart.plusHours(11), "IN_PROGRESS");
        long noPositions = pastRecord(otherUserId, todayStart.plusHours(9), null, "DESCENDING");
        long afterMidnight = pastRecord(insertUser(), todayStart.plusHours(9), tomorrowStart.plusHours(1), "IN_PROGRESS");

        // 아직 그날이면 그대로 둔다.
        autoFinisher.finishPastRecords(tomorrowStart.minusMinutes(1));
        assertThat(recordStatus(withPositions)).isEqualTo("IN_PROGRESS");
        assertThat(recordStatus(noPositions)).isEqualTo("DESCENDING");

        assertThat(autoFinisher.finishPastRecords(tomorrowStart)).isGreaterThanOrEqualTo(3);
        assertFinished(withPositions, todayStart.plusHours(11), 2 * 3600);
        assertFinished(noPositions, todayStart.plusHours(9), 0);
        assertFinished(afterMidnight, tomorrowStart, 15 * 3600);

        mockMvc.perform(asUser(userId, get("/v1/hike-records/active")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").value(nullValue()));
        // 이미 종료한 기록은 다시 바꾸지 않는다.
        autoFinisher.finishPastRecords(tomorrowStart.plusDays(1));
        assertFinished(withPositions, todayStart.plusHours(11), 2 * 3600);
    }

    @Test
    void 진행_중_기록을_조회하고_오늘이_아니거나_이미_시작한_일정은_시작할_수_없다() throws Exception {
        long recordId = startedRecord(userId);

        mockMvc.perform(asUser(userId, get("/v1/hike-records/active")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hikeRecordId").value(recordId))
                .andExpect(jsonPath("$.data.status").value("IN_PROGRESS"));

        long scheduleId = jdbcTemplate.queryForObject(
                "SELECT schedule_id FROM hike_record WHERE hike_record_id = ?", Long.class, recordId
        );
        start(userId, scheduleId)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("HIKE_409_3"));

        long tomorrowId = createSchedule(userId, TOMORROW);
        start(userId, tomorrowId)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("HIKE_409_2"));
    }

    @Test
    void 진행_중인_등산이_있으면_다른_일정을_시작할_수_없다() throws Exception {
        startedRecord(userId);
        // 하루 1개 일정 규칙이 있으므로 진행 중 기록의 일정을 지우고 같은 날 새 일정을 만든다.
        jdbcTemplate.update("UPDATE hike_schedule SET deleted_at = now() WHERE user_id = ?", userId);
        long secondScheduleId = createSchedule(userId, TODAY);

        start(userId, secondScheduleId)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("HIKE_409_4"));
    }

    @Test
    void 다른_사용자의_기록과_일정은_없는_것으로_처리한다() throws Exception {
        long recordId = startedRecord(userId);
        long scheduleId = jdbcTemplate.queryForObject(
                "SELECT schedule_id FROM hike_record WHERE hike_record_id = ?", Long.class, recordId
        );

        mockMvc.perform(asUser(otherUserId, get("/v1/hike-records/" + recordId)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("HIKE_404_4"));
        sendPositions(otherUserId, recordId, position(126.97, 37.65, "06:00:00", 5))
                .andExpect(status().isNotFound());
        mockMvc.perform(asUser(otherUserId, post("/v1/hike-records/" + recordId + "/finish")))
                .andExpect(status().isNotFound());
        start(otherUserId, scheduleId)
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("HIKE_404_3"));
    }

    @Test
    void 잘못된_좌표나_빈_위치_목록은_400을_반환한다() throws Exception {
        long recordId = startedRecord(userId);

        sendPositions(userId, recordId, position(200.0, 37.65, "06:00:00", 5))
                .andExpect(status().isBadRequest());
        mockMvc.perform(asUser(userId, post("/v1/hike-records/" + recordId + "/positions"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"positions\": []}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void 기록으로_작성한_산_코스_스팟_후기를_순서대로_반환한다() throws Exception {
        long recordId = startedRecord(userId);
        mockMvc.perform(asUser(userId, post("/v1/hike-records/" + recordId + "/finish")))
                .andExpect(status().isOk());

        mockMvc.perform(asUser(userId, get("/v1/hike-records/" + recordId + "/reviews")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mountainReviewed").value(false))
                .andExpect(jsonPath("$.data.courseReviewed").value(false))
                .andExpect(jsonPath("$.data.reviews.length()").value(0));

        long spotId = jdbcTemplate.queryForObject("""
                INSERT INTO user_spot (user_id, mountain_id, spot_type, spot_location, spot_name)
                VALUES (?, ?, 'PHOTO_SPOT', ST_SetSRID(ST_MakePoint(126.975, 37.655), 4326), '전망 바위')
                RETURNING spot_id
                """, Long.class, userId, mountainId);
        long spotReviewId = jdbcTemplate.queryForObject("""
                INSERT INTO spot_review (user_id, spot_id, review_content, hike_record_id)
                VALUES (?, ?, '사진 찍기 좋아요', ?) RETURNING review_id
                """, Long.class, userId, spotId, recordId);
        jdbcTemplate.update("""
                INSERT INTO course_review (user_id, course_id, review_content, rating, hike_record_id)
                VALUES (?, ?, '계단이 많아요', 4.5, ?)
                """, userId, courseId, recordId);
        jdbcTemplate.update("""
                INSERT INTO mountain_review (user_id, mountain_id, review_content, hike_record_id)
                VALUES (?, ?, '정상 풍경이 좋아요', ?)
                """, userId, mountainId, recordId);
        long photoId = jdbcTemplate.queryForObject("""
                INSERT INTO photo (user_id, spot_review_id, object_key, original_file_name, media_type, file_size_bytes)
                VALUES (?, ?, 'test/spot.jpg', 'spot.jpg', 'image/jpeg', 1024) RETURNING photo_id
                """, Long.class, userId, spotReviewId);
        // 삭제한 후기는 나오지 않는다.
        jdbcTemplate.update("""
                INSERT INTO spot_review (user_id, spot_id, review_content, hike_record_id, deleted_at)
                VALUES (?, ?, '지운 후기', ?, now())
                """, userId, spotId, recordId);

        mockMvc.perform(asUser(userId, get("/v1/hike-records/" + recordId + "/reviews")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mountainReviewed").value(true))
                .andExpect(jsonPath("$.data.courseReviewed").value(true))
                .andExpect(jsonPath("$.data.reviews.length()").value(3))
                .andExpect(jsonPath("$.data.reviews[0].kind").value("MOUNTAIN"))
                .andExpect(jsonPath("$.data.reviews[0].targetName").value("북한산"))
                .andExpect(jsonPath("$.data.reviews[0].rating").isEmpty())
                .andExpect(jsonPath("$.data.reviews[1].kind").value("COURSE"))
                .andExpect(jsonPath("$.data.reviews[1].targetName").value("백운대 코스"))
                .andExpect(jsonPath("$.data.reviews[1].rating").value(4.5))
                .andExpect(jsonPath("$.data.reviews[2].kind").value("SPOT"))
                .andExpect(jsonPath("$.data.reviews[2].targetType").value("USER_SPOT"))
                .andExpect(jsonPath("$.data.reviews[2].targetId").value(spotId))
                .andExpect(jsonPath("$.data.reviews[2].targetName").value("전망 바위"))
                .andExpect(jsonPath("$.data.reviews[2].content").value("사진 찍기 좋아요"))
                .andExpect(jsonPath("$.data.reviews[2].photoIds[0]").value(photoId));

        mockMvc.perform(asUser(otherUserId, get("/v1/hike-records/" + recordId + "/reviews")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("HIKE_404_4"));
    }

    @Test
    void 종료한_기록_목록을_최근_것부터_반환하고_진행_중_다른_사용자_일정이_지워진_기록은_뺀다() throws Exception {
        long older = completedRecord(userId, "2026-10-04T08:00:00+09:00", 3200.0, 6000);
        long newer = completedRecord(userId, "2026-10-11T07:30:00+09:00", 4500.0, 7800);
        completedRecord(otherUserId, "2026-10-12T07:00:00+09:00", 1000.0, 1800);
        startedRecord(userId);                                            // 진행 중 기록은 목록에 없음
        long deletedSchedule = completedRecord(userId, "2026-10-08T07:00:00+09:00", 2000.0, 3600);
        jdbcTemplate.update("""
                UPDATE hike_schedule SET deleted_at = now()
                WHERE schedule_id = (SELECT schedule_id FROM hike_record WHERE hike_record_id = ?)
                """, deletedSchedule);                                 // 일정이 지워진 기록은 상세를 열 수 없어 뺀다

        mockMvc.perform(asUser(userId, get("/v1/hike-records")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].hikeRecordId").value(newer))
                .andExpect(jsonPath("$.data[0].scheduleDate").value("2026-10-11"))
                .andExpect(jsonPath("$.data[0].mountainName").value("북한산"))
                .andExpect(jsonPath("$.data[0].courseName").value("백운대 코스"))
                .andExpect(jsonPath("$.data[0].traveledDistanceMeters").value(4500.0))
                .andExpect(jsonPath("$.data[0].actualDurationSeconds").value(7800))
                .andExpect(jsonPath("$.data[1].hikeRecordId").value(older))
                .andExpect(jsonPath("$.data[0].traveledPath").doesNotExist());
    }

    /** 지난 날짜 일정과 종료한 기록을 바로 넣는다(일정 API는 지난 날짜 등록을 막으므로). */
    private long completedRecord(long requestUserId, String startedAt, double meters, int seconds) {
        long scheduleId = jdbcTemplate.queryForObject("""
                INSERT INTO hike_schedule (user_id, course_id, scheduled_starts_at)
                VALUES (?, ?, ?::timestamptz) RETURNING schedule_id
                """, Long.class, requestUserId, courseId, startedAt);
        return jdbcTemplate.queryForObject("""
                INSERT INTO hike_record
                    (schedule_id, user_id, course_id, course_version, recorded_course_geometry, started_at, ended_at,
                     hike_status, traveled_distance_meters, actual_duration_seconds)
                SELECT ?, ?, course.course_id, course.course_version, course.course_geometry, ?::timestamptz,
                       ?::timestamptz + make_interval(secs => ?), 'COMPLETED', ?, ?
                FROM course WHERE course.course_id = ?
                RETURNING hike_record_id
                """, Long.class, scheduleId, requestUserId, startedAt, startedAt, seconds, meters, seconds, courseId);
    }

    private long startedRecord(long requestUserId) throws Exception {
        return start(requestUserId, createSchedule(requestUserId, TODAY))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString().transform(body -> id(body, "$.data.hikeRecordId"));
    }

    /** 오늘 일정으로 시작한 뒤 시작 시각·마지막 위치 시각·상태를 정해 둔 기록 */
    private long pastRecord(long requestUserId, OffsetDateTime startedAt, OffsetDateTime lastPositionAt, String status) throws Exception {
        long recordId = startedRecord(requestUserId);
        jdbcTemplate.update("""
                UPDATE hike_record SET started_at = ?, last_position_recorded_at = ?, hike_status = ?,
                    traveled_path = CASE WHEN ? THEN ST_GeomFromText('LINESTRING(126.97 37.65, 126.97 37.651)', 4326) END
                WHERE hike_record_id = ?
                """, startedAt, lastPositionAt, status, lastPositionAt != null, recordId);
        return recordId;
    }

    private String recordStatus(long recordId) {
        return jdbcTemplate.queryForObject("SELECT hike_status FROM hike_record WHERE hike_record_id = ?", String.class, recordId);
    }

    private void assertFinished(long recordId, OffsetDateTime endedAt, int durationSeconds) {
        var row = jdbcTemplate.queryForMap("""
                SELECT hike_status, ended_at, actual_duration_seconds, traveled_distance_meters
                FROM hike_record WHERE hike_record_id = ?
                """, recordId);
        assertThat(row.get("hike_status")).isEqualTo("COMPLETED");
        assertThat(((java.sql.Timestamp) row.get("ended_at")).toInstant()).isEqualTo(endedAt.toInstant());
        assertThat(row.get("actual_duration_seconds")).isEqualTo(durationSeconds);
        if (durationSeconds > 0) {
            assertThat((Double) row.get("traveled_distance_meters")).isCloseTo(111.0, within(2.0));
        }
    }

    private ResultActions start(long requestUserId, long scheduleId) throws Exception {
        return mockMvc.perform(asUser(requestUserId, post("/v1/hike-records"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"scheduleId\": %d}".formatted(scheduleId)));
    }

    private ResultActions sendPositions(long requestUserId, long recordId, String... positions) throws Exception {
        return mockMvc.perform(asUser(requestUserId, post("/v1/hike-records/" + recordId + "/positions"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"positions\": [%s]}".formatted(String.join(",", positions))));
    }

    private static String position(double longitude, double latitude, String time, Integer accuracyMeters) {
        return """
                {"longitude": %s, "latitude": %s, "recordedAt": "%sT%s+09:00", "accuracyMeters": %s}
                """.formatted(longitude, latitude, TODAY, time, accuracyMeters);
    }

    private long createSchedule(long requestUserId, String date) throws Exception {
        return mockMvc.perform(asUser(requestUserId, post("/v1/hike-schedules"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"courseId": %d, "date": "%s", "startTime": "06:00", "replaceExisting": false}
                                """.formatted(courseId, date)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString().transform(body -> id(body, "$.data.scheduleId"));
    }

    private static MockHttpServletRequestBuilder asUser(long requestUserId, MockHttpServletRequestBuilder request) {
        return request.header("X-User-Id", requestUserId);
    }

    private static long id(String responseBody, String path) {
        return ((Number) JsonPath.read(responseBody, path)).longValue();
    }

    private long insertUser() {
        return jdbcTemplate.queryForObject("INSERT INTO app_user DEFAULT VALUES RETURNING user_id", Long.class);
    }

    private static String hash() {
        return (UUID.randomUUID().toString() + UUID.randomUUID()).replace("-", "");
    }
}

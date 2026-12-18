package com.all4land.trailmap.domain.user;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers(disabledWithoutDocker = true)
class UserWithdrawalApiIntegrationTest {

    private static final DockerImageName POSTGIS_IMAGE = DockerImageName
            .parse("pgrouting/pgrouting:16-3.5-3.8")
            .asCompatibleSubstituteFor("postgres");

    @Container
    @ServiceConnection
    private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>(POSTGIS_IMAGE)
            .withDatabaseName("trail_map")
            .withUsername("postgres")
            .withPassword("postgres");

    @Autowired
    MockMvc mockMvc;

    @Autowired
    JdbcTemplate jdbcTemplate;

    @Autowired
    ObjectMapper objectMapper;

    @Test
    void 탈퇴하면_내_데이터는_삭제_표시하고_다른_사람_데이터는_남기며_다시_로그인할_수_없다() throws Exception {
        JsonNode signup = signup("leaver@example.com");
        String token = "Bearer " + signup.at("/data/accessToken").asText();
        long userId = signup.at("/data/user/userId").asLong();
        long otherUserId = jdbcTemplate.queryForObject(
                "INSERT INTO app_user (nickname) VALUES ('다른사람') RETURNING user_id", Long.class);

        long sourceId = jdbcTemplate.queryForObject(
                "INSERT INTO data_source (source_name, source_format) VALUES ('test', 'GEOJSON') RETURNING source_id", Long.class);
        long mountainId = jdbcTemplate.queryForObject("""
                INSERT INTO mountain (mountain_name, mountain_display_location, source_id, source_hash, imported_at)
                VALUES ('북한산', ST_SetSRID(ST_MakePoint(126.98, 37.66), 4326), ?, ?, now())
                RETURNING mountain_id
                """, Long.class, sourceId, hash());
        long courseId = jdbcTemplate.queryForObject("""
                INSERT INTO course (mountain_id, course_name, course_geometry, source_id, source_hash, imported_at)
                VALUES (?, '백운대 코스', ST_GeomFromText('LINESTRING(126.97 37.65, 126.99 37.67)', 4326), ?, ?, now())
                RETURNING course_id
                """, Long.class, mountainId, sourceId, hash());

        long scheduleId = jdbcTemplate.queryForObject("""
                INSERT INTO hike_schedule (user_id, course_id, scheduled_starts_at)
                VALUES (?, ?, now() - interval '3 hours') RETURNING schedule_id
                """, Long.class, userId, courseId);
        long recordId = jdbcTemplate.queryForObject("""
                INSERT INTO hike_record (schedule_id, user_id, course_id, course_version, recorded_course_geometry,
                                         started_at, ended_at, hike_status)
                VALUES (?, ?, ?, 1, ST_GeomFromText('LINESTRING(126.97 37.65, 126.99 37.67)', 4326),
                        now() - interval '2 hours', now() - interval '1 hour', 'COMPLETED')
                RETURNING hike_record_id
                """, Long.class, scheduleId, userId, courseId);
        long mySpotId = insertSpot(userId, mountainId, "내 쉼터");
        long otherSpotId = insertSpot(otherUserId, mountainId, "남의 쉼터");
        jdbcTemplate.update("INSERT INTO spot_review (user_id, spot_id, review_content) VALUES (?, ?, '좋아요')", userId, mySpotId);
        jdbcTemplate.update("INSERT INTO spot_review (user_id, spot_id, review_content) VALUES (?, ?, '저도요')", otherUserId, mySpotId);
        jdbcTemplate.update("INSERT INTO spot_vote (user_id, spot_id, vote_type) VALUES (?, ?, 'YES')", otherUserId, mySpotId);
        jdbcTemplate.update("INSERT INTO spot_vote (user_id, spot_id, vote_type) VALUES (?, ?, 'NO')", userId, otherSpotId);
        jdbcTemplate.update("INSERT INTO saved_course (user_id, course_id) VALUES (?, ?)", userId, courseId);

        mockMvc.perform(delete("/v1/users/me").header("Authorization", token))
                .andExpect(status().isOk());

        // 내 데이터: 삭제 표시
        assertThat(isDeleted("hike_schedule", "schedule_id", scheduleId)).isTrue();
        assertThat(isDeleted("hike_record", "hike_record_id", recordId)).isTrue();
        assertThat(isDeleted("user_spot", "spot_id", mySpotId)).isTrue();
        assertThat(count("SELECT count(*) FROM spot_review WHERE user_id = ? AND deleted_at IS NULL", userId)).isZero();
        assertThat(count("SELECT count(*) FROM saved_course WHERE user_id = ? AND deleted_at IS NULL", userId)).isZero();
        // 내가 누른 투표와 로그인 세션은 지운다.
        assertThat(count("SELECT count(*) FROM spot_vote WHERE user_id = ?", userId)).isZero();
        assertThat(count("SELECT count(*) FROM user_session WHERE user_id = ?", userId)).isZero();
        // 다른 사람이 쓴 후기 · 투표와 다른 사람의 스팟은 그대로 남는다.
        assertThat(count("SELECT count(*) FROM spot_review WHERE user_id = ? AND deleted_at IS NULL", otherUserId)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM spot_vote WHERE user_id = ?", otherUserId)).isEqualTo(1);
        assertThat(isDeleted("user_spot", "spot_id", otherSpotId)).isFalse();
        // 계정은 비워져 다시 로그인할 수 없다.
        assertThat(jdbcTemplate.queryForObject(
                "SELECT email IS NULL AND password_hash IS NULL AND nickname IS NULL FROM app_user WHERE user_id = ?",
                Boolean.class, userId)).isTrue();
        mockMvc.perform(get("/v1/users/me").header("Authorization", token))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"leaver@example.com","password":"safe-pass-123"}
                                """))
                .andExpect(status().isUnauthorized());
        // 같은 이메일로 다시 가입할 수 있다.
        assertThat(signup("leaver@example.com").at("/data/user/userId").asLong()).isNotEqualTo(userId);
    }

    @Test
    void 로그인하지_않으면_탈퇴할_수_없다() throws Exception {
        mockMvc.perform(delete("/v1/users/me"))
                .andExpect(status().isUnauthorized());
    }

    private JsonNode signup(String email) throws Exception {
        String body = mockMvc.perform(post("/v1/auth/signup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"nickname":"떠나는사람","email":"%s","password":"safe-pass-123"}
                                """.formatted(email)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    private long insertSpot(long ownerId, long mountainId, String name) {
        return jdbcTemplate.queryForObject("""
                INSERT INTO user_spot (user_id, mountain_id, spot_type, spot_location, spot_name, spot_status)
                VALUES (?, ?, 'REST_AREA', ST_SetSRID(ST_MakePoint(126.982, 37.662), 4326), ?, 'PENDING')
                RETURNING spot_id
                """, Long.class, ownerId, mountainId, name);
    }

    private boolean isDeleted(String table, String idColumn, long id) {
        return Boolean.TRUE.equals(jdbcTemplate.queryForObject(
                "SELECT deleted_at IS NOT NULL FROM " + table + " WHERE " + idColumn + " = ?", Boolean.class, id));
    }

    private long count(String sql, long userId) {
        Long value = jdbcTemplate.queryForObject(sql, Long.class, userId);
        return value == null ? 0 : value;
    }

    private static String hash() {
        return (UUID.randomUUID().toString() + UUID.randomUUID()).replace("-", "");
    }
}

package com.all4land.trailmap.global.batch;

import com.all4land.trailmap.domain.hike.service.HikeRecordAutoFinisher;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@Testcontainers(disabledWithoutDocker = true)
class BatchRunLogIntegrationTest {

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
    BatchRunRecorder recorder;

    @Autowired
    HikeRecordAutoFinisher autoFinisher;

    @Autowired
    JdbcTemplate jdbcTemplate;

    @Test
    void 서버가_켜질_때_돈_정리_배치는_처리한_기록이_없어도_이력을_남긴다() {
        // 다른 테스트의 예약 실행과 섞이지 않게 서버 시작 실행만 본다.
        Map<String, Object> row = jdbcTemplate.queryForMap("""
                SELECT trigger_type, run_status, processed_count, error_message
                FROM batch_run_log WHERE batch_name = ? AND trigger_type = 'STARTUP' ORDER BY batch_run_log_id LIMIT 1
                """, HikeRecordAutoFinisher.BATCH_NAME);

        assertThat(row.get("run_status")).isEqualTo("SUCCESS");
        assertThat(row.get("processed_count")).isEqualTo(0);
        assertThat(row.get("error_message")).isNull();
    }

    @Test
    void 정해진_시각에_돈_실행은_예약_실행으로_남긴다() {
        autoFinisher.finishPastRecordsOnSchedule();

        Map<String, Object> row = lastRun(HikeRecordAutoFinisher.BATCH_NAME);
        assertThat(row.get("trigger_type")).isEqualTo("SCHEDULED");
        assertThat(row.get("run_status")).isEqualTo("SUCCESS");
    }

    @Test
    void 성공하면_처리_건수를_남기고_돌려준다() {
        int processed = recorder.run("test-success", BatchTrigger.SCHEDULED, () -> 7);

        Map<String, Object> row = lastRun("test-success");
        assertThat(processed).isEqualTo(7);
        assertThat(row.get("run_status")).isEqualTo("SUCCESS");
        assertThat(row.get("processed_count")).isEqualTo(7);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT ended_at >= started_at FROM batch_run_log WHERE batch_name = 'test-success'", Boolean.class)).isTrue();
    }

    @Test
    void 실패하면_원인을_남기고_예외를_그대로_던진다() {
        String longMessage = "DB 연결 끊김 ".repeat(200);

        assertThatThrownBy(() -> recorder.run("test-failure", BatchTrigger.SCHEDULED, () -> {
            throw new IllegalStateException(longMessage);
        })).isInstanceOf(IllegalStateException.class);

        Map<String, Object> row = lastRun("test-failure");
        assertThat(row.get("run_status")).isEqualTo("FAILED");
        assertThat(row.get("processed_count")).isNull();
        assertThat((String) row.get("error_message")).startsWith("IllegalStateException: DB 연결 끊김").hasSize(1000);
    }

    private Map<String, Object> lastRun(String batchName) {
        return jdbcTemplate.queryForMap("""
                SELECT trigger_type, run_status, processed_count, error_message
                FROM batch_run_log WHERE batch_name = ? ORDER BY batch_run_log_id DESC LIMIT 1
                """, batchName);
    }
}

package com.all4land.trailmap.global.batch;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Types;
import java.time.OffsetDateTime;

@Repository
@RequiredArgsConstructor
public class BatchRunLogRepository {

    private static final int ERROR_MESSAGE_MAX_LENGTH = 1000;

    private final NamedParameterJdbcTemplate jdbcTemplate;

    /** 실행 한 번의 결과를 저장한다. processedCount는 실패하면 null, errorMessage는 성공하면 null. */
    public void insert(String batchName, BatchTrigger trigger, boolean success,
                       OffsetDateTime startedAt, OffsetDateTime endedAt, Integer processedCount, String errorMessage) {
        String message = errorMessage != null && errorMessage.length() > ERROR_MESSAGE_MAX_LENGTH
                ? errorMessage.substring(0, ERROR_MESSAGE_MAX_LENGTH) : errorMessage;
        jdbcTemplate.update("""
                INSERT INTO batch_run_log (batch_name, trigger_type, run_status, started_at, ended_at, processed_count, error_message)
                VALUES (:batchName, :triggerType, :runStatus, :startedAt, :endedAt, :processedCount, :errorMessage)
                """, new MapSqlParameterSource()
                .addValue("batchName", batchName)
                .addValue("triggerType", trigger.name())
                .addValue("runStatus", success ? "SUCCESS" : "FAILED")
                .addValue("startedAt", startedAt)
                .addValue("endedAt", endedAt)
                .addValue("processedCount", processedCount, Types.INTEGER)
                .addValue("errorMessage", message, Types.VARCHAR));
    }
}

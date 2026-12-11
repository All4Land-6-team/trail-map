package com.all4land.trailmap.global.batch;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.util.function.IntSupplier;

/**
 * 배치를 실행하고 결과를 batch_run_log에 한 행으로 남긴다.
 * 처리 건수가 0건이어도, 실패해도 남긴다. 실패하면 이력을 남긴 뒤 예외를 그대로 던진다.
 * 이력 저장이 실패해도 배치 결과는 바꾸지 않는다 (경고 로그만 남긴다).
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class BatchRunRecorder {

    private final BatchRunLogRepository repository;

    /** job은 처리 건수를 돌려준다. */
    public int run(String batchName, BatchTrigger trigger, IntSupplier job) {
        OffsetDateTime startedAt = OffsetDateTime.now();
        int processed;
        try {
            processed = job.getAsInt();
        } catch (RuntimeException exception) {
            String message = exception.getClass().getSimpleName()
                    + (exception.getMessage() == null ? "" : ": " + exception.getMessage());
            save(batchName, trigger, false, startedAt, null, message);
            throw exception;
        }
        save(batchName, trigger, true, startedAt, processed, null);
        return processed;
    }

    private void save(String batchName, BatchTrigger trigger, boolean success,
                      OffsetDateTime startedAt, Integer processedCount, String errorMessage) {
        try {
            repository.insert(batchName, trigger, success, startedAt, OffsetDateTime.now(), processedCount, errorMessage);
        } catch (RuntimeException exception) {
            log.warn("배치 실행 이력을 저장하지 못했습니다. batch={}, trigger={}, success={}", batchName, trigger, success, exception);
        }
    }
}

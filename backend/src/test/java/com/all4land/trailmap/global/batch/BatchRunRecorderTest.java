package com.all4land.trailmap.global.batch;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;

class BatchRunRecorderTest {

    private final BatchRunLogRepository repository = mock(BatchRunLogRepository.class);
    private final BatchRunRecorder recorder = new BatchRunRecorder(repository);

    @Test
    void 이력_저장이_실패해도_배치_결과는_그대로_돌려준다() {
        failToSave();

        assertThat(recorder.run("batch", BatchTrigger.SCHEDULED, () -> 3)).isEqualTo(3);
    }

    @Test
    void 이력_저장이_실패해도_배치의_원래_예외를_던진다() {
        failToSave();

        assertThatThrownBy(() -> recorder.run("batch", BatchTrigger.STARTUP, () -> {
            throw new IllegalStateException("배치 실패");
        })).isInstanceOf(IllegalStateException.class).hasMessage("배치 실패");
    }

    private void failToSave() {
        doThrow(new DataAccessResourceFailureException("batch_run_log 없음"))
                .when(repository).insert(any(), any(), anyBoolean(), any(), any(), any(), any());
    }
}

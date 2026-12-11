-- 정해진 시각에 도는 작업(배치)이 언제 돌았고 몇 건을 처리했는지, 실패했는지를 남긴다.
-- 처리 건수가 0건인 실행과 실패한 실행도 남겨, 실행 자체를 놓쳤는지 확인할 수 있게 한다.
CREATE TABLE batch_run_log (
    batch_run_log_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    batch_name VARCHAR(100) NOT NULL,
    trigger_type VARCHAR(20) NOT NULL,
    run_status VARCHAR(20) NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL,
    processed_count INTEGER,
    error_message VARCHAR(1000),
    CONSTRAINT chk_batch_run_log_trigger_type CHECK (trigger_type IN ('SCHEDULED', 'STARTUP')),
    CONSTRAINT chk_batch_run_log_run_status CHECK (run_status IN ('SUCCESS', 'FAILED')),
    CONSTRAINT chk_batch_run_log_period CHECK (ended_at >= started_at)
);

CREATE INDEX idx_batch_run_log_name_started ON batch_run_log (batch_name, started_at DESC);

COMMENT ON TABLE batch_run_log IS '배치 실행 이력. 실행 한 번에 한 행';
COMMENT ON COLUMN batch_run_log.batch_name IS '배치 이름 (예: hike-record-auto-finish)';
COMMENT ON COLUMN batch_run_log.trigger_type IS '실행 계기. SCHEDULED: 정해진 시각, STARTUP: 서버 시작';
COMMENT ON COLUMN batch_run_log.run_status IS '결과. SUCCESS: 성공, FAILED: 실패';
COMMENT ON COLUMN batch_run_log.processed_count IS '처리 건수. 실패하면 NULL';
COMMENT ON COLUMN batch_run_log.error_message IS '실패 원인 (예외 종류와 메시지, 최대 1000자)';

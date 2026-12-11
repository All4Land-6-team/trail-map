package com.all4land.trailmap.domain.hike.service;

import com.all4land.trailmap.domain.hike.repository.HikeRecordRepository;
import com.all4land.trailmap.global.batch.BatchRunRecorder;
import com.all4land.trailmap.global.batch.BatchTrigger;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;

import static com.all4land.trailmap.domain.hike.service.HikeScheduleService.SCHEDULE_ZONE;

/**
 * 「등산 종료」를 누르지 않은 기록은 시작한 날 24시(Asia/Seoul)가 지나면 종료한다.
 * 매일 0시에 정리하고, 서버가 꺼져 있어 놓친 경우를 위해 서버가 켜질 때도 한 번 정리한다.
 * 실행할 때마다 계기·결과·처리 건수를 batch_run_log에 남긴다.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class HikeRecordAutoFinisher {

    /** batch_run_log에 남기는 배치 이름 */
    public static final String BATCH_NAME = "hike-record-auto-finish";

    private final HikeRecordRepository recordRepository;
    private final BatchRunRecorder batchRunRecorder;

    @Scheduled(cron = "0 0 0 * * *", zone = "Asia/Seoul")
    public void finishPastRecordsOnSchedule() {
        run(BatchTrigger.SCHEDULED);
    }

    @EventListener(ApplicationReadyEvent.class)
    public void finishPastRecordsOnStartup() {
        run(BatchTrigger.STARTUP);
    }

    /** 실행 계기와 결과(0건·실패 포함)를 실행 이력으로 남긴다. */
    private void run(BatchTrigger trigger) {
        batchRunRecorder.run(BATCH_NAME, trigger, () -> finishPastRecords(OffsetDateTime.now(SCHEDULE_ZONE)));
    }

    /** now가 속한 날(Asia/Seoul)보다 앞서 시작한 진행 중 기록을 종료하고 건수를 돌려준다. UPDATE 한 번이라 따로 트랜잭션을 묶지 않는다. */
    public int finishPastRecords(OffsetDateTime now) {
        OffsetDateTime todayStart = now.atZoneSameInstant(SCHEDULE_ZONE).toLocalDate()
                .atStartOfDay(SCHEDULE_ZONE).toOffsetDateTime();
        int finished = recordRepository.finishStartedBefore(todayStart, now);
        if (finished > 0) {
            log.info("날짜가 지난 진행 중 등산 기록 {}건을 종료했습니다.", finished);
        }
        return finished;
    }
}

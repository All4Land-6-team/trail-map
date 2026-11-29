package com.all4land.trailmap.global.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** 매일 정해진 시각에 도는 작업(@Scheduled)을 켠다. 예: 날짜가 지난 진행 중 등산 기록 종료 */
@Configuration
@EnableScheduling
public class SchedulingConfig {
}

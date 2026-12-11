package com.all4land.trailmap.global.batch;

/** 배치가 실행된 계기 */
public enum BatchTrigger {
    /** 정해진 시각에 실행 */
    SCHEDULED,
    /** 서버가 켜질 때 실행 (꺼져 있어 놓친 실행을 보충) */
    STARTUP
}

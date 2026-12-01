import { Icon } from "../../../components/common/Icon";
import type { TodayHikeSchedule } from "../../../types/home";

/** 홈 상단 오늘 등산 알림 (FLOW-01 ⑦). 누르면 일정 상세 또는 진행 중 화면으로 간다. */
export function TodayHikeNotice({ schedule, onOpen }: { schedule: TodayHikeSchedule; onOpen: () => void }) {
  return <button type="button" className="home-today-notice" onClick={onOpen}>
    <span className="home-today-notice__icon" aria-hidden="true">오늘</span>
    <span className="home-today-notice__copy">
      <span className="home-today-notice__title">
        {schedule.phase === "active"
          ? `지금 ${schedule.mountainName}을 오르고 있어요.`
          : `오늘의 정상회담, ${schedule.mountainName}에서 열려요.`}
      </span>
      <span className="home-today-notice__detail">
        <strong>{schedule.startTime} 출발</strong> · {schedule.courseName}
      </span>
    </span>
    <Icon name="ChevronRight" size={18} />
  </button>;
}

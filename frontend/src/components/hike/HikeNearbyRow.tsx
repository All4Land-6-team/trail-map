import { Icon, type IconName } from "../common/Icon";
import type { NearbyFacility } from "../../utils/nearbyFacility";
import "./HikeNearbyRow.css";

const KIND_ICON: Record<NearbyFacility["kind"], IconName> = {
  restroom: "Restroom", water: "Water", shelter: "Shelter", photo: "Photo", restaurant: "Restaurant", cafe: "Cafe",
};

export type HikeNearbyRowProps = {
  facility: Pick<NearbyFacility, "kind" | "title" | "label" | "detail">;
  /** 누르면 그 시설을 지도에서 보여 준다 */
  onOpen: () => void;
};

/**
 * HIKE-05·07 진행 시트 첫 줄: 100m 안의 가장 가까운 시설. 지도를 가리지 않고, 가까운 시설이 바뀌면 이 줄만 바뀐다.
 * 화면 읽기 프로그램에는 새로 나타날 때 "화장실이 가까워요"로 알린다.
 */
export function HikeNearbyRow({ facility, onOpen }: HikeNearbyRowProps) {
  return <div className="hike-nearby-row" data-kind={facility.kind} role="status" aria-label={`${facility.title}. ${facility.detail}`}>
    <span className="hike-nearby-row__icon" aria-hidden="true"><Icon name={KIND_ICON[facility.kind]} size={15} color="currentColor" /></span>
    <span className="hike-nearby-row__copy">
      <strong>{facility.label}</strong>
      <span>{facility.detail}</span>
    </span>
    <button type="button" className="hike-nearby-row__open" onClick={onOpen} aria-label={`${facility.label} 지도에서 보기`}>
      지도에서 보기<Icon name="ChevronRight" size={14} color="currentColor" />
    </button>
  </div>;
}

import type { HTMLAttributes } from "react";
import { Icon } from "../common/Icon";
import "../common/controls.css";
import "./feedback.css";

export type NearbyAlertProps = HTMLAttributes<HTMLDivElement> & {
  title: string;
  detail: string;
  showClose?: boolean;
  onClose?: () => void;
  /** 있으면 알림 내용을 눌러 해당 시설을 지도에서 볼 수 있다. */
  onOpen?: () => void;
  openLabel?: string;
};

export function NearbyAlert({
  title, detail, showClose = true, onClose, onOpen, openLabel, className, ...rest
}: NearbyAlertProps) {
  const copy = <>
    <span className="af-nearby-alert__title">{title}</span>
    <span className="af-nearby-alert__detail">{detail}</span>
  </>;
  return <div {...rest} role="status" className={["af-nearby-alert", onOpen && "af-nearby-alert--openable", className].filter(Boolean).join(" ")}>
    {onOpen
      ? <button type="button" className="af-nearby-alert__copy af-nearby-alert__open" onClick={onOpen}
        aria-label={openLabel ?? `${title} ${detail} 지도에서 보기`}>{copy}</button>
      : <span className="af-nearby-alert__copy">{copy}</span>}
    {showClose && <button type="button" aria-label="알림 닫기" onClick={onClose}
      className="af-nearby-alert__close"><Icon name="Close" size={16} color="currentColor" /></button>}
  </div>;
}

import { useEffect, useState, type FormEvent } from "react";
import {
  DEFAULT_NICKNAME,
  NICKNAME_MAX_LENGTH,
  fetchUserProfile,
  updateUserNickname,
} from "../../../api/profile";
import { Button } from "../../../components/common/Button";
import { Icon } from "../../../components/common/Icon";
import { logout, withdraw } from "../../../api/auth";
import { ConfirmOverlay } from "../../../components/hike";
import { useAuthSession } from "../../../store/authStore";

/** HIKE-01 닉네임: 산 · 코스 · 스팟 후기 작성자 이름. 기본값은 익명{userId}이고 중복은 검사하지 않는다. */
export function NicknameCard() {
  const session = useAuthSession();
  const [nickname, setNickname] = useState(DEFAULT_NICKNAME);
  const [draft, setDraft] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmingWithdraw, setConfirmingWithdraw] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchUserProfile()
      .then(profile => { if (!cancelled) setNickname(profile.nickname); })
      .catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : "닉네임을 불러오지 못했어요."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (draft === null || saving) return;
    setSaving(true);
    setError("");
    try {
      const profile = await updateUserNickname(draft);
      setNickname(profile.nickname);
      setDraft(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "닉네임을 저장하지 못했어요.");
    } finally {
      setSaving(false);
    }
  };

  const confirmWithdraw = async () => {
    setError("");
    try {
      await withdraw();
    } catch (reason) {
      setConfirmingWithdraw(false);
      setError(reason instanceof Error ? reason.message : "회원 탈퇴를 처리하지 못했어요.");
    }
  };

  const startEditing = () => { setMenuOpen(false); setDraft(nickname === DEFAULT_NICKNAME ? "" : nickname); };
  // 아바타: 닉네임 첫 글자 (불러오는 중이면 비워 둔다)
  const initial = loading ? "" : Array.from(nickname.trim())[0] ?? "";

  if (draft === null) return <section className="hike-nickname-card" aria-label="닉네임">
    <span className="hike-nickname-card__avatar" aria-hidden="true">{initial}</span>
    <div className="hike-nickname-card__copy">
      <div className="hike-nickname-card__name-row">
        <strong className="hike-nickname-card__name">{loading ? "불러오는 중..." : nickname}</strong>
        <button type="button" className="hike-nickname-card__edit" aria-label="이름 바꾸기" disabled={loading} onClick={startEditing}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 20h4L19 9l-4-4L4 16v4z" />
          </svg>
        </button>
      </div>
      {session?.user.email && <span className="hike-nickname-card__email">{session.user.email}</span>}
      {error && <span className="hike-nickname-card__error" role="alert">{error}</span>}
    </div>
    {/* 로그아웃 · 회원 탈퇴는 실수로 누르지 않게 ⋯ 메뉴 안에 둔다. 이름은 연필 버튼으로 바꾼다. */}
    <div className="hike-nickname-card__menu" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape") setMenuOpen(false); }}>
      <button type="button" className="hike-nickname-card__more" aria-label="계정 메뉴" aria-haspopup="menu" aria-expanded={menuOpen}
        onClick={() => setMenuOpen(open => !open)}>
        <Icon name="More" size={18} color="currentColor" />
      </button>
      {menuOpen && <div className="hike-nickname-card__popover" role="menu">
        <button type="button" role="menuitem" onClick={() => void logout()}>로그아웃</button>
        <button type="button" role="menuitem" className="hike-nickname-card__withdraw"
          onClick={() => { setMenuOpen(false); setConfirmingWithdraw(true); }}>회원 탈퇴</button>
      </div>}
    </div>
    {confirmingWithdraw && <ConfirmOverlay title="회원 탈퇴할까요?"
      body="내 일정, 등산 기록, 스팟, 후기, 담은 코스가 모두 사라지고 되돌릴 수 없어요. 같은 이메일로 다시 가입할 수 있어요."
      cancelLabel="취소" confirmLabel="탈퇴하기" onConfirm={confirmWithdraw} onCancel={() => setConfirmingWithdraw(false)} />}
  </section>;

  return <form className="hike-nickname-card hike-nickname-card--editing" aria-label="닉네임 수정" onSubmit={submit}
    onKeyDown={(event) => { if (event.key === "Escape") setDraft(null); }}>
    <label className="hike-nickname-card__label" htmlFor="hike-nickname-input">닉네임</label>
    <div className="hike-nickname-card__edit-row">
      <input id="hike-nickname-input" className="hike-nickname-card__input" placeholder={DEFAULT_NICKNAME} autoFocus
        maxLength={NICKNAME_MAX_LENGTH} value={draft} onChange={(event) => setDraft(event.target.value)} />
      <Button variant="secondary" size="compact" label="취소" disabled={saving} onClick={() => setDraft(null)} />
      <Button type="submit" size="compact" label={saving ? "저장 중" : "저장"} disabled={saving} />
    </div>
    <span className="hike-nickname-card__count" aria-live="polite">{Array.from(draft).length} / {NICKNAME_MAX_LENGTH}</span>
    {error && <p className="hike-nickname-card__error" role="alert">{error}</p>}
  </form>;
}

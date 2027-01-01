"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Checkbox } from "@/components/ui/Checkbox";
import { registerOverlay } from "@/components/ui/overlayNavigation";
import {
  toggleHideSelection,
  type NoticeCloseReason,
  type NoticeHideSelection,
} from "@/lib/noticeFormat";
import n from "./Notice.module.scss";

export type NoticeModalNotice = {
  title: string;
  body: string;
  thumbnailUrl: string | null;
  allowHideDay: boolean;
  allowHideWeek: boolean;
  ctaLabel: string | null;
  ctaUrl: string | null;
};

type Props = {
  notice: NoticeModalNotice;
  selection: NoticeHideSelection;
  onToggleHide: (next: NoticeHideSelection) => void;
  /** reason: 닫기 버튼·ESC·바깥 클릭. 닫기 동작은 호출한 쪽이 정한다. */
  onClose: (reason: NoticeCloseReason) => void;
  busy?: boolean;
  /** 어드민 미리보기일 때 안내 띠를 보여준다. */
  preview?: boolean;
};

/**
 * 홈 팝업 공지 모달(표현만 담당). 홈과 어드민 미리보기가 같은 컴포넌트를 쓴다.
 * 제목·본문은 React 텍스트로만 렌더링하고(HTML 해석 없음) 줄바꿈은 그대로 살린다.
 */
export function NoticeModalView({
  notice,
  selection,
  onToggleHide,
  onClose,
  busy = false,
  preview = false,
}: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // ESC(및 모바일 뒤로 가기)는 앱의 오버레이 규칙을 따른다.
  useLayoutEffect(
    () => registerOverlay(() => onCloseRef.current("escape")),
    [],
  );

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, []);

  const oneTime = !notice.allowHideDay && !notice.allowHideWeek;
  const external = notice.ctaUrl?.startsWith("https://") ?? false;

  return (
    <div
      className={n.backdrop}
      data-testid="notice-backdrop"
      onMouseDown={(event) =>
        event.target === event.currentTarget && onClose("backdrop")
      }
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="popup-notice-title"
        aria-describedby="popup-notice-body"
        className={n.modal}
      >
        {preview && (
          <p className={n.previewBanner}>미리보기 · 홈 화면에 이렇게 보여요</p>
        )}
        {notice.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={notice.thumbnailUrl} alt="" className={n.thumbnail} />
        )}
        <div className={n.body}>
          <p className={n.eyebrow}>NOTICE</p>
          <h2 id="popup-notice-title" className={n.title}>
            {notice.title}
          </h2>
          <p id="popup-notice-body" className={n.text}>
            {notice.body}
          </p>

          {notice.ctaUrl && notice.ctaLabel && (
            <div className={n.ctaRow}>
              {preview ? (
                // 미리보기에서는 버튼 모양만 보여 주고 화면을 떠나지 않는다.
                <span className={n.cta}>{notice.ctaLabel}</span>
              ) : external ? (
                <a
                  href={notice.ctaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={n.cta}
                >
                  {notice.ctaLabel}
                </a>
              ) : (
                <Link href={notice.ctaUrl} className={n.cta}>
                  {notice.ctaLabel}
                </Link>
              )}
            </div>
          )}

          {(notice.allowHideDay || notice.allowHideWeek) && (
            <div className={n.hideOptions}>
              {notice.allowHideDay && (
                <Checkbox
                  checked={selection === "day"}
                  onChange={() =>
                    onToggleHide(toggleHideSelection(selection, "day"))
                  }
                >
                  하루 동안 보지 않기
                </Checkbox>
              )}
              {notice.allowHideWeek && (
                <Checkbox
                  checked={selection === "week"}
                  onChange={() =>
                    onToggleHide(toggleHideSelection(selection, "week"))
                  }
                >
                  일주일 동안 보지 않기
                </Checkbox>
              )}
            </div>
          )}

          {oneTime && (
            <p className={n.oneTime}>
              한 번 닫으면 이 공지는 다시 보이지 않아요.
            </p>
          )}

          <button
            ref={closeRef}
            type="button"
            disabled={busy}
            onClick={() => onClose("button")}
            className={n.closeButton}
          >
            {busy ? "처리 중…" : "닫기"}
          </button>
        </div>
      </section>
    </div>
  );
}

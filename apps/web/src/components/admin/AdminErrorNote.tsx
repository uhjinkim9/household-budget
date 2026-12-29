"use client";

import { AdminRequestError, adminLoginUrl } from "@/lib/adminApi";
import s from "./Admin.module.scss";

/** 관리자 API 호출 실패를 세션 만료·권한·일시 오류로 나눠 안내한다. */
export function AdminErrorNote({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const status = error instanceof AdminRequestError ? error.status : undefined;
  if (status === 401) {
    return (
      <p role="status" className={s.errorNote}>
        세션이 만료됐어요.{" "}
        <a className={s.textLink} href={adminLoginUrl()}>
          다시 로그인
        </a>
      </p>
    );
  }
  return (
    <div role="status" className={s.errorNoteRow}>
      <span>
        {status === 403
          ? "Mercury 관리자 권한이 필요해요."
          : "데이터를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."}
      </span>
      {onRetry && status !== 403 && (
        <button type="button" onClick={onRetry} className={s.smallButton}>
          다시 시도
        </button>
      )}
    </div>
  );
}

export function AdminLoadingNote({
  label = "불러오는 중이에요",
}: {
  label?: string;
}) {
  return (
    <p role="status" className={s.loadingNote}>
      {label}…
    </p>
  );
}

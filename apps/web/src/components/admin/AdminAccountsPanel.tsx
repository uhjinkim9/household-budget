"use client";

import { useCallback, useEffect, useState } from "react";
import { adminApi, type AdminAccounts } from "@/lib/adminApi";
import { formatAdminDate } from "@/lib/adminFormat";
import { AdminErrorNote, AdminLoadingNote } from "./AdminErrorNote";
import s from "./Admin.module.scss";

export function AdminAccountsPanel({
  date,
  onClearDate,
}: {
  date: string | null;
  onClearDate: () => void;
}) {
  const [after, setAfter] = useState<string | null>(null);
  const [data, setData] = useState<AdminAccounts | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(
    (signal: AbortSignal) => {
      setError(null);
      return adminApi
        .accounts({ after, date }, signal)
        .then((next) => {
          if (!signal.aborted) setData(next);
        })
        .catch((caught: unknown) => {
          if (!signal.aborted) setError(caught);
        });
    },
    [after, date],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, attempt]);

  return (
    <section className={s.panel} aria-labelledby="admin-accounts-title">
      <div className={s.panelHead}>
        <div>
          <h2 id="admin-accounts-title" className={s.panelTitle}>
            {date ? "일별 활성 사용자 계정" : "가입한 통합 계정"}
          </h2>
          <p className={s.panelDescription}>
            {date ? (
              <>{date} (KST)에 활성으로 집계된 Mercury 통합 계정이에요.</>
            ) : (
              "가입일은 Mercury 통합 계정이 씀씀이표에 처음 연결된 날짜예요 (KST)."
            )}
          </p>
        </div>
        {date && (
          <button
            type="button"
            onClick={onClearDate}
            className={s.smallButton}
          >
            전체 계정 보기
          </button>
        )}
      </div>

      <div className={s.panelBody}>
        {error ? (
          <AdminErrorNote error={error} onRetry={() => setAttempt((v) => v + 1)} />
        ) : !data ? (
          <AdminLoadingNote />
        ) : data.accounts.length === 0 ? (
          <p className={s.emptyText}>이 페이지에 표시할 계정이 없어요.</p>
        ) : (
          <ul className={s.accountList}>
            {data.accounts.map((account) => (
              <li key={account.id} className={s.accountItem}>
                <div className={s.accountMain}>
                  <span className={s.email}>
                    {account.email ?? "이메일 미확인"}
                  </span>
                  {account.displayName && (
                    <span className={s.name}>{account.displayName}</span>
                  )}
                </div>
                <div className={s.accountMeta}>
                  <code className={s.code}>{account.id}</code>
                  {!date && (
                    <span>가입일 {formatAdminDate(account.createdAt)}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {(after || data?.nextCursor) && (
        <div className={s.pagination}>
          {after ? (
            <button
              type="button"
              onClick={() => setAfter(null)}
              className={s.smallButton}
            >
              ← 첫 페이지
            </button>
          ) : (
            <span />
          )}
          {data?.nextCursor && (
            <button
              type="button"
              onClick={() => setAfter(data.nextCursor)}
              className={s.smallButton}
            >
              다음 페이지 →
            </button>
          )}
        </div>
      )}
    </section>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { adminApi, type AdminAccessLogs } from "@/lib/adminApi";
import { accessEventLabel, formatAdminDateTime } from "@/lib/adminFormat";
import { AdminErrorNote, AdminLoadingNote } from "./AdminErrorNote";
import s from "./Admin.module.scss";

export function AdminAccessPanel() {
  const [after, setAfter] = useState<string | null>(null);
  const [data, setData] = useState<AdminAccessLogs | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(
    (signal: AbortSignal) => {
      setError(null);
      return adminApi
        .accessLogs(after, signal)
        .then((next) => {
          if (!signal.aborted) setData(next);
        })
        .catch((caught: unknown) => {
          if (!signal.aborted) setError(caught);
        });
    },
    [after],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, attempt]);

  return (
    <section className={s.panel} aria-labelledby="admin-access-title">
      <h2 id="admin-access-title" className={s.panelTitle}>
        사용자 접속 기록
      </h2>
      <p className={s.panelDescription}>
        로그인과 앱 진입 기록을 최신순으로 보여줘요 · 한국 시간(KST)
      </p>

      <div className={s.panelBody}>
        {error ? (
          <AdminErrorNote error={error} onRetry={() => setAttempt((v) => v + 1)} />
        ) : !data ? (
          <AdminLoadingNote />
        ) : data.logs.length === 0 ? (
          <p className={s.emptyText}>표시할 접속 기록이 없어요.</p>
        ) : (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <caption className={`${s.hint} ${s.tableCaption}`}>
                최근 접속 기록
              </caption>
              <thead>
                <tr>
                  <th scope="col">시각</th>
                  <th scope="col">이벤트</th>
                  <th scope="col">통합 계정</th>
                </tr>
              </thead>
              <tbody>
                {data.logs.map((log) => {
                  const label = accessEventLabel(log.eventType);
                  return (
                    <tr key={log.id}>
                      <td className={s.nowrap}>
                        {formatAdminDateTime(log.createdAt)}
                      </td>
                      <td>
                        <span
                          className={`${s.eventBadge} ${
                            label === "로그인" ? s.eventLogin : s.eventAccess
                          }`}
                        >
                          {label}
                        </span>
                      </td>
                      <td>
                        {log.email ? (
                          <>
                            <span className={s.email}>{log.email}</span>
                            {log.displayName && (
                              <span className={s.name}> · {log.displayName}</span>
                            )}
                          </>
                        ) : (
                          <span className={s.mutedText}>이메일 미확인</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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

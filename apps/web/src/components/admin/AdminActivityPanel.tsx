"use client";

import { useCallback, useEffect, useState } from "react";
import { adminApi, type AdminActivity } from "@/lib/adminApi";
import { AdminErrorNote, AdminLoadingNote } from "./AdminErrorNote";
import s from "./Admin.module.scss";

export function AdminActivityPanel({
  onSelectDate,
}: {
  onSelectDate: (date: string) => void;
}) {
  const [data, setData] = useState<AdminActivity | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback((signal: AbortSignal) => {
    setError(null);
    return adminApi
      .activity(30, signal)
      .then((next) => {
        if (!signal.aborted) setData(next);
      })
      .catch((caught: unknown) => {
        if (!signal.aborted) setError(caught);
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, attempt]);

  return (
    <section className={s.panel} aria-labelledby="admin-activity-title">
      <h2 id="admin-activity-title" className={s.panelTitle}>
        사용자 활성도
      </h2>
      <p className={s.panelDescription}>
        최근 30일 · 한국 시간(KST). 거래·결제수단·일일 메모·가계 공간·카테고리 등
        집계 대상 데이터를 변경한 통합 계정을 활성으로 집계해요. 로그인이나
        조회만 한 경우는 제외돼요. 날짜를 누르면 그날 활성 사용자 계정을 볼 수
        있어요.
      </p>

      <div className={s.panelBody}>
        {error ? (
          <AdminErrorNote error={error} onRetry={() => setAttempt((v) => v + 1)} />
        ) : !data ? (
          <AdminLoadingNote />
        ) : (
          <>
            <dl className={s.statGrid}>
              <div className={s.statCard}>
                <dt className={s.statLabel}>전체 통합 계정</dt>
                <dd className={s.statValue}>
                  {data.totals.registeredUsers.toLocaleString("ko-KR")}
                  <span className={s.statUnit}>명</span>
                </dd>
              </div>
              <div className={s.statCard}>
                <dt className={s.statLabel}>기간 내 활성 사용자</dt>
                <dd className={s.statValue}>
                  {data.totals.activeUsers.toLocaleString("ko-KR")}
                  <span className={s.statUnit}>명</span>
                </dd>
              </div>
            </dl>

            <div className={s.tableWrap} style={{ marginTop: 18 }}>
              <table className={s.table}>
                <caption className={`${s.hint} ${s.tableCaption}`}>
                  일별 사용자 지표 · {data.range.startDate} ~ {data.range.endDate} (KST)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">날짜</th>
                    <th scope="col" className={s.numeric}>
                      신규 사용자
                    </th>
                    <th scope="col" className={s.numeric}>
                      활성 사용자
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.daily]
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .map((day) => (
                      <tr key={day.date}>
                        <th scope="row" className={s.rowHeader}>
                          {day.activeUsers > 0 ? (
                            <button
                              type="button"
                              onClick={() => onSelectDate(day.date)}
                              className={s.dateButton}
                              aria-label={`${day.date} 활성 사용자 계정 보기`}
                            >
                              {day.date}
                            </button>
                          ) : (
                            <span className={s.plainDate}>{day.date}</span>
                          )}
                        </th>
                        <td className={s.numeric}>{day.newUsers}</td>
                        <td className={`${s.numeric}`} style={{ fontWeight: 800 }}>
                          {day.activeUsers}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

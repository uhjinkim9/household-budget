"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AdminRequestError,
  adminApi,
  type AdminActivity,
  type AdminPresence,
} from "@/lib/adminApi";
import { formatAdminDateTime, serviceLabel } from "@/lib/adminFormat";
import { AdminErrorNote, AdminLoadingNote } from "./AdminErrorNote";
import s from "./Admin.module.scss";

const PRESENCE_POLL_MS = 60_000;

export function AdminOverviewPanel({
  onOpenTab,
}: {
  onOpenTab: (tab: "activity" | "accounts" | "access" | "inactive") => void;
}) {
  const [activity, setActivity] = useState<AdminActivity | null>(null);
  const [activityError, setActivityError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [presence, setPresence] = useState<AdminPresence | null>(null);
  const [presenceError, setPresenceError] = useState<unknown>(null);

  const loadActivity = useCallback((signal: AbortSignal) => {
    setActivityError(null);
    return adminApi
      .activity(30, signal)
      .then((data) => {
        if (!signal.aborted) setActivity(data);
      })
      .catch((error: unknown) => {
        if (!signal.aborted) setActivityError(error);
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadActivity(controller.signal);
    return () => controller.abort();
  }, [loadActivity, attempt]);

  // 최근 활동 집계는 1분마다 다시 읽는다.
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const next = await adminApi.presence(controller.signal);
        if (!controller.signal.aborted) {
          setPresence(next);
          setPresenceError(null);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof AdminRequestError && error.status === 401) {
          setPresenceError(error);
        } else if (error instanceof AdminRequestError && error.status === 403) {
          setPresence({ status: "forbidden" });
        } else {
          setPresence({ status: "unavailable" });
        }
      }
      if (!controller.signal.aborted) {
        timer = setTimeout(() => void poll(), PRESENCE_POLL_MS);
      }
    }
    void poll();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [attempt]);

  const minutes = presence?.status === "ready" ? presence.activeWithinMinutes : 5;

  return (
    <div className={s.content}>
      <section className={s.panel} aria-labelledby="admin-presence-title">
        <div className={s.panelHead}>
          <div>
            <h2 id="admin-presence-title" className={s.panelTitle}>
              Mercury 실시간 활동
            </h2>
            <p className={s.panelDescription}>
              최근 {minutes}분 기준 · 1분마다 갱신
            </p>
          </div>
          <span className={s.badge}>실시간</span>
        </div>

        <div className={s.panelBody}>
          {presenceError ? (
            <AdminErrorNote
              error={presenceError}
              onRetry={() => setAttempt((v) => v + 1)}
            />
          ) : !presence ? (
            <AdminLoadingNote label="활동 집계를 불러오는 중이에요" />
          ) : presence.status === "ready" ? (
            <>
              <dl className={s.statGrid}>
                <div className={s.statCard}>
                  <dt className={s.statLabel}>활성 사용자</dt>
                  <dd className={s.statValue}>
                    {presence.activeUsers.toLocaleString("ko-KR")}
                    <span className={s.statUnit}>명</span>
                  </dd>
                </div>
                <div className={s.statCard}>
                  <dt className={s.statLabel}>활성 앱 세션</dt>
                  <dd className={s.statValue}>
                    {presence.activeAppSessions.toLocaleString("ko-KR")}
                    <span className={s.statUnit}>개</span>
                  </dd>
                </div>
              </dl>

              <h3 className={s.sectionTitle}>앱별 활성 사용자 · 시간대 분포</h3>
              {presence.byService.length === 0 ? (
                <p className={s.emptyText} style={{ marginTop: 8 }}>
                  최근 {minutes}분간 활동이 없어요.
                </p>
              ) : (
                <ul className={s.presenceList}>
                  {presence.byService.map((service) => (
                    <li key={service.serviceCode} className={s.presenceItem}>
                      <div className={s.presenceRow}>
                        <span className={s.presenceService}>
                          {serviceLabel(service.serviceCode)}
                        </span>
                        <span className={s.presenceCount}>
                          {service.activeUsers.toLocaleString("ko-KR")}명
                        </span>
                      </div>
                      <ul className={s.zoneList}>
                        {Object.entries(service.timeZones).map(([zone, count]) => (
                          <li key={zone} className={s.zoneChip}>
                            {zone} · {count}명
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
              <p className={s.hint}>
                마지막 갱신 {formatAdminDateTime(presence.refreshedAt)} (KST)
              </p>
            </>
          ) : presence.status === "forbidden" ? (
            <p role="status" className={s.errorNote}>
              Mercury 관리자 권한이 있어야 실시간 활동을 볼 수 있어요.
            </p>
          ) : presence.status === "unauthorized" ? (
            <p role="status" className={s.errorNote}>
              Mercury 인증이 만료됐어요.{" "}
              <button
                type="button"
                className={s.smallButton}
                onClick={() => setAttempt((v) => v + 1)}
              >
                다시 시도
              </button>
            </p>
          ) : (
            <div role="status" className={s.errorNoteRow}>
              <span>활동 집계를 불러오지 못했어요.</span>
              <button
                type="button"
                onClick={() => setAttempt((v) => v + 1)}
                className={s.smallButton}
              >
                다시 시도
              </button>
            </div>
          )}
        </div>
      </section>

      <section className={s.panel} aria-labelledby="admin-summary-title">
        <h2 id="admin-summary-title" className={s.panelTitle}>
          최근 30일 요약
        </h2>
        <p className={s.panelDescription}>
          거래·결제수단·일일 메모·가계 공간·카테고리 등 집계 대상 데이터를 변경한
          통합 계정을 활성으로 집계해요. 로그인이나 조회만 한 경우는 제외돼요.
        </p>
        {activityError ? (
          <div className={s.panelBody}>
            <AdminErrorNote
              error={activityError}
              onRetry={() => setAttempt((v) => v + 1)}
            />
          </div>
        ) : !activity ? (
          <div className={s.panelBody}>
            <AdminLoadingNote />
          </div>
        ) : (
          <>
            <dl className={s.statGrid} style={{ marginTop: 16 }}>
              <div className={s.statCard}>
                <dt className={s.statLabel}>전체 통합 계정</dt>
                <dd className={s.statValue}>
                  {activity.totals.registeredUsers.toLocaleString("ko-KR")}
                  <span className={s.statUnit}>명</span>
                </dd>
              </div>
              <div className={s.statCard}>
                <dt className={s.statLabel}>기간 내 활성 사용자</dt>
                <dd className={s.statValue}>
                  {activity.totals.activeUsers.toLocaleString("ko-KR")}
                  <span className={s.statUnit}>명</span>
                </dd>
              </div>
            </dl>
            <div className={s.actionRow}>
              <button
                type="button"
                className={s.smallButton}
                onClick={() => onOpenTab("activity")}
              >
                사용자 활성도 보기
              </button>
              <button
                type="button"
                className={s.smallButton}
                onClick={() => onOpenTab("inactive")}
              >
                30일 이상 미접속 보기
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

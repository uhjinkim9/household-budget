"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import {
  AdminRequestError,
  adminApi,
  adminLoginUrl,
  type AdminMe,
} from "@/lib/adminApi";
import s from "@/components/admin/Admin.module.scss";

type AdminPageState =
  | { kind: "loading" }
  | { kind: "redirecting" }
  | { kind: "forbidden"; email: string | null }
  | { kind: "error" }
  | { kind: "ready"; me: AdminMe };

export default function AdminPage() {
  const [state, setState] = useState<AdminPageState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const me = await adminApi.me(controller.signal);
        if (!controller.signal.aborted) setState({ kind: "ready", me });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof AdminRequestError && error.status === 401) {
          // 앱 세션이 없다. 기존 OIDC 로그인 흐름으로 보내고 로그인 후 /admin으로 돌아온다.
          setState({ kind: "redirecting" });
          window.location.replace(adminLoginUrl());
          return;
        }
        if (error instanceof AdminRequestError && error.status === 403) {
          setState({ kind: "forbidden", email: error.email });
          return;
        }
        setState({ kind: "error" });
      }
    }
    void check();
    return () => controller.abort();
  }, [attempt]);

  if (state.kind === "ready") {
    return <AdminDashboard me={state.me} />;
  }

  return (
    <main className={s.centerWrap}>
      {state.kind === "forbidden" ? (
        <section className={s.centerCard}>
          <p className={s.centerIcon} aria-hidden="true">
            🔒
          </p>
          <h1 className={s.centerTitle}>관리자 권한이 없어요</h1>
          <p className={s.centerDescription}>
            씀씀이표 관리자 콘솔은 Mercury 관리자(
            <code>mercury-admin</code>) 역할이 있는 Keycloak 계정으로만 사용할
            수 있어요.
            {state.email && (
              <span className={s.centerEmail}>현재 로그인된 계정: {state.email}</span>
            )}
          </p>
          <div className={s.centerActions}>
            <Button
              type="button"
              block
              onClick={() => window.location.replace(adminLoginUrl(true))}
            >
              관리자 계정으로 다시 로그인
            </Button>
            <Link href="/" className={s.outlineLink}>
              씀씀이표 홈으로
            </Link>
          </div>
        </section>
      ) : state.kind === "error" ? (
        <section className={s.centerCard}>
          <p className={s.centerIcon} aria-hidden="true">
            ⚠️
          </p>
          <h1 className={s.centerTitle}>관리자 콘솔을 불러오지 못했어요</h1>
          <p className={s.centerDescription}>
            잠시 후 다시 시도해 주세요. 계속 안 되면 씀씀이표 홈에서 다시
            로그인해 주세요.
          </p>
          <div className={s.centerActions}>
            <Button type="button" block onClick={retry}>
              다시 시도
            </Button>
          </div>
        </section>
      ) : (
        <section className={s.centerCard} aria-live="polite">
          <p className={s.centerIcon} aria-hidden="true">
            🔐
          </p>
          <h1 className={s.centerTitle}>
            {state.kind === "redirecting"
              ? "관리자 로그인으로 이동하는 중이에요"
              : "관리자 콘솔을 확인하는 중이에요"}
          </h1>
          <p className={s.centerDescription}>
            Mercury 계정의 관리자 권한을 확인하고 있어요.
          </p>
        </section>
      )}
    </main>
  );
}

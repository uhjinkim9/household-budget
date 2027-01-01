"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/Button";
import { hasSession } from "@/lib/auth";
import { API_BASE, requireApiBase } from "@/lib/http";
import s from "@/components/auth/AuthForm.module.scss";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (hasSession()) router.replace("/home");
    const query = new URLSearchParams(window.location.search);
    const oidcError = query.get("oidcError");
    if (oidcError) setError(oidcError);
    if (query.get("deleted") === "1")
      setNotice(
        "씀씀이표 계정과 모든 데이터가 삭제되었어요. Mercury Lab 통합계정은 그대로이니 다시 로그인하면 새로 시작할 수 있어요.",
      );
  }, [router]);

  function login() {
    const returnUrl = new URLSearchParams(window.location.search).get(
      "returnUrl",
    );
    const query = returnUrl ? "?returnUrl=" + encodeURIComponent(returnUrl) : "";
    try {
      window.location.assign(requireApiBase() + "/auth/oidc/login" + query);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "로그인을 시작하지 못했습니다.",
      );
    }
  }

  return (
    <AuthShell
      title="만나서 반가워요"
      description="가계부를 관리하려면 로그인해주세요."
      footer={
        <>
          아직 계정이 없나요?
          <a href={API_BASE + "/auth/oidc/register"}>
            Mercury Lab 통합 회원가입
          </a>
          <div className={s.demo}>
            <Link href="/demo" className={s.demoLink}>
              데모 체험하기
            </Link>
            <span className={s.demoHint}>로그인 없이 먼저 둘러볼 수 있어요</span>
          </div>
        </>
      }
    >
      <div className={s.form}>
        {notice && <p className={s.notice} role="status">{notice}</p>}
        {error && <p className={s.error} role="alert">{error}</p>}
        <Button type="button" block className={s.oidc} onClick={login}>
          로그인
        </Button>
      </div>
    </AuthShell>
  );
}

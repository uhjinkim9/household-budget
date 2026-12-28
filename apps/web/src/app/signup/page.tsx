"use client";

import { useEffect } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { requireApiBase } from "@/lib/http";

export default function SignupPage() {
  useEffect(() => {
    const returnUrl = new URLSearchParams(window.location.search).get(
      "returnUrl",
    );
    window.location.replace(
      `${requireApiBase()}/auth/oidc/register${
        returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : ""
      }`,
    );
  }, []);

  return (
    <AuthShell
      title="Mercury Lab 통합 회원가입"
      description="통합 회원가입 화면으로 이동하고 있어요."
      footer={<a href="/login">로그인 화면으로 돌아가기</a>}
    >
      <p>잠시만 기다려주세요…</p>
    </AuthShell>
  );
}

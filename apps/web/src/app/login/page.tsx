"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { authenticate, hasSession, saveSession } from "@/lib/auth";
import { API_BASE } from "@/lib/http";
import s from "@/components/auth/AuthForm.module.scss";
export default function LoginPage() {
  const router = useRouter(),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  useEffect(() => {
    if (hasSession()) router.replace("/home");
    const oidcError = new URLSearchParams(window.location.search).get(
      "oidcError",
    );
    if (oidcError) setError(oidcError);
  }, [router]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const d = new FormData(e.currentTarget);
    try {
      saveSession(
        await authenticate("login", {
          email: String(d.get("email")),
          password: String(d.get("password")),
        }),
      );
      router.replace("/home");
    } catch (e) {
      setError(e instanceof Error ? e.message : "로그인에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <AuthShell
      title="만나서 반가워요"
      description="가계부를 관리하려면 로그인해주세요."
      footer={
        <>
          아직 계정이 없나요?
          <a href={`${API_BASE}/auth/oidc/register`}>
            Mercury Lab 통합 회원가입
          </a>
        </>
      }
    >
      <form className={s.form} onSubmit={submit}>
        {error && <p className={s.error}>{error}</p>}
        <Button
          type="button"
          block
          className={s.oidc}
          onClick={() => {
            const returnUrl = new URLSearchParams(window.location.search).get(
              "returnUrl",
            );
            window.location.assign(
              `${API_BASE}/auth/oidc/login${
                returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : ""
              }`,
            );
          }}
        >
          Mercury Lab 통합 로그인
        </Button>
        <div className={s.divider}>또는 기존 가계부 계정으로 로그인</div>
        <FormField label="이메일">
          <Input
            name="email"
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            required
            autoFocus
          />
        </FormField>
        <FormField label="비밀번호">
          <Input
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="비밀번호를 입력해주세요"
            required
          />
        </FormField>
        <div className={s.options}>
          <label>
            <input type="checkbox" defaultChecked /> 로그인 상태 유지
          </label>
          <button type="button">비밀번호 찾기</button>
        </div>
        <Button className={s.submit} block disabled={loading}>
          {loading ? "로그인 중…" : "로그인"}
        </Button>
      </form>
    </AuthShell>
  );
}

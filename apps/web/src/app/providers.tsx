"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { hasSession } from "@/lib/auth";
import { watchPresence } from "@/lib/presence";
import { request } from "@/lib/http";
import { applyLargeText, readLargeText } from "@/lib/text-size";

const appPage = /^\/(home|transactions|reports|savings|loans|cards|cash|payment-methods|members|settings|onboarding\/workspace)(?:\/|$)/;

export function Providers({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const completingLogin = pathname.startsWith("/auth/");
  // 관리자 콘솔은 자체 OIDC 로그인·권한 확인을 처리하고, 일반 앱의 presence 보고나
  // 앱 접속 기록을 남기지 않는다.
  const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  useEffect(() => {
    if (!completingLogin && !isAdminPage) return watchPresence();
  }, [completingLogin, isAdminPage]);
  const accessRecorded = useRef(false);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
      }),
  );

  useEffect(() => {
    applyLargeText(readLargeText());
  }, []);

  useEffect(() => {
    const clearExpiredSession = () => queryClient.clear();
    window.addEventListener("budget:session-expired", clearExpiredSession);
    return () =>
      window.removeEventListener("budget:session-expired", clearExpiredSession);
  }, [queryClient]);

  useEffect(() => {
    if (!hasSession() || isAdminPage) {
      accessRecorded.current = false;
      return;
    }
    if (accessRecorded.current || !appPage.test(pathname)) return;
    accessRecorded.current = true;
    void request<void>("/auth/app-open", { method: "POST" }).catch(() => {});
  }, [pathname, isAdminPage]);

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

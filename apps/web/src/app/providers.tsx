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
  useEffect(() => {
    if (!completingLogin) return watchPresence();
  }, [completingLogin]);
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
    if (!hasSession()) {
      accessRecorded.current = false;
      return;
    }
    if (accessRecorded.current || !appPage.test(pathname)) return;
    accessRecorded.current = true;
    void request<void>("/auth/app-open", { method: "POST" }).catch(() => {});
  }, [pathname]);

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

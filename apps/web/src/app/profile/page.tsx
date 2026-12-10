"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/Button";
import { clearSession } from "@/lib/auth";

export default function ProfilePage() {
  const router = useRouter();
  const [notice, setNotice] = useState<{ error: string | null }>();
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("dormant") !== "1") {
      router.replace("/settings");
      return;
    }
    clearSession();
    setNotice({ error: query.get("oidcError") });
  }, [router]);

  if (!notice) return null;
  return (
    <AuthShell title="휴면 계정이에요" description="Mercury 계정을 다시 인증하면 씀씀이표를 계속 사용할 수 있어요." footer={null}>
      {notice.error && <p role="alert">{notice.error}</p>}
      <Button type="button" block onClick={() => {
        window.location.assign("/auth/dormant/reactivate?returnTo=/profile");
      }}>
        휴면 해제하고 계속하기
      </Button>
    </AuthShell>
  );
}

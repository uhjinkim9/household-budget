"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import s from "./SettingsNavigation.module.scss";

export function SettingsNavigation() {
  const path = usePathname();
  return (
    <nav className={s.nav} aria-label="설정 메뉴">
      <Link className={path === "/settings" ? s.active : ""} href="/settings">
        프로필
      </Link>
      <Link
        className={path === "/settings/workspaces" ? s.active : ""}
        href="/settings/workspaces"
      >
        가계 관리
      </Link>
      <Link
        className={path === "/settings/feedback" ? s.active : ""}
        href="/settings/feedback"
      >
        개발자 문의
      </Link>
    </nav>
  );
}

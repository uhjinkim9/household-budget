"use client";

import Link from "next/link";
import { useState } from "react";
import { logoutSession } from "@/lib/auth";
import type { AdminMe } from "@/lib/adminApi";
import s from "./Admin.module.scss";
import { AdminAccessPanel } from "./AdminAccessPanel";
import { AdminAccountsPanel } from "./AdminAccountsPanel";
import { AdminActivityPanel } from "./AdminActivityPanel";
import { AdminInactivePanel } from "./AdminInactivePanel";
import { AdminNoticesPanel } from "./AdminNoticesPanel";
import { AdminOverviewPanel } from "./AdminOverviewPanel";

type AdminTab = "overview" | "activity" | "accounts" | "access" | "inactive" | "notices";

const TABS: { id: AdminTab; label: string }[] = [
  { id: "overview", label: "운영 현황" },
  { id: "activity", label: "사용자 활성도" },
  { id: "accounts", label: "가입한 통합 계정" },
  { id: "access", label: "사용자 접속 기록" },
  { id: "inactive", label: "30일 이상 미접속" },
  { id: "notices", label: "팝업 공지" },
];

export function AdminDashboard({ me }: { me: AdminMe }) {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [accountsDate, setAccountsDate] = useState<string | null>(null);

  function openAccountsForDate(date: string) {
    setAccountsDate(date);
    setTab("accounts");
  }

  function openAllAccounts() {
    setAccountsDate(null);
    setTab("accounts");
  }

  async function logout() {
    const logoutUrl = await logoutSession();
    if (logoutUrl) window.location.assign(logoutUrl);
    else window.location.assign("/");
  }

  const accountLabel = me.email ?? me.name ?? me.userId ?? "관리자";

  return (
    <main className={s.shell}>
      <header className={s.header}>
        <div>
          <p className={s.eyebrow}>HOUSEHOLD BUDGET ADMIN</p>
          <h1 className={s.title}>운영 대시보드</h1>
          <p className={s.subtitle}>
            Mercury 통합 계정과 씀씀이표 사용 현황을 확인해요.
          </p>
        </div>
        <div className={s.accountBar}>
          <span className={s.accountPill} title={accountLabel}>
            {accountLabel}
          </span>
          <Link href="/" className={s.headerLink}>
            씀씀이표
          </Link>
          <button type="button" onClick={() => void logout()} className={s.headerLink}>
            로그아웃
          </button>
        </div>
      </header>

      <nav aria-label="관리자 메뉴">
        <ul className={s.tabs}>
          {TABS.map((item) => {
            const active = tab === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (item.id === "accounts") setAccountsDate(null);
                    setTab(item.id);
                  }}
                  aria-current={active ? "page" : undefined}
                  className={`${s.tab} ${active ? s.tabActive : ""}`}
                >
                  {item.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className={s.content}>
        {tab === "overview" && (
          <AdminOverviewPanel
            onOpenTab={(next) => {
              if (next === "accounts") openAllAccounts();
              else setTab(next);
            }}
          />
        )}
        {tab === "activity" && (
          <AdminActivityPanel onSelectDate={openAccountsForDate} />
        )}
        {tab === "accounts" && (
          <AdminAccountsPanel
            key={accountsDate ?? "all"}
            date={accountsDate}
            onClearDate={openAllAccounts}
          />
        )}
        {tab === "access" && <AdminAccessPanel />}
        {tab === "inactive" && <AdminInactivePanel />}
        {tab === "notices" && <AdminNoticesPanel />}
      </div>
    </main>
  );
}

"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Select } from "@/components/ui/Select";
import { api, type Workspace } from "@/lib/api";
import { currentProfileQuery } from "@/lib/profile-api";
import s from "./Sidebar.module.scss";
interface StoredUser {
  name: string;
  profileImageUrl?: string | null;
}
export function Sidebar() {
  const pathname = usePathname(),
    queryClient = useQueryClient(),
    [user, setUser] = useState<StoredUser>({ name: "사용자" });
  const sheet = useRef<HTMLDialogElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const management = [
    { href: "/savings", label: "저축 관리", icon: "savings" },
    { href: "/loans", label: "대출 관리", icon: "loans" },
    { href: "/payment-methods", label: "카드·현금 관리", icon: "card", ownerOnly: true },
  ] as const;
  const matches = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const isManagementActive = (href: string) => matches(href) ||
    (href === "/payment-methods" && (matches("/cards") || matches("/cash")));
  const moreActive = management.some(({ href }) => isManagementActive(href));
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 851px)");
    const close = () => sheet.current?.close();
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, []);
  const { data: profile } = useQuery(currentProfileQuery);
  const displayName = (profile?.name ?? user.name).trim() || "사용자";
  const profileImageUrl = profile ? profile.profileImageUrl : user.profileImageUrl;
  const { data: active } = useQuery({
    queryKey: ["active-workspace"],
    queryFn: api.getOrCreateWorkspace,
  });
  const { data: workspaces = [] } = useQuery({
    queryKey: ["workspaces"],
    queryFn: api.listWorkspaces,
    enabled: Boolean(active),
  });
  useEffect(() => {
    const load = () => {
      try {
        const value = localStorage.getItem("budget-user");
        if (value) {
          const stored = JSON.parse(value) as Partial<StoredUser>;
          setUser({
            name:
              typeof stored.name === "string" && stored.name.trim()
                ? stored.name
                : "사용자",
            profileImageUrl:
              typeof stored.profileImageUrl === "string"
                ? stored.profileImageUrl
                : null,
          });
        }
      } catch {}
    };
    load();
  }, []);
  function changeWorkspace(id: string) {
    const next = workspaces.find((x) => x.id === id);
    if (!next) return;
    api.setActiveWorkspace(id);
    queryClient.setQueryData<Workspace>(["active-workspace"], next);
    queryClient.invalidateQueries({ queryKey: ["transactions"] });
    queryClient.invalidateQueries({ queryKey: ["payment-methods"] });
  }
  return (
    <aside className={s.sidebar}>
      <div className={s.workspaceSwitcher}>
        <Link href="/home" className={s.logo} aria-label="대시보드로 이동">
          <img src="/icon.svg" alt="Mercury Lab" />
        </Link>
        <Select
          width="100%"
          tone="dark"
          value={active?.id ?? ""}
          onValueChange={changeWorkspace}
          options={workspaces.map((workspace) => ({
            value: workspace.id,
            label: workspace.name,
            description: "가계로 이동",
          }))}
          placeholder="가계 선택"
          aria-label="가계 선택"
        />
        <Link
          href="/settings"
          className={s.mobileProfile}
          aria-label="내 프로필 설정"
          aria-current={pathname === "/settings" ? "page" : undefined}
        >
          {profileImageUrl ? (
            <img src={profileImageUrl} alt="" />
          ) : (
            <span aria-hidden="true">{displayName.slice(0, 1)}</span>
          )}
        </Link>
      </div>
      <nav>
        {active?.role !== "VIEWER" && (
          <Link
            href="/home"
            className={pathname === "/home" ? s.active : ""}
            title="홈"
            aria-current={pathname === "/home" ? "page" : undefined}
          >
            <NavIcon name="home" />
            <span className={s.desktopLabel}>대시보드</span>
            <span className={s.mobileLabel}>홈</span>
          </Link>
        )}
        <Link
          href="/transactions?type=SPENDING"
          className={pathname === "/transactions" ? s.active : ""}
          title="거래 내역"
          aria-current={pathname === "/transactions" ? "page" : undefined}
        >
          <NavIcon name="receipt" />
          <span className={s.desktopLabel}>거래 내역</span>
          <span className={s.mobileLabel}>내역</span>
        </Link>
        {active?.role !== "VIEWER" && (
          <Link
            href="/reports"
            className={pathname === "/reports" ? s.active : ""}
            title="지출 리포트"
            aria-current={pathname === "/reports" ? "page" : undefined}
          >
            <NavIcon name="chart" />
            <span className={s.desktopLabel}>지출 리포트</span>
            <span className={s.mobileLabel}>리포트</span>
          </Link>
        )}
        {active && active.role !== "VIEWER" && (
          <>
            {management.slice(0, 2).map(({ href, label, icon }) => (
              <Link key={href} href={href}
                className={`${s.desktopOnly} ${matches(href) ? s.active : ""}`}
                aria-current={matches(href) ? "page" : undefined}>
                <NavIcon name={icon} />
                <span>{label}</span>
              </Link>
            ))}
            <button type="button" aria-haspopup="dialog" aria-expanded={moreOpen}
              aria-current={moreActive ? "location" : undefined}
              className={`${s.more} ${moreOpen || moreActive ? s.active : ""}`}
              onClick={() => { sheet.current?.showModal(); setMoreOpen(true); }}>
              <NavIcon name="more" />
              <span className={s.mobileLabel}>더보기</span>
            </button>
          </>
        )}
        {active?.role === "OWNER" && (
          <>
            <Link href="/payment-methods"
              className={`${s.desktopOnly} ${isManagementActive("/payment-methods") ? s.active : ""}`}
              aria-current={isManagementActive("/payment-methods") ? "page" : undefined}>
              <NavIcon name="card" />
              <span>카드·현금 관리</span>
            </Link>
            <Link
              href="/members"
              className={`${s.membersLink} ${pathname === "/members" ? s.active : ""}`}
              title="가계 구성원"
              aria-current={pathname === "/members" ? "page" : undefined}
            >
              <NavIcon name="users" />
              <span className={s.desktopLabel}>가계 구성원</span>
              <span className={s.mobileLabel}>구성원</span>
            </Link>
          </>
        )}
      </nav>
      <dialog ref={sheet} className={s.sheet} aria-labelledby="management-title"
        onClose={() => setMoreOpen(false)}
        onClick={(event) => { if (event.target === event.currentTarget) sheet.current?.close(); }}>
        <div>
          <header>
            <h2 id="management-title">자산 · 결제수단 관리</h2>
            <button type="button" aria-label="닫기" onClick={() => sheet.current?.close()}>×</button>
          </header>
          {active && active.role !== "VIEWER" && management.map((item) =>
            "ownerOnly" in item && active.role !== "OWNER" ? null : (
              <Link key={item.href} href={item.href} onClick={() => sheet.current?.close()}
                aria-current={isManagementActive(item.href) ? "page" : undefined}>
                <NavIcon name={item.icon} />
                {item.label}
                <span aria-hidden="true">›</span>
              </Link>
            )
          )}
        </div>
      </dialog>
      <div className={s.bottom}>
        <Link href="/settings" className={s.user}>
          {profileImageUrl ? (
            <img src={profileImageUrl} alt="프로필" />
          ) : (
            <i>{displayName.slice(0, 1)}</i>
          )}
          <div>
            <b>{displayName}</b>
            <small>
              {active?.role === "OWNER"
                ? "가계 관리자"
                : active?.role === "VIEWER"
                  ? "조회자"
                  : "구성원"}
            </small>
          </div>
          <span className={s.settingsIcon} aria-hidden="true">
            ⚙
          </span>
        </Link>
      </div>
    </aside>
  );
}

function NavIcon({
  name,
}: {
  name:
    "home" | "receipt" | "chart" | "card" | "users" | "settings" | "savings" | "loans" | "more";
}) {
  const paths = {
    home: (
      <>
        <path d="M3 11 12 3l9 8" />
        <path d="M5 10v10h14V10" />
        <path d="M9 20v-6h6v6" />
      </>
    ),
    receipt: (
      <>
        <path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z" />
        <path d="M9 8h6M9 12h6M9 16h4" />
      </>
    ),
    chart: (
      <>
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </>
    ),
    card: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M3 10h18M7 15h3" />
      </>
    ),
    more: <path strokeWidth="4" d="M5 12h0.01M12 12h0.01M19 12h0.01" />,
    loans: <path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3" />,
    savings: (
      <>
        <path d="m3 9 9-5 9 5M4 20h16M7 11v6m5-6v6m5-6v6" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20v-2a6 6 0 0 1 12 0v2" />
        <path d="M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 4v2" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

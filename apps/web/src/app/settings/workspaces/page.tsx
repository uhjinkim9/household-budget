"use client";
import { useState, type FormEvent, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sidebar } from "@/components/layout/Sidebar";
import { WorkspaceSettingsModal } from "@/components/workspaces/WorkspaceSettingsModal";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { api, type Workspace } from "@/lib/api";
import { leaveWorkspace } from "@/lib/workspace-membership-api";
import s from "./page.module.scss";
export default function WorkspaceSettings() {
  const router = useRouter(),
    qc = useQueryClient(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(""),
    [selected, setSelected] = useState<Workspace | null>(null),
    [settingsTab, setSettingsTab] = useState<
      "general" | "members" | "invites" | "categories"
    >("general"),
    [leaveTarget, setLeaveTarget] = useState<Workspace | null>(null);
  const { data: workspaces = [], isLoading } = useQuery({
    queryKey: ["workspaces"],
    queryFn: api.listWorkspaces,
  });
  const owned = workspaces.filter((x) => x.role === "OWNER"),
    joined = workspaces.filter((x) => x.role !== "OWNER");
  async function refresh() {
    await qc.invalidateQueries({ queryKey: ["workspaces"] });
    await qc.invalidateQueries({ queryKey: ["active-workspace"] });
  }
  function openSettings(
    workspace: Workspace,
    tab: "general" | "members" | "invites" | "categories",
  ) {
    setSettingsTab(tab);
    setSelected(workspace);
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      name = String(new FormData(form).get("name"));
    setBusy("create");
    setError("");
    try {
      const workspace = await api.createWorkspace(name);
      api.setActiveWorkspace(workspace.id);
      form.reset();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "가계를 만들지 못했습니다.");
    } finally {
      setBusy("");
    }
  }
  async function join(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      code = String(new FormData(form).get("code"));
    setBusy("join");
    setError("");
    try {
      const workspace = await api.joinWorkspace(code);
      api.setActiveWorkspace(workspace.id);
      form.reset();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "가계에 참여하지 못했습니다.");
    } finally {
      setBusy("");
    }
  }
  async function remove(e: MouseEvent, workspace: Workspace) {
    e.stopPropagation();
    if (!confirm(`'${workspace.name}' 가계를 삭제할까요?`)) return;
    setBusy(workspace.id);
    try {
      await api.deleteWorkspace(workspace.id);
      localStorage.removeItem("budget-active-workspace");
      await refresh();
      if (workspaces.length === 1) router.replace("/onboarding/workspace");
    } catch (e) {
      setError(e instanceof Error ? e.message : "가계를 삭제하지 못했습니다.");
    } finally {
      setBusy("");
    }
  }
  async function confirmLeave() {
    if (!leaveTarget) return;
    setBusy(`leave-${leaveTarget.id}`);
    setError("");
    try {
      await leaveWorkspace(leaveTarget.id);
      const active = localStorage.getItem("budget-active-workspace");
      if (active === leaveTarget.id)
        localStorage.removeItem("budget-active-workspace");
      setLeaveTarget(null);
      await refresh();
      if (workspaces.length === 1) router.replace("/onboarding/workspace");
    } catch (e) {
      setError(e instanceof Error ? e.message : "가계에서 나가지 못했습니다.");
    } finally {
      setBusy("");
    }
  }
  return (
    <div className={s.shell}>
      <Sidebar />
      <main>
        <header className="page-heading settings-heading">
          <p>마이페이지</p>
          <h1>가계 관리</h1>
          <span>
            가계 이름, 구성원과 소비 카테고리를 한곳에서 관리할 수 있어요.
          </span>
        </header>
        {error && <p className={s.error}>{error}</p>}
        <div className={s.createGrid}>
          <form onSubmit={create}>
            <b>새 가계 만들기</b>
            <p>새로운 가계 공간을 추가합니다.</p>
            <div>
              <Input
                name="name"
                minLength={2}
                placeholder="가계 이름"
                required
              />
              <Button disabled={busy === "create"}>생성</Button>
            </div>
          </form>
          <form onSubmit={join}>
            <b>초대 코드로 참여</b>
            <p>전달받은 코드로 기존 가계에 참여합니다.</p>
            <div>
              <Input name="code" placeholder="초대 코드" required />
              <Button variant="secondary" disabled={busy === "join"}>
                참여
              </Button>
            </div>
          </form>
        </div>
        <section className={s.section}>
          <div className={s.title}>
            <h2>내가 만든 가계</h2>
            <span>{owned.length}개</span>
          </div>
          {isLoading ? (
            <p className={s.empty}>가계를 불러오고 있어요…</p>
          ) : owned.length === 0 ? (
            <p className={s.empty}>직접 만든 가계가 없습니다.</p>
          ) : (
            <div className={s.list}>
              {owned.map((workspace) => (
                <article key={workspace.id}>
                  <div className={s.icon}>⌂</div>
                  <div className={s.info}>
                    <b>{workspace.name}</b>
                    <small>내가 관리하는 가계</small>
                  </div>
                  <Button
                    className={s.manage}
                    variant="secondary"
                    onClick={() => openSettings(workspace, "members")}
                  >
                    가계·구성원 관리
                  </Button>
                  <Button
                    className={s.categoryManage}
                    variant="ghost"
                    onClick={() => openSettings(workspace, "categories")}
                  >
                    카테고리 관리
                  </Button>
                  <Button
                    className={s.deleteButton}
                    variant="danger"
                    disabled={busy === workspace.id}
                    onClick={(e) => remove(e, workspace)}
                  >
                    삭제
                  </Button>
                </article>
              ))}
            </div>
          )}
        </section>
        <section className={s.section}>
          <div className={s.title}>
            <h2>참여 중인 가계</h2>
            <span>{joined.length}개</span>
          </div>
          {joined.length === 0 ? (
            <p className={s.empty}>참여 중인 다른 가계가 없습니다.</p>
          ) : (
            <div className={s.list}>
              {joined.map((workspace) => (
                <article key={workspace.id}>
                  <div className={s.icon}>♧</div>
                  <div className={s.info}>
                    <b>{workspace.name}</b>
                    <small>
                      {workspace.role === "VIEWER" ? "조회 권한" : "구성원"}
                    </small>
                  </div>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      api.setActiveWorkspace(workspace.id);
                      qc.setQueryData(["active-workspace"], workspace);
                      router.push("/home");
                    }}
                  >
                    이동
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() => setLeaveTarget(workspace)}
                  >
                    나가기
                  </Button>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
      <WorkspaceSettingsModal
        key={`${selected?.id ?? "closed"}-${settingsTab}`}
        workspace={selected}
        initialTab={settingsTab}
        onClose={() => setSelected(null)}
      />
      <ConfirmModal
        open={Boolean(leaveTarget)}
        title="가계에서 나가기"
        description={`정말 '${leaveTarget?.name ?? ""}' 가계에서 나가시겠어요?\n나간 후에는 다시 초대받아야 참여할 수 있어요.`}
        confirmLabel="나가기"
        danger
        loading={Boolean(leaveTarget) && busy === `leave-${leaveTarget?.id}`}
        onConfirm={confirmLeave}
        onClose={() => setLeaveTarget(null)}
      />
    </div>
  );
}

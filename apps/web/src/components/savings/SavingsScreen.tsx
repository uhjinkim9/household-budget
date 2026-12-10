"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sidebar } from "@/components/layout/Sidebar";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Select } from "@/components/ui/Select";
import { api } from "@/lib/api";
import { toLocalDateString } from "@/lib/date-parser";
import { savingsApi, type SavingsPlan } from "@/lib/savings-api";
import s from "./SavingsScreen.module.scss";

const won = (amount: string | number) => `${Number(amount).toLocaleString("ko-KR")}원`;

export function SavingsScreen() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<SavingsPlan | "new" | null>(null);
  const [deleting, setDeleting] = useState<SavingsPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const workspace = useQuery({ queryKey: ["active-workspace"], queryFn: api.getOrCreateWorkspace });
  const workspaceId = workspace.data?.id ?? "";
  const owner = workspace.data?.role === "OWNER";
  const allowed = Boolean(workspaceId && workspace.data?.role !== "VIEWER");
  const plans = useQuery({
    queryKey: ["savings", workspaceId],
    queryFn: () => savingsApi.list(workspaceId),
    enabled: allowed,
    staleTime: 0,
  });
  const edit = editing === "new" ? null : editing;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!owner || busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await savingsApi.save(workspaceId, {
        name: String(data.get("name")),
        bank: String(data.get("bank")),
        monthlyAmount: Number(data.get("monthlyAmount")),
        transferDay: Number(data.get("transferDay")),
        rollToBusinessDay: data.has("rollToBusinessDay"),
        startDate: String(data.get("startDate")),
        termYears: Number(data.get("termYears")),
      }, edit?.id);
      setEditing(null);
      await qc.invalidateQueries({ queryKey: ["savings", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "저축을 저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting || !owner || busy) return;
    setBusy(true);
    setError("");
    try {
      await savingsApi.remove(workspaceId, deleting.id);
      await qc.invalidateQueries({ queryKey: ["savings", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "저축을 삭제하지 못했어요.");
    } finally {
      setDeleting(null);
      setBusy(false);
    }
  }

  return (
    <div className={s.shell}>
      <Sidebar />
      <main>
        <header className={`${s.heading} page-heading`}>
          <div>
            <p>저축</p>
            <h1>저축 관리</h1>
            <span>적금별 납입 계획과 지금까지 납입한 금액을 확인하세요.</span>
          </div>
          <div className={s.actions}>
            {owner && <Button onClick={() => { setError(""); setEditing("new"); }}>＋ 저축 추가</Button>}
          </div>
        </header>
        {error && !editing && <p role="alert" className={s.error}>{error}</p>}
        {workspace.isError || plans.isError ? <p role="alert">저축 목록을 불러오지 못했어요.</p>
          : workspace.isPending || (allowed && plans.isPending) ? <p role="status">저축을 불러오고 있어요…</p>
          : !allowed ? <p>저축 내역은 가계 소유자와 편집 권한이 있는 구성원이 볼 수 있어요.</p>
          : !plans.data?.length ? <p>등록된 저축이 없어요.</p>
          : (
            <div className={s.grid}>
              {plans.data.map((plan) => (
                <article className={s.card} key={plan.id}>
                  <div className={s.icon} aria-hidden="true">₩</div>
                  <div className={s.cardHead}>
                    <span>{plan.bank}</span>
                    {owner && (
                      <div className={s.cardActions}>
                        <button type="button" className={s.edit} aria-label={`${plan.name} 수정`}
                          onClick={() => { setError(""); setEditing(plan); }}>수정</button>
                        <button type="button" aria-label={`${plan.name} 삭제`}
                          onClick={() => { setError(""); setDeleting(plan); }}>삭제</button>
                      </div>
                    )}
                  </div>
                  <h2>{plan.name}</h2>
                  <dl>
                    <div><dt>월 납입액</dt><dd>{won(plan.monthlyAmount)}</dd></div>
                    <div><dt>이체일</dt><dd>매월 {plan.transferDay}일</dd></div>
                    <div><dt>다음 이체 예정일</dt><dd>{plan.nextTransferDate ?? "예정 없음"}</dd></div>
                    <div><dt>시작일</dt><dd>{plan.startDate}</dd></div>
                    <div><dt>만기일</dt><dd>{plan.maturityDate} ({plan.termYears}년)</dd></div>
                    <div><dt>계획 원금</dt><dd>{won(plan.plannedAmount)}</dd></div>
                    <div><dt>기록된 납입액</dt><dd><strong>{won(plan.paidAmount)}</strong> · {plan.paymentCount}건</dd></div>
                  </dl>
                  <progress aria-label={`${plan.name} 납입 진행률`}
                    max={Number(plan.plannedAmount)} value={Math.min(Number(plan.paidAmount), Number(plan.plannedAmount))} />
                </article>
              ))}
            </div>
          )}
      </main>
      <Modal open={Boolean(editing) && owner} compact title={edit ? "저축 편집" : "저축 추가"}
        onClose={() => { if (!busy) setEditing(null); }}>
        <form className={s.form} key={edit?.id ?? "new"} onSubmit={save}>
          <FormField label="저축 이름"><Input name="name" required maxLength={100} defaultValue={edit?.name} /></FormField>
          <FormField label="은행">
            <Input
              name="bank"
              list="savings-banks"
              placeholder="예: KB국민은행"
              required
              maxLength={100}
              defaultValue={edit?.bank}
            />
            <datalist id="savings-banks">
              <option value="KB국민은행" />
              <option value="신한은행" />
              <option value="우리은행" />
              <option value="하나은행" />
              <option value="NH농협은행" />
              <option value="IBK기업은행" />
              <option value="카카오뱅크" />
              <option value="케이뱅크" />
              <option value="토스뱅크" />
              <option value="우체국" />
            </datalist>
          </FormField>
          <FormField label="매월 납입액">
            <MoneyInput name="monthlyAmount" required defaultValue={edit?.monthlyAmount} aria-label="매월 납입액" />
          </FormField>
          <FormField label="이체일 (매월)">
            <Select name="transferDay" required defaultValue={edit?.transferDay ?? ""}>
              <option value="" disabled>이체일 선택</option>
              {Array.from({ length: 31 }, (_, index) => (
                <option key={index + 1} value={index + 1}>{index + 1}일</option>
              ))}
            </Select>
          </FormField>
          <Checkbox name="rollToBusinessDay" defaultChecked={edit?.rollToBusinessDay ?? false}>
            주말·공휴일이면 다음 영업일로 이월
          </Checkbox>
          <FormField label="시작일"><Input name="startDate" type="date" required defaultValue={edit?.startDate ?? toLocalDateString()} /></FormField>
          <FormField label="가입 기간 (년)"><Input name="termYears" type="number" min={1} max={50} required defaultValue={edit?.termYears ?? 1} /></FormField>
          {error && <p role="alert" className={s.error}>{error}</p>}
          <Button disabled={busy}>{busy ? "저장 중…" : "저장"}</Button>
        </form>
      </Modal>
      <ConfirmModal open={Boolean(deleting)} title="저축 삭제"
        description={`‘${deleting?.name ?? ""}’ 저축을 삭제할까요?`}
        danger confirmLabel="삭제" loading={busy} onClose={() => { if (!busy) setDeleting(null); }} onConfirm={remove} />
    </div>
  );
}

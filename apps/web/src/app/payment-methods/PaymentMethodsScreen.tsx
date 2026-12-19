"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sidebar } from "@/components/layout/Sidebar";
import { Button } from "@/components/ui/Button";
import { PaymentMethodModal } from "@/components/payment-methods/PaymentMethodModal";
import { api } from "@/lib/api";
import {
  paymentMethodApi,
  type PaymentMethodPayload,
} from "@/lib/payment-method-api";
import type { PaymentMethod } from "@/lib/types";
import s from "./page.module.scss";
const labels = {
  CASH: "현금",
  CHECK_CARD: "체크카드",
  CREDIT_CARD: "신용카드",
  BANK_ACCOUNT: "계좌",
};
export function PaymentMethodsScreen({ group }: { group?: "cards" | "cash" }) {
  const title = group === "cards" ? "카드" : group === "cash" ? "현금" : "카드·현금";
  const router = useRouter(),
    qc = useQueryClient(),
    [open, setOpen] = useState(false),
    [selected, setSelected] = useState<PaymentMethod | null>(null),
    [error, setError] = useState("");
  const { data: workspace, isLoading: workspaceLoading } = useQuery({
      queryKey: ["active-workspace"],
      queryFn: api.getOrCreateWorkspace,
    }),
    workspaceId = workspace?.id ?? "";
  const canEdit = Boolean(workspace && workspace.role !== "VIEWER");
  const { data: allItems = [], isLoading } = useQuery({
    queryKey: ["payment-methods", workspaceId],
    queryFn: () => api.paymentMethods(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const items = allItems.filter(({ type }) => !group ||
    (group === "cards" ? type === "CREDIT_CARD" || type === "CHECK_CARD" : type === "CASH" || type === "BANK_ACCOUNT"));
  async function refresh() {
    await qc.invalidateQueries({ queryKey: ["payment-methods", workspaceId] });
    await qc.invalidateQueries({
      queryKey: ["next-card-payment-balance", workspaceId],
    });
  }
  async function save(value: PaymentMethodPayload) {
    if (!canEdit) return;
    if (selected) await paymentMethodApi.update(selected.id, value);
    else await paymentMethodApi.create(value);
    await refresh();
  }
  async function remove(item: PaymentMethod) {
    if (!canEdit) return;
    if (!confirm(`${item.name} 항목을 삭제할까요?`)) return;
    try {
      await paymentMethodApi.remove(item.id, workspaceId);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "삭제하지 못했습니다.");
    }
  }
  function create() {
    if (!canEdit) return;
    setSelected(null);
    setOpen(true);
  }
  function edit(item: PaymentMethod) {
    if (!canEdit) return;
    setSelected(item);
    setOpen(true);
  }
  return (
    <div className={s.shell}>
      <Sidebar />
      <main>
        <header className="page-heading">
          <div>
            <p>자산 관리</p>
            <h1>{title} 관리</h1>
            <span>
              {workspace?.name}에서 사용하는 {title} 결제수단을 관리하세요.
            </span>
          </div>
          {canEdit && <Button onClick={create}>＋ {title} 추가</Button>}
        </header>
        {error && <p className={s.error}>{error}</p>}
        {!canEdit && !workspaceLoading && (
          <p className={s.notice}>
            조회 권한만 있어 결제수단은 볼 수만 있고 추가·수정·삭제는 할 수 없어요.
          </p>
        )}
        {workspaceLoading || isLoading ? (
          <div className={s.empty}>결제수단을 불러오고 있어요…</div>
        ) : items.length === 0 ? (
          <div className={s.empty}>
            <i>▣</i>
            <b>등록된 {title} 항목이 없습니다.</b>
            <p>자주 사용하는 결제수단을 추가해보세요.</p>
            {canEdit && <Button onClick={create}>첫 {title} 추가</Button>}
          </div>
        ) : (
          <section className={s.grid}>
            {items.map((item) => (
              <article
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() =>
                  router.push(
                    `/transactions?type=SPENDING&paymentMethodId=${encodeURIComponent(item.id)}`,
                  )
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ")
                    router.push(
                      `/transactions?type=SPENDING&paymentMethodId=${encodeURIComponent(item.id)}`,
                    );
                }}
                aria-label={`${item.name} 거래 내역 보기`}
              >
                <div className={`${s.icon} ${s[item.type.toLowerCase()]}`}>
                  {item.type === "CASH" ? "₩" : "▰"}
                </div>
                <div className={s.cardHead}>
                  <span>{labels[item.type]}</span>
                  {canEdit && (
                    <div className={s.actions}>
                      <button
                        type="button"
                        className={s.edit}
                        onClick={(event) => {
                          event.stopPropagation();
                          edit(item);
                        }}
                      >
                        수정
                      </button>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          remove(item);
                        }}
                      >
                        삭제
                      </button>
                    </div>
                  )}
                </div>
                <h2>{item.name}</h2>
                {item.type === "CASH" ? (
                  <p>현금으로 사용한 지출을 기록해요.</p>
                ) : (
                  <dl>
                    <div>
                      <dt>카드사</dt>
                      <dd>{item.cardIssuer || "—"}</dd>
                    </div>
                    <div>
                      <dt>월 실적 목표</dt>
                      <dd>
                        {Number(item.targetPerformance ?? 0).toLocaleString()}원
                      </dd>
                    </div>
                    {item.type === "CREDIT_CARD" && (
                      <>
                        <div>
                          <dt>결제일</dt>
                          <dd>매월 {item.billingDay}일</dd>
                        </div>
                        <div>
                          <dt>연회비</dt>
                          <dd>
                            {Number(item.annualFee ?? 0).toLocaleString()}원
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                )}
                <small>클릭하여 거래 내역 보기</small>
              </article>
            ))}
          </section>
        )}
        <PaymentMethodModal
          key={selected?.id ?? "new"}
          open={open && canEdit}
          group={group}
          item={selected}
          workspaceId={workspaceId}
          onClose={() => setOpen(false)}
          onSave={save}
        />
      </main>
    </div>
  );
}

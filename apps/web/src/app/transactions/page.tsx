"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { TransactionEditor } from "@/components/dashboard/TransactionEditor";
import { Sidebar } from "@/components/layout/Sidebar";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { api } from "@/lib/api";
import {
  dayBounds,
  formatDate,
  monthBounds,
  parseLocalDate,
  toLocalDateString,
  weekBounds,
  yearBounds,
} from "@/lib/date-parser";
import type { Transaction, TransactionType } from "@/lib/types";
import s from "./page.module.scss";

type Filter = "SPENDING" | "BALANCE" | "FIXED" | "VARIABLE" | "INCOME";
type RangeMode = "DAY" | "WEEK" | "MONTH" | "YEAR" | "CUSTOM";

const labels: Record<Filter, string> = {
  SPENDING: "전체 수입·소비",
  BALANCE: "예산",
  FIXED: "정기 지출",
  VARIABLE: "일반 지출",
  INCOME: "수입",
};

const typeLabels: Record<TransactionType, string> = {
  BALANCE: "예산",
  FIXED: "정기 지출",
  VARIABLE: "일반 지출",
  INCOME: "수입",
};

const rangeOptions = [
  { value: "DAY", label: "일간" },
  { value: "WEEK", label: "주간" },
  { value: "MONTH", label: "월간" },
  { value: "YEAR", label: "연간" },
  { value: "CUSTOM", label: "직접 기간" },
];

export default function TransactionsPage() {
  const router = useRouter();
  const today = toLocalDateString();
  const initialMonth = monthBounds();
  const [filter, setFilter] = useState<Filter>("SPENDING");
  const [rangeMode, setRangeMode] = useState<RangeMode>("MONTH");
  const [referenceDate, setReferenceDate] = useState(today);
  const [customFrom, setCustomFrom] = useState(initialMonth.from);
  const [customTo, setCustomTo] = useState(initialMonth.to);
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [selected, setSelected] = useState<Transaction | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const value = params.get("type");
    if (value && value in labels) setFilter(value as Filter);
    setPaymentMethodId(params.get("paymentMethodId") ?? "");
    const month = params.get("month");
    if (month && /^\d{4}-\d{2}$/.test(month)) setReferenceDate(`${month}-01`);
  }, []);

  const range = useMemo(() => {
    const reference = parseLocalDate(referenceDate);
    if (rangeMode === "DAY") return dayBounds(reference);
    if (rangeMode === "WEEK") return weekBounds(reference);
    if (rangeMode === "YEAR") return yearBounds(reference);
    if (rangeMode === "CUSTOM")
      return {
        from: customFrom,
        to: customTo,
        label: `${customFrom} ~ ${customTo}`,
      };
    return monthBounds(reference);
  }, [rangeMode, referenceDate, customFrom, customTo]);

  const validRange = Boolean(range.from && range.to && range.from <= range.to);

  const { data: workspace, isLoading: workspaceLoading } = useQuery({
    queryKey: ["active-workspace"],
    queryFn: api.getOrCreateWorkspace,
  });
  const workspaceId = workspace?.id ?? "";
  useEffect(() => {
    if (workspace?.role === "VIEWER" && filter === "BALANCE")
      changeFilter("SPENDING");
  }, [workspace?.role, filter]);

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["transactions", workspaceId, range.from, range.to],
    queryFn: () =>
      api.transactions(workspaceId, range.from, range.to, true),
    enabled: Boolean(workspaceId && validRange),
  });

  const { data: methods = [] } = useQuery({
    queryKey: ["payment-methods", workspaceId],
    queryFn: () => api.paymentMethods(workspaceId),
    enabled: Boolean(workspaceId),
  });


  const visible = useMemo(
    () =>
      items.filter((item) => {
        const matchesType =
          filter === "SPENDING"
            ? item.type === "FIXED" ||
              item.type === "VARIABLE" ||
              item.type === "INCOME"
            : item.type === filter;
        const matchesPaymentMethod =
          !paymentMethodId || item.paymentMethodId === paymentMethodId;
        return matchesType && matchesPaymentMethod;
      }),
    [items, filter, paymentMethodId],
  );
  const sumAmount = (entries: Transaction[]) =>
    entries.reduce((sum, item) => sum + Number(item.amount), 0);
  const fixedItems = visible.filter((item) => item.type === "FIXED");
  const incomeItems = visible.filter((item) => item.type === "INCOME");
  const regularItems = visible.filter(
    (item) => item.type !== "FIXED" && item.type !== "INCOME",
  );
  const fixedTotal = sumAmount(fixedItems);
  const incomeTotal = sumAmount(incomeItems);
  const regularTotal = sumAmount(regularItems);
  // 전체 수입·소비 보기에서는 소비 합계에 수입을 섞지 않는다.
  const total =
    filter === "SPENDING" ? fixedTotal + regularTotal : sumAmount(visible);

  function changeFilter(next: Filter) {
    setFilter(next);
    const params = new URLSearchParams(window.location.search);
    params.set("type", next);
    router.replace(`/transactions?${params.toString()}`);
  }

  function changePaymentMethod(next: string) {
    setPaymentMethodId(next);
    const params = new URLSearchParams(window.location.search);
    if (next) params.set("paymentMethodId", next);
    else params.delete("paymentMethodId");
    router.replace(`/transactions?${params.toString()}`);
  }

  function transactionTable(entries: Transaction[]) {
    return (
      <div className={s.table}>
        <div className={s.tableHead}>
          <span>날짜</span>
          <span>내역</span>
          <span>유형</span>
          <span>결제 방법</span>
          <span>금액</span>
        </div>
        {entries.map((item) => (
          <article
            key={`${item.id}-${item.date}`}
            role="button"
            tabIndex={0}
            onClick={() => setSelected(item)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") setSelected(item);
            }}
            aria-label={`${item.title} 상세 조회`}
          >
            <time>{formatDate(item.date)}</time>
            <div>
              <b>{item.title}</b>
              <small>{item.type === "BALANCE" ? "예산" : item.category}</small>
            </div>
            <span className={`${s.badge} ${s[item.type.toLowerCase()]}`}>
              {typeLabels[item.type]}
            </span>
            <span className={s.method}>
              {methods.find((method) => method.id === item.paymentMethodId)
                ?.name ?? "—"}
            </span>
            <strong className={item.type === "INCOME" ? s.incomeAmount : undefined}>
              {item.type === "INCOME" ? "+" : ""}
              {Number(item.amount).toLocaleString("ko-KR")}원
            </strong>
          </article>
        ))}
      </div>
    );
  }

  return (
    <div className={s.shell}>
      <Sidebar />
      <main>
        <header className={`${s.header} page-heading`}>
          <div>
            <p>가계 기록</p>
            <h1>{labels[filter]} 목록</h1>
            <p>{range.label}에 등록된 내역을 확인하세요.</p>
          </div>
          <Select
            className={s.filter}
            options={[
              { value: "SPENDING", label: labels.SPENDING },
              ...(workspace?.role === "VIEWER"
                ? []
                : [{ value: "BALANCE", label: labels.BALANCE }]),
              { value: "FIXED", label: labels.FIXED },
              { value: "VARIABLE", label: labels.VARIABLE },
              { value: "INCOME", label: labels.INCOME },
            ]}
            value={filter}
            onValueChange={(value) => changeFilter(value as Filter)}
            tone="light"
            aria-label="거래 목록 종류"
          />
        </header>

        <section className={s.rangePanel}>
          <Select
            className={s.paymentFilter}
            options={[
              { value: "", label: "전체 결제 방법" },
              ...methods.map((method) => ({
                value: method.id,
                label: method.name,
              })),
            ]}
            value={paymentMethodId}
            onValueChange={changePaymentMethod}
            tone="light"
            width={180}
            aria-label="결제 방법별 조회"
          />
          <Select
            className={s.rangeMode}
            options={rangeOptions}
            value={rangeMode}
            onValueChange={(value) => setRangeMode(value as RangeMode)}
            tone="light"
            aria-label="조회 기간 단위"
          />
          <div className={`${s.rangeInputs} ${rangeMode === "CUSTOM" ? s.customRange : ""}`}>
            {rangeMode === "DAY" && (
              <Input
                type="date"
                value={referenceDate}
                onChange={(event) => setReferenceDate(event.target.value)}
                aria-label="조회 날짜"
              />
            )}
            {rangeMode === "WEEK" && (
              <Input
                type="date"
                value={referenceDate}
                onChange={(event) => setReferenceDate(event.target.value)}
                aria-label="조회 주의 기준일"
              />
            )}
            {rangeMode === "MONTH" && (
              <Input
                type="month"
                value={referenceDate.slice(0, 7)}
                onChange={(event) =>
                  setReferenceDate(`${event.target.value}-01`)
                }
                aria-label="조회 월"
              />
            )}
            {rangeMode === "YEAR" && (
              <Input
                className={s.yearInput}
                type="number"
                min={1900}
                max={2100}
                defaultValue={referenceDate.slice(0, 4)}
                onChange={(event) => {
                  const year = event.target.value;
                  if (/^\d{4}$/.test(year)) setReferenceDate(`${year}-01-01`);
                }}
                aria-label="조회 연도"
              />
            )}
            {rangeMode === "CUSTOM" && (
              <>
                <Input
                  type="date"
                  value={customFrom}
                  max={customTo}
                  onChange={(event) => setCustomFrom(event.target.value)}
                  aria-label="조회 시작일"
                />
                <span>부터</span>
                <Input
                  type="date"
                  value={customTo}
                  min={customFrom}
                  onChange={(event) => setCustomTo(event.target.value)}
                  aria-label="조회 종료일"
                />
                <span>까지</span>
              </>
            )}
          </div>
          <strong>{range.label}</strong>
          {!validRange && <small>종료일은 시작일보다 빠를 수 없습니다.</small>}
        </section>

        <section className={s.summary}>
          <span>{filter === "SPENDING" ? "소비 합계" : "합계"}</span>
          <strong>
            {filter === "INCOME" ? "+" : ""}
            {total.toLocaleString("ko-KR")}원
          </strong>
          <small>
            총 {visible.length}건
            {filter === "SPENDING" && incomeItems.length > 0 &&
              ` · 수입 +${incomeTotal.toLocaleString("ko-KR")}원`}
          </small>
        </section>

        {workspaceLoading || isLoading ? (
          <section className={s.card}>
            <div className={s.empty}>내역을 불러오고 있어요…</div>
          </section>
        ) : visible.length === 0 ? (
          <section className={s.card}>
            <div className={s.empty}>
              <b>등록된 내역이 없습니다.</b>
              <p>대시보드 캘린더나 기록 버튼에서 새 내역을 추가해주세요.</p>
              <Link href="/home">대시보드로 돌아가기</Link>
            </div>
          </section>
        ) : (
          <>
            {fixedItems.length > 0 && (
              <section className={s.transactionSection}>
                <div className={s.sectionSummary}>
                  <div>
                    <h2>정기 지출</h2>
                    <small>조회 기간에 발생하는 정기 지출이에요.</small>
                  </div>
                  <strong>{fixedTotal.toLocaleString("ko-KR")}원</strong>
                  <span>{fixedItems.length}건</span>
                </div>
                <div className={s.card}>{transactionTable(fixedItems)}</div>
              </section>
            )}
            {incomeItems.length > 0 &&
              (filter === "SPENDING" || filter === "INCOME") && (
                <section className={s.transactionSection}>
                  <div className={s.sectionSummary}>
                    <div>
                      <h2>수입 내역</h2>
                      <small>조회 기간에 들어온 수입이에요.</small>
                    </div>
                    <strong>+{incomeTotal.toLocaleString("ko-KR")}원</strong>
                    <span>{incomeItems.length}건</span>
                  </div>
                  <div className={s.card}>{transactionTable(incomeItems)}</div>
                </section>
              )}
            {regularItems.length > 0 && (
              <section className={s.transactionSection}>
                <div className={s.sectionSummary}>
                  <div>
                    <h2>
                      {filter === "BALANCE" ? "예산 내역" : "거래 내역"}
                    </h2>
                    <small>조회 기간에 등록된 개별 내역이에요.</small>
                  </div>
                  <strong>{regularTotal.toLocaleString("ko-KR")}원</strong>
                  <span>{regularItems.length}건</span>
                </div>
                <div className={s.card}>{transactionTable(regularItems)}</div>
              </section>
            )}
          </>
        )}
      </main>

      <TransactionEditor
        key={workspaceId}
        workspaceId={workspaceId}
        selected={selected}
        onClose={() => setSelected(null)}
        readOnly={workspace?.role === "VIEWER"}
      />
    </div>
  );
}

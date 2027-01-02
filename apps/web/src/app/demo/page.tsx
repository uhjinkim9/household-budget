"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { CalendarView } from "calendar-mercury-lab";
import { BudgetCalendar } from "@/components/dashboard/BudgetCalendar";
import {
  TransactionModal,
  type TransactionFormValue,
} from "@/components/dashboard/TransactionModal";
import { CategoryPace } from "@/components/reports/CategoryPace";
import { summarizeCardUsage } from "@/lib/card-usage";
import { paceWindow } from "@/lib/category-pace";
import { monthBounds, parseLocalDate, toLocalDateString } from "@/lib/date-parser";
import { createDemoData, type DemoData } from "@/lib/demo";
import { readLargeText, saveLargeText } from "@/lib/text-size";
import type { Transaction, TransactionType } from "@/lib/types";
import s from "./page.module.scss";

const money = (value: number) => `${Math.round(value).toLocaleString("ko-KR")}원`;

export default function DemoPage() {
  const [today, setToday] = useState("");
  const [data, setData] = useState<DemoData | null>(null);
  const [items, setItems] = useState<Transaction[]>([]);
  const [largeText, setLargeText] = useState(false);
  const [view, setView] = useState<CalendarView>("month");
  const [type, setType] = useState<TransactionType | null>(null);
  const [date, setDate] = useState("");
  const [selected, setSelected] = useState<Transaction | null>(null);
  const [copyMode, setCopyMode] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const localToday = toLocalDateString();
    const demo = createDemoData(localToday);
    setToday(localToday);
    setData(demo);
    setItems(demo.currentItems);
    setDate(localToday);
    setLargeText(readLargeText());
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const pace = useMemo(
    () => (today ? paceWindow(today.slice(0, 7), today) : null),
    [today],
  );

  if (!data || !today || !pace) {
    return <main className={s.loading}>체험 화면을 준비하고 있어요…</main>;
  }

  const bounds = monthBounds(parseLocalDate(today));
  const fixed = items
    .filter((item) => item.type === "FIXED")
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const variable = items
    .filter((item) => item.type === "VARIABLE")
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const spent = fixed + variable;
  const remaining = data.budget - spent;
  const cards = data.paymentMethods.filter((method) => method.type.includes("CARD"));
  const cardUsages = summarizeCardUsage(cards, items, bounds.from, bounds.to);
  const paceCurrent = items.filter((item) => item.date.startsWith(pace.month));

  function toggleLargeText() {
    const next = !largeText;
    setLargeText(next);
    saveLargeText(next);
  }

  function start(nextType: TransactionType, nextDate: string) {
    setSelected(null);
    setCopyMode(false);
    setType(nextType);
    setDate(nextDate);
  }

  function closeModal() {
    setType(null);
    setSelected(null);
    setCopyMode(false);
  }

  function showNoteToast() {
    setToast("메모/일기는 로그인 후에 기록할 수 있어요.");
  }

  async function save(
    value: TransactionFormValue,
    options?: { copy: boolean },
  ) {
    const editing = Boolean(selected) && !options?.copy;
    setItems((current) => {
      const id = editing
        ? selected!.id
        : `demo-new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const nextItem: Transaction = {
        id,
        workspaceId: data!.workspaceId,
        paymentMethodId: value.paymentMethodId,
        type: value.type,
        amount: value.amount,
        title: value.title,
        category: value.category,
        memo: value.memo,
        date: value.date,
        balanceMode: value.balanceMode,
        isPerformanceExcluded: value.isPerformanceExcluded,
        rollToBusinessDay:
          value.type === "FIXED" ||
          (value.type === "INCOME" && value.recurrenceRule === "MONTHLY")
            ? value.rollToBusinessDay
            : undefined,
        recurrenceRule:
          value.type === "INCOME"
            ? value.recurrenceRule === "MONTHLY"
              ? "MONTHLY"
              : undefined
            : value.type === "FIXED" ||
                (value.type === "BALANCE" && value.balanceMode === "MONTHLY_RESET")
              ? "MONTHLY"
              : undefined,
        foodItems: value.foodItems?.length ? value.foodItems : undefined,
      };
      return editing
        ? current.map((item) => (item.id === id ? { ...item, ...nextItem } : item))
        : [...current, nextItem];
    });
    setToast(
      editing
        ? "체험 화면에서 수정했어요. 실제로는 저장되지 않아요."
        : "체험 화면에 등록했어요. 실제로는 저장되지 않아요.",
    );
  }

  async function remove() {
    if (!selected) return;
    setItems((current) => current.filter((item) => item.id !== selected.id));
    setToast("체험 화면에서 내역을 지웠어요. 실제로는 저장되지 않아요.");
  }

  return (
    <main className={s.page}>
      <header className={s.topbar}>
        <div className={s.topbarInner}>
          <Link href="/" className={s.brand} aria-label="씀씀이표 홈으로">
            <i aria-hidden="true">M</i>
            <span>씀씀이표</span>
            <em>데모</em>
          </Link>
          <div className={s.topActions}>
            <button
              type="button"
              role="switch"
              aria-checked={largeText}
              className={s.largeToggle}
              onClick={toggleLargeText}
            >
              <span className={s.switch} aria-hidden="true">
                <i />
              </span>
              <span>큰 글자 모드</span>
            </button>
            <Link href="/login" className={s.loginLink}>
              로그인
            </Link>
          </div>
        </div>
      </header>

      <div className={s.banner} role="note">
        <div className={s.bannerInner}>
          <p>
            <b>체험 화면이에요.</b> 입력한 내역은 실제로 저장되지 않아요.
          </p>
          <Link href="/login" className={s.startLink}>
            로그인하고 시작하기
          </Link>
        </div>
      </div>

      <div className={s.inner}>
        <header className={s.heading}>
          <p>로그인 없이 둘러보는 체험 화면</p>
          <h1>{data.workspaceName}</h1>
          <span>큰 글자 모드, 캘린더 지출 등록, 카테고리별 페이스를 직접 눌러 보세요.</span>
        </header>

        <ul className={s.tips} aria-label="체험 포인트">
          <li>
            <b>① 큰 글자 모드</b>
            <span>오른쪽 위 토글로 바로 켜고 꺼요.</span>
          </li>
          <li>
            <b>② 캘린더에서 바로 등록</b>
            <span>날짜를 누르면 지출 등록 창이 열려요.</span>
          </li>
          <li>
            <b>③ 카테고리별 페이스</b>
            <span>아래 리포트에서 접고 펼쳐 보세요.</span>
          </li>
        </ul>

        <section className={s.summary} aria-label="이번 달 요약">
          <article className={s.summaryCard}>
            <div>
              <span>이번 달 예산</span>
              <i className={s.dotBudget} />
            </div>
            <strong>{money(data.budget)}</strong>
            <small>남은 금액 {money(remaining)}</small>
          </article>
          <article className={s.summaryCard}>
            <div>
              <span>이번 달 소비</span>
              <i className={s.dotSpent} />
            </div>
            <strong>{money(spent)}</strong>
            <small>정기 + 일반 지출</small>
          </article>
          <article className={s.summaryCard}>
            <div>
              <span>정기 지출</span>
              <i className={s.dotFixed} />
            </div>
            <strong>{money(fixed)}</strong>
            <small>매월 반복되는 지출</small>
          </article>
          <article className={s.summaryCard}>
            <div>
              <span>일반 지출</span>
              <i className={s.dotVariable} />
            </div>
            <strong>{money(variable)}</strong>
            <small>이번 달 변동 지출</small>
          </article>
        </section>

        <div className={s.sectionTitle}>
          <div>
            <h2>가계 캘린더</h2>
            <p>지출과 예산 흐름을 날짜별로 확인하세요</p>
          </div>
          <span>캘린더의 날짜를 눌러 바로 기록할 수 있어요</span>
        </div>

        <div className={s.content}>
          <BudgetCalendar
            items={items}
            view={view}
            onViewChange={setView}
            onCreate={start}
            onChooseRecord={(nextDate) => start("VARIABLE", nextDate)}
            onSelect={(transaction) => {
              setSelected(transaction);
              setCopyMode(false);
              setType(null);
            }}
            onDuplicate={(transaction, duplicateDate) => {
              setType(null);
              setDate(duplicateDate);
              setSelected({ ...transaction, date: duplicateDate });
              setCopyMode(true);
            }}
            onDuplicateNote={showNoteToast}
            onDeleteNote={showNoteToast}
            onDelete={(transaction) => {
              setItems((current) =>
                current.filter((item) => item.id !== transaction.id),
              );
              setToast("체험 화면에서 내역을 지웠어요. 실제로는 저장되지 않아요.");
            }}
            notes={[]}
            onCreateNote={showNoteToast}
            onSelectNote={showNoteToast}
            disableRemoteHolidays
          />
          <aside>
            <section className={s.sidePanel} aria-labelledby="demo-card-usage">
              <header>
                <h2 id="demo-card-usage">이번 달 카드 사용액</h2>
                <p>이번 달 목표 달성 현황이에요</p>
              </header>
              <div className={s.cardList}>
                {cardUsages.map((card) => (
                  <div className={s.cardRow} key={card.id}>
                    <div className={s.cardIcon} aria-hidden="true">
                      ▰
                    </div>
                    <div className={s.cardInfo}>
                      <div>
                        <b>{card.name}</b>
                        <span>
                          {card.billingDay
                            ? `매월 ${card.billingDay}일 결제`
                            : "체크카드"}
                        </span>
                      </div>
                      <div className={s.track} aria-hidden="true">
                        <i style={{ width: `${card.progress}%` }} />
                      </div>
                      <small>
                        <em>{money(card.used)}</em> / {money(card.target)}
                      </small>
                    </div>
                    <strong>{Math.round(card.progress)}%</strong>
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>

        <div className={s.sectionTitle}>
          <div>
            <h2>지출 리포트</h2>
            <p>전월 같은 기간과 비교해 카테고리별 소비 속도를 확인하세요</p>
          </div>
          <span>카드를 눌러 접고 펼쳐 보세요</span>
        </div>

        <CategoryPace
          currentItems={paceCurrent}
          previousItems={data.previousItems}
          pace={pace}
          colors={data.categoryColors}
          selectedCategory={selectedCategory}
          onSelectCategory={(category) =>
            setSelectedCategory((current) =>
              current === category ? null : category,
            )
          }
        />
      </div>

      <TransactionModal
        workspaceId={data.workspaceId}
        key={`${selected?.id ?? `${type}-${date}`}-${copyMode ? "copy" : "edit"}`}
        type={type}
        date={date}
        transaction={selected}
        methods={data.paymentMethods}
        categories={data.categories}
        onClose={closeModal}
        onSubmit={save}
        onDelete={selected ? remove : undefined}
        initialCopyMode={copyMode}
        localOnly
      />

      {toast && (
        <div className={s.toast} role="status">
          {toast}
        </div>
      )}
    </main>
  );
}

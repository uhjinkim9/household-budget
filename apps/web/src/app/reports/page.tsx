"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { PieChart } from "react-minimal-pie-chart";
import { TransactionEditor } from "@/components/dashboard/TransactionEditor";
import { Sidebar } from "@/components/layout/Sidebar";
import { CategoryPace } from "@/components/reports/CategoryPace";
import { Input } from "@/components/ui/Input";
import { api } from "@/lib/api";
import { paceWindow } from "@/lib/category-pace";
import {
  formatDate,
  monthBounds,
  parseLocalDate,
  toLocalDateString,
} from "@/lib/date-parser";
import s from "./page.module.scss";

const palette = [
  "#28634a",
  "#e49758",
  "#607cb2",
  "#d6a32f",
  "#9b6fb0",
  "#4f9ca5",
  "#c96f6f",
  "#7f9561",
];

const formatMoney = (value: number) => `${value.toLocaleString("ko-KR")}원`;

export default function ReportsPage() {
  const router = useRouter();
  const [month, setMonth] = useState(toLocalDateString().slice(0, 7));
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const { data: workspace, isLoading: workspaceLoading } = useQuery({
    queryKey: ["active-workspace"],
    queryFn: api.getOrCreateWorkspace,
  });
  const workspaceId = workspace?.id ?? "";
  const [target, setTarget] = useState<{ id: string; date: string; workspaceId: string } | null>(null);
  const day = target?.date ?? "";
  const editing = !!target && target.workspaceId === workspaceId && workspace?.role !== "VIEWER";
  const details = useQuery({
    queryKey: ["transactions", workspaceId, day, day],
    queryFn: () => api.transactions(workspaceId, day, day, true),
    enabled: editing,
  });
  const selected = editing
    ? details.data?.find((row) => row.id === target.id && row.date === day) ?? null
    : null;
  const range = useMemo(
    () => monthBounds(parseLocalDate(`${month}-01`)),
    [month],
  );
  const { data, isLoading, isError } = useQuery({
    queryKey: ["category-report", workspace?.id, range.from, range.to],
    queryFn: () => api.categoryReport(workspace!.id, range.from, range.to),
    enabled: Boolean(workspace && workspace.role !== "VIEWER"),
  });
  // 카테고리별 페이스: 이번 달은 1일~오늘, 지난 달은 그 달 전체를 전월 전체와 비교합니다.
  const today = toLocalDateString();
  const pace = useMemo(() => paceWindow(month, today), [month, today]);
  const previousMonthReport = useQuery({
    queryKey: [
      "category-report",
      workspace?.id,
      pace.previous.from,
      pace.previous.to,
    ],
    queryFn: () =>
      api.categoryReport(workspace!.id, pace.previous.from, pace.previous.to),
    enabled: Boolean(workspace && workspace.role !== "VIEWER"),
  });

  useEffect(() => {
    if (workspace?.role === "VIEWER")
      router.replace("/transactions?type=SPENDING");
  }, [router, workspace?.role]);

  const categories = data?.categories ?? [];
  const chartData = categories.map((item, index) => ({
    title: item.category || "미분류",
    value: item.amount,
    color: palette[index % palette.length],
  }));
  // 도넛 차트와 같은 색을 페이스 목록에서도 씁니다.
  const categoryColors = Object.fromEntries(
    categories.map((item, index) => [
      item.category,
      palette[index % palette.length],
    ]),
  );
  const top = categories[0];
  const popularFoodItems = data?.foodItems ?? [];
  const selectedIndex = categories.findIndex(
    (item) => item.category === selectedCategory,
  );
  const activeIndex = focusedIndex ?? (selectedIndex >= 0 ? selectedIndex : null);
  const selectedTransactions = (data?.transactions ?? []).filter(
    (item) => item.category === selectedCategory,
  );

  function moveMonth(offset: number) {
    const date = parseLocalDate(`${month}-01`);
    date.setMonth(date.getMonth() + offset);
    setMonth(toLocalDateString(date).slice(0, 7));
    setFocusedIndex(null);
    setSelectedCategory(null);
  }

  function selectCategory(index: number) {
    const category = categories[index]?.category;
    if (category === undefined) return;
    setSelectedCategory((current) => (current === category ? null : category));
  }

  return (
    <div className={s.shell}>
      <Sidebar />
      <main>
        <header className={`${s.header} page-heading`}>
          <div>
            <p>소비 분석</p>
            <h1>지출 리포트</h1>
            <span>카테고리별 소비 비중을 한눈에 확인하세요.</span>
          </div>
          <div className={s.monthControl}>
            <button
              type="button"
              onClick={() => moveMonth(-1)}
              aria-label="이전 달"
            >
              ‹
            </button>
            <Input
              type="month"
              value={month}
              onChange={(event) => {
                setMonth(event.target.value);
                setFocusedIndex(null);
                setSelectedCategory(null);
              }}
              aria-label="조회 월"
            />
            <button
              type="button"
              onClick={() => moveMonth(1)}
              aria-label="다음 달"
            >
              ›
            </button>
          </div>
        </header>
        <nav className={s.savingsLinks} aria-label="저축 메뉴">
          <Link href="/savings">저축 관리</Link>
        </nav>

        <section className={s.summary}>
          <article>
            <span>이번 달 총지출</span>
            <strong>{formatMoney(data?.total ?? 0)}</strong>
            <small>{range.label} 기준</small>
          </article>
          <article>
            <span>가장 큰 지출</span>
            <strong>{top?.category || "—"}</strong>
            <small>
              {top
                ? `${top.percentage.toFixed(1)}% · ${formatMoney(top.amount)}`
                : "지출 없음"}
            </small>
          </article>
          <article>
            <span>소비 카테고리</span>
            <strong>{categories.length}개</strong>
            <small>지출이 발생한 카테고리</small>
          </article>
        </section>

        {workspaceLoading || isLoading ? (
          <section className={s.empty}>리포트를 만들고 있어요…</section>
        ) : isError ? (
          <section className={s.empty}>
            지출 리포트를 불러오지 못했습니다.
          </section>
        ) : categories.length === 0 ? (
          <section className={s.empty}>
            <i>◔</i>
            <b>{range.label}에는 등록된 지출이 없습니다.</b>
            <p>소비를 등록하면 카테고리별 리포트가 자동으로 생성돼요.</p>
          </section>
        ) : (
          <section className={s.reportCard}>
            <div className={s.chartArea}>
              <div className={s.chart}>
                <PieChart
                  data={chartData}
                  lineWidth={38}
                  paddingAngle={2}
                  rounded
                  animate
                  startAngle={-90}
                  segmentsShift={(index) => (activeIndex === index ? 2 : 0)}
                  onMouseOver={(_, index) => setFocusedIndex(index)}
                  onMouseOut={() => setFocusedIndex(null)}
                  onClick={(_, index) => selectCategory(index)}
                />
                <div className={s.chartCenter}>
                  <span>
                    {activeIndex === null
                      ? "총지출"
                      : chartData[activeIndex].title}
                  </span>
                  <strong>
                    {formatMoney(
                      activeIndex === null
                        ? (data?.total ?? 0)
                        : chartData[activeIndex].value,
                    )}
                  </strong>
                </div>
              </div>
              <p>카테고리를 누르면 해당 지출 내역을 확인할 수 있어요.</p>
            </div>

            <div className={s.categoryList}>
              <div className={s.listHeader}>
                <h2>카테고리별 지출</h2>
                <span>총 {categories.length}개</span>
              </div>
              {categories.map((item, index) => (
                <article
                  key={item.category}
                  className={
                    activeIndex === index
                      ? `${s.focused} ${selectedIndex === index ? s.selected : ""}`
                      : ""
                  }
                  role="button"
                  tabIndex={0}
                  aria-pressed={selectedIndex === index}
                  onClick={() => selectCategory(index)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      selectCategory(index);
                    }
                  }}
                  onMouseEnter={() => setFocusedIndex(index)}
                  onMouseLeave={() => setFocusedIndex(null)}
                >
                  <i
                    style={{ backgroundColor: palette[index % palette.length] }}
                  />
                  <div>
                    <div className={s.categoryHead}>
                      <b>{item.category || "미분류"}</b>
                      <strong>{item.percentage.toFixed(1)}%</strong>
                    </div>
                    <div className={s.track}>
                      <span
                        style={{
                          width: `${item.percentage}%`,
                          backgroundColor: palette[index % palette.length],
                        }}
                      />
                    </div>
                    <small>{formatMoney(item.amount)}</small>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {!workspaceLoading &&
          !isLoading &&
          !isError &&
          data &&
          previousMonthReport.data &&
          !pace.future && (
            <CategoryPace
              currentItems={data.transactions}
              previousItems={previousMonthReport.data.transactions}
              pace={pace}
              colors={categoryColors}
              selectedCategory={selectedCategory}
              onSelectCategory={(category) =>
                setSelectedCategory((current) =>
                  current === category ? null : category,
                )
              }
            />
          )}

        {!workspaceLoading &&
          !isLoading &&
          !isError &&
          selectedCategory !== null && (
            <section className={s.categoryTransactions}>
              <div className={s.detailHeader}>
                <div>
                  <p>카테고리 상세</p>
                  <h2>{selectedCategory || "미분류"} 지출 내역</h2>
                </div>
                <span>
                  {range.label} · 총 {selectedTransactions.length}건
                </span>
              </div>
              {selectedTransactions.length === 0 ? (
                <div className={s.detailEmpty}>해당 지출 내역이 없습니다.</div>
              ) : (
                <div className={s.transactionList}>
                  {selectedTransactions.map((item) => (
                    <button type="button" key={`${item.id}-${item.date}`} onClick={() => setTarget({ id: item.id, date: item.date, workspaceId })}>
                      <time>{formatDate(item.date)}</time>
                      <span>
                        <b>{item.title}</b>
                        <small>
                          {item.type === "FIXED" ? "정기 지출" : "일반 지출"}
                          {item.memo ? ` · ${item.memo}` : ""}
                        </small>
                      </span>
                      <strong>{formatMoney(item.amount)}</strong>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

        {!workspaceLoading &&
          !isLoading &&
          !isError &&
          selectedCategory === "식비" && (
          <section className={s.foodRanking}>
            <div className={s.foodRankingHeader}>
              <div>
                <p>식재료 분석</p>
                <h2>많이 구매한 식재료</h2>
              </div>
              <span>
                {range.label} · 총 {popularFoodItems.length}종
              </span>
            </div>
            {popularFoodItems.length === 0 ? (
              <div className={s.foodRankingEmpty}>
                식비 지출에 식재료를 추가하면 구매 순위를 확인할 수 있어요.
              </div>
            ) : (
              <div className={s.foodRankingList}>
                {popularFoodItems.map((item, index) => (
                  <article key={item.name}>
                    <strong>{index + 1}</strong>
                    <div>
                      <b>{item.name}</b>
                      <small>{item.purchaseCount}회 구매</small>
                    </div>
                    <span>총 {item.quantity.toLocaleString("ko-KR")}개</span>
                    <em>{formatMoney(item.amount)}</em>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
        {editing && !selected && (
          <p role="status">{details.isFetching ? "거래 정보를 불러오고 있어요." : "거래 정보를 불러오지 못했어요. 다시 시도해 주세요."}
            <button type="button" onClick={() => setTarget(null)}>닫기</button>
          </p>
        )}
      </main>
      <TransactionEditor
        key={workspaceId}
        workspaceId={workspaceId}
        selected={selected}
        onClose={() => setTarget(null)}
        readOnly={workspace?.role === "VIEWER"}
      />
    </div>
  );
}

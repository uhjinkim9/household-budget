"use client";

import {
  PACE_STATUS_LABEL,
  formatRate,
  formatSignedWon,
  summarizeCategoryPace,
  type PaceTransaction,
  type PaceWindow,
} from "@/lib/category-pace";
import s from "./CategoryPace.module.scss";

const formatMoney = (value: number) => `${Math.round(value).toLocaleString("ko-KR")}원`;

export function CategoryPace({
  currentItems,
  previousItems,
  pace,
  colors,
  selectedCategory,
  onSelectCategory,
}: {
  currentItems: readonly PaceTransaction[];
  previousItems: readonly PaceTransaction[];
  pace: PaceWindow;
  colors: Record<string, string>;
  selectedCategory: string | null;
  onSelectCategory: (category: string) => void;
}) {
  const report = summarizeCategoryPace(currentItems, previousItems, {
    currentTo: pace.current.to,
    previousTo: pace.previous.to,
  });
  const scale = report.scale || 1;
  const total = report.total;
  const currentName = pace.inProgress ? "이번 달" : `${Number(pace.month.slice(5, 7))}월`;
  const previousName = pace.inProgress
    ? "지난달"
    : `${Number(pace.previousMonth.slice(5, 7))}월`;

  return (
    <section className={s.card}>
      <header className={s.header}>
        <div>
          <p>전월 같은 기간과 비교</p>
          <h2>카테고리별 페이스</h2>
          <span className={s.caption}>{pace.caption}</span>
        </div>
        <small className={s.legend}>
          <i className={s.previousSwatch} /> 회색 막대 ={" "}
          {pace.inProgress ? "지난달 같은 기간" : "전월 전체"}
        </small>
      </header>

      <div className={s.totalRow} data-status={total.status}>
        <div>
          <span>
            {pace.inProgress ? `${pace.current.label} 누적` : `${pace.current.label} 지출`}
          </span>
          <strong>{formatMoney(total.current)}</strong>
        </div>
        <div className={s.totalMeta}>
          <span className={s.badge} data-status={total.status}>
            {PACE_STATUS_LABEL[total.status]}
          </span>
          <small>
            <b>{formatSignedWon(total.delta)}</b> {formatRate(total.rate)}
          </small>
          <small className={s.previousTotal}>
            {pace.previous.label} {formatMoney(total.previous)}
          </small>
        </div>
      </div>

      {report.hasData ? (
        <ul className={s.list}>
          {report.rows.map((row) => (
            <li key={row.category}>
              <button
                type="button"
                className={selectedCategory === row.category ? s.selected : undefined}
                aria-pressed={selectedCategory === row.category}
                onClick={() => onSelectCategory(row.category)}
              >
                <i
                  className={s.dot}
                  style={{ background: colors[row.category] ?? "#b6c1ba" }}
                />
                <div className={s.body}>
                  <div className={s.head}>
                    <b>{row.category || "미분류"}</b>
                    <span className={s.badge} data-status={row.status}>
                      {PACE_STATUS_LABEL[row.status]}
                    </span>
                  </div>
                  <div className={s.track} aria-hidden>
                    <i
                      className={s.previousBar}
                      style={{ width: `${(row.previous / scale) * 100}%` }}
                    />
                    <i
                      className={s.currentBar}
                      style={{
                        width: `${(row.current / scale) * 100}%`,
                        background: colors[row.category] ?? "#b6c1ba",
                      }}
                    />
                  </div>
                  <small className={s.amounts}>
                    {currentName} {formatMoney(row.current)} · {previousName}{" "}
                    {formatMoney(row.previous)}
                  </small>
                </div>
                <div className={s.delta}>
                  <strong>{formatSignedWon(row.delta)}</strong>
                  <small>{formatRate(row.rate)}</small>
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={s.empty}>
          두 기간 모두 지출이 없어 비교할 내용이 없어요.
        </p>
      )}

      <p className={s.note}>
        {pace.inProgress
          ? "이번 달은 오늘까지 쓴 금액으로 비교해요. 남은 기간에 예정된 정기 지출은 아직 더하지 않았어요."
          : "선택한 달 전체를 전월 전체와 비교했어요."}
      </p>
    </section>
  );
}

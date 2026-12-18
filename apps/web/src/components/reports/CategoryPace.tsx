"use client";

import { useEffect, useId, useState } from "react";
import {
  CATEGORY_PACE_EXPANDED_KEY,
  PACE_STATUS_LABEL,
  formatRate,
  formatSignedWon,
  parsePaceExpanded,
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
  const [expanded, setExpanded] = useState(false);
  const titleId = useId();
  const contentId = useId();

  // 접힘을 기본값으로 두고, 전에 펼쳐 둔 적이 있으면 그 선택을 되살립니다.
  useEffect(() => {
    try {
      setExpanded(
        parsePaceExpanded(window.localStorage.getItem(CATEGORY_PACE_EXPANDED_KEY)),
      );
    } catch {
      // 저장소를 읽을 수 없으면 기본값(접힘)을 유지합니다.
    }
  }, []);

  function toggleExpanded() {
    const next = !expanded;
    setExpanded(next);
    try {
      window.localStorage.setItem(CATEGORY_PACE_EXPANDED_KEY, next ? "1" : "0");
    } catch {
      // 저장소를 쓸 수 없어도 이번 화면의 접기/펼치기는 동작합니다.
    }
  }

  const scale = report.scale || 1;
  const total = report.total;
  const currentName = pace.inProgress ? "이번 달" : `${Number(pace.month.slice(5, 7))}월`;
  const previousName = pace.inProgress
    ? "지난달"
    : `${Number(pace.previousMonth.slice(5, 7))}월`;

  return (
    <section className={s.card} aria-labelledby={titleId}>
      <button
        type="button"
        className={s.toggle}
        aria-expanded={expanded}
        aria-controls={contentId}
        onClick={toggleExpanded}
      >
        <span className={s.heading}>
          <span className={s.eyebrow}>전월 같은 기간과 비교</span>
          <span className={s.title} id={titleId}>
            카테고리별 페이스
          </span>
          <span className={s.caption}>{pace.caption}</span>
        </span>
        <span className={s.control}>
          {!expanded && (
            <span className={s.preview}>
              {report.hasData ? (
                <>
                  <span className={s.previewLabel}>
                    {pace.inProgress ? `${currentName} 누적` : `${currentName} 지출`}
                  </span>
                  <strong>{formatMoney(total.current)}</strong>
                  <span className={s.badge} data-status={total.status}>
                    {PACE_STATUS_LABEL[total.status]}
                  </span>
                  <span className={s.previewDelta}>
                    {previousName} 대비 <b>{formatSignedWon(total.delta)}</b>{" "}
                    {formatRate(total.rate)}
                  </span>
                </>
              ) : (
                <span className={s.previewLabel}>비교할 지출이 없어요</span>
              )}
            </span>
          )}
          <span className={s.toggleLabel}>
            {expanded ? "접기" : "펼치기"}
            <span className={s.chevron} aria-hidden="true" />
          </span>
        </span>
      </button>

      <div id={contentId} className={s.content} data-expanded={expanded} inert={!expanded}>
        <div className={s.contentBody}>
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
            <>
              <div className={s.listMeta}>
                <small className={s.legend}>
                  <i className={s.previousSwatch} /> 회색 막대 ={" "}
                  {pace.inProgress ? "지난달 같은 기간" : "전월 전체"}
                </small>
              </div>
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
            </>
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
        </div>
      </div>
    </section>
  );
}

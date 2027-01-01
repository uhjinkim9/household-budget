import Link from "next/link";
import type { PaymentMethod, Transaction } from "@/lib/types";
import { cardUsageHref, summarizeCardUsage } from "@/lib/card-usage";
import s from "./CardPerformance.module.scss";
export function CardPerformance({
  cards,
  items,
  monthFrom,
  monthTo,
  periodName,
}: {
  cards: PaymentMethod[];
  items: Transaction[];
  monthFrom: string;
  monthTo: string;
  /** 위젯 제목에 쓸 기간 이름: "이번 달" 또는 "2026년 12월" */
  periodName: string;
}) {
  const usages = summarizeCardUsage(cards, items, monthFrom, monthTo);
  return (
    <section className={s.panel}>
      <header>
        <div>
          <h2>{periodName} 카드 사용액</h2>
          <p>{periodName} 목표 달성 현황이에요</p>
        </div>
        <Link href="/payment-methods">카드·현금 관리</Link>
      </header>
      <div className={s.list}>
        {usages.map((card) => {
          const { used, target, progress } = card;
          return (
            <Link
              key={card.id}
              className={s.cardRow}
              href={cardUsageHref(card.id, monthFrom)}
              aria-label={`${card.name} ${periodName} 사용 내역 보기`}
            >
              <div className={s.cardIcon}>▰</div>
              <div className={s.info}>
                <div>
                  <b>{card.name}</b>
                  <span>
                    {card.billingDay
                      ? `매월 ${card.billingDay}일 결제`
                      : "체크카드"}
                  </span>
                </div>
                <div className={s.track}>
                  <i style={{ width: `${progress}%` }} />
                </div>
                <small>
                  <em>{used.toLocaleString("ko-KR")}원</em> /{" "}
                  {target.toLocaleString("ko-KR")}원
                </small>
              </div>
              <strong>{Math.round(progress)}%</strong>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

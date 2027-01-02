import type { PaymentMethod, Transaction } from "./types";
import { occurrenceInMonth } from "./recurring-transaction";

export interface CardUsageSummary {
  id: string;
  name: string;
  billingDay: number | null;
  used: number;
  target: number;
  progress: number;
}

/**
 * 해당 기간(from ~ to, 보통 한 달)에 발생하는 지출인지 판단하고,
 * 그 기간의 발생일을 반환합니다.
 * - 매월 반복되는 정기 지출은 원래 등록일이 기간보다 이전이어도
 *   이번 기간에 발생하는 1회만 포함합니다(중복 합산 방지).
 * - 중지일 이후이거나 제외된 회차는 포함하지 않습니다.
 * - 예산(BALANCE)·수입(INCOME) 거래는 카드 사용액에서 제외합니다.
 */
export function occurrenceDateInRange(
  item: Transaction,
  from: string,
  to: string,
) {
  if (item.type === "BALANCE" || item.type === "INCOME") return undefined;
  if (item.recurrenceRule === "MONTHLY") {
    return occurrenceInMonth(item, from);
  }
  return item.date >= from && item.date <= to ? item.date : undefined;
}

/**
 * "이번 달 카드 사용액"을 계산합니다.
 * 반복되는 정기 지출을 포함해 기간 내에 발생하는 지출을 카드별로 한 번씩 합산합니다.
 */
export function summarizeCardUsage(
  cards: PaymentMethod[],
  items: Transaction[],
  from: string,
  to: string,
): CardUsageSummary[] {
  const spentByMethod = new Map<string, number>();
  const counted = new Set<string>();

  for (const item of items) {
    if (item.type === "BALANCE" || item.type === "INCOME" || !item.paymentMethodId) continue;
    // 같은 거래가 원본 행과 펼쳐진 회차로 함께 들어와도 한 번만 합산합니다.
    if (counted.has(item.id)) continue;
    if (!occurrenceDateInRange(item, from, to)) continue;
    counted.add(item.id);
    spentByMethod.set(
      item.paymentMethodId,
      (spentByMethod.get(item.paymentMethodId) ?? 0) + Number(item.amount),
    );
  }

  return cards.map((card) => {
    const used = spentByMethod.get(card.id) ?? 0;
    const target = Number(card.targetPerformance ?? 0);
    return {
      id: card.id,
      name: card.name,
      billingDay: card.billingDay ?? null,
      used,
      target,
      progress: target ? Math.min(100, (used / target) * 100) : 0,
    };
  });
}

/** 해당 카드의 지정한 달 사용 내역을 거래 내역 화면에서 바로 열 수 있는 링크 */
export function cardUsageHref(cardId: string, monthFrom: string) {
  const query = new URLSearchParams({
    type: "SPENDING",
    paymentMethodId: cardId,
    month: monthFrom.slice(0, 7),
  });
  return `/transactions?${query.toString()}`;
}

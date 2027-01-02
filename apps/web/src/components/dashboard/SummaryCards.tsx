import Link from "next/link";
import { monthDisplayName, summaryTransactionsHref } from "@/lib/dashboard-month";
import s from "./SummaryCards.module.scss";

const money = (value: number) => `${value.toLocaleString("ko-KR")}원`;
const signedMoney = (value: number) => {
  if (value > 0) return `+${money(value)}`;
  if (value < 0) return `-${money(Math.abs(value))}`;
  return money(0);
};

export function SummaryCards({
  balance,
  budgetPeriod,
  spent,
  income,
  fixed,
  variable,
  month,
  currentMonth,
  onBalanceClick,
}: {
  balance: number;
  budgetPeriod?: string;
  spent: number;
  /** 선택한 달에 들어온 수입 합계 */
  income: number;
  fixed: number;
  variable: number;
  /** 캘린더에서 보고 있는 달(YYYY-MM). 소비·정기·일반 카드가 이 달을 기준으로 바뀝니다. */
  month: string;
  /** 오늘이 속한 달(YYYY-MM). 라벨을 "이번 달"로 표시할지 정하는 데 씁니다. */
  currentMonth: string;
  onBalanceClick?: () => void;
}) {
  const monthName = monthDisplayName(month, currentMonth);
  const isCurrentMonth = month === currentMonth;
  const net = income - spent;
  const data = [
    {
      label: "현재 예산",
      value: money(balance),
      hint: budgetPeriod ? `예산 주기 · ${budgetPeriod}` : "오늘까지의 지출과 출금 반영",
      tone: "balance",
      type: "BALANCE" as const,
      href: null as string | null,
    },
    {
      label: isCurrentMonth ? "총 수입" : `${monthName} 총 수입`,
      value: money(income),
      hint: "정기 + 일반 수입",
      tone: "income",
      type: "INCOME" as const,
      href: summaryTransactionsHref("INCOME", month),
    },
    {
      label: isCurrentMonth ? "총 지출" : `${monthName} 총 지출`,
      value: money(spent),
      hint: "정기 + 일반 지출",
      tone: "spent",
      type: "SPENDING" as const,
      href: summaryTransactionsHref("SPENDING", month),
    },
    {
      label: isCurrentMonth ? "순수지" : `${monthName} 순수지`,
      value: signedMoney(net),
      hint: "총 수입 − 총 지출",
      tone: "net",
      type: "NET" as const,
      href: null as string | null,
    },
    {
      label: isCurrentMonth ? "정기 지출" : `${monthName} 정기 지출`,
      value: money(fixed),
      hint: "매월 반복되는 지출",
      tone: "fixed",
      type: "FIXED" as const,
      href: summaryTransactionsHref("FIXED", month),
    },
    {
      label: isCurrentMonth ? "일반 지출" : `${monthName} 일반 지출`,
      value: money(variable),
      hint: `${monthName} 변동 지출`,
      tone: "variable",
      type: "VARIABLE" as const,
      href: summaryTransactionsHref("VARIABLE", month),
    },
  ];

  return (
    <section className={s.grid}>
      {data.map((item) => {
        const content = (
          <>
            <div>
              <span>{item.label}</span>
              <i className={s[item.tone]} />
            </div>
            <strong>{item.value}</strong>
            <small>{item.hint}</small>
            <em>
              {item.type === "BALANCE"
                ? "계산 상세 보기 →"
                : item.href
                  ? "목록 보기 →"
                  : "수입 − 지출"}
            </em>
          </>
        );
        if (item.type === "BALANCE")
          return (
            <button
              type="button"
              key={item.label}
              className={`${s.card} ${s.buttonCard}`}
              onClick={onBalanceClick}
            >
              {content}
            </button>
          );
        if (!item.href)
          return (
            <div key={item.label} className={s.card}>
              {content}
            </div>
          );
        return (
          <Link href={item.href} key={item.label} className={s.card}>
            {content}
          </Link>
        );
      })}
    </section>
  );
}

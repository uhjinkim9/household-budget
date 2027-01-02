import Link from "next/link";
import { monthDisplayName, summaryTransactionsHref } from "@/lib/dashboard-month";
import s from "./SummaryCards.module.scss";

const money = (value: number) => `${value.toLocaleString("ko-KR")}원`;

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
  /** 캘린더에서 보고 있는 달(YYYY-MM). 총 수입·총 지출(정기·일반 포함) 카드가 이 달을 기준으로 바뀝니다. */
  month: string;
  /** 오늘이 속한 달(YYYY-MM). 라벨을 "이번 달"로 표시할지 정하는 데 씁니다. */
  currentMonth: string;
  onBalanceClick?: () => void;
}) {
  const monthName = monthDisplayName(month, currentMonth);
  const isCurrentMonth = month === currentMonth;
  const withMonth = (label: string) => (isCurrentMonth ? label : `${monthName} ${label}`);

  return (
    <section className={s.grid}>
      <button
        type="button"
        className={`${s.card} ${s.buttonCard} ${s.budgetCard}`}
        onClick={onBalanceClick}
      >
        <div className={s.head}>
          <span>현재 예산</span>
          <i className={s.balance} />
        </div>
        <strong>{money(balance)}</strong>
        <small>
          {budgetPeriod ? `예산 주기 · ${budgetPeriod}` : "오늘까지의 지출과 출금 반영"}
        </small>
        <em>계산 상세 보기 →</em>
      </button>

      <Link
        href={summaryTransactionsHref("INCOME", month)}
        className={`${s.card} ${s.incomeCard}`}
      >
        <div className={s.head}>
          <span>{withMonth("총 수입")}</span>
          <i className={s.income} />
        </div>
        <strong>{money(income)}</strong>
        <small>정기 + 일반 수입</small>
        <em>목록 보기 →</em>
      </Link>

      <div className={`${s.card} ${s.spendingCard}`}>
        <Link href={summaryTransactionsHref("SPENDING", month)} className={s.spendingMain}>
          <div className={s.head}>
            <span>{withMonth("총 지출")}</span>
            <i className={s.spent} />
          </div>
          <strong>{money(spent)}</strong>
          <small>정기 + 일반 지출</small>
          <em>목록 보기 →</em>
        </Link>
        <div className={s.spendingSplit}>
          <Link href={summaryTransactionsHref("FIXED", month)} className={s.spendingItem}>
            <span className={s.spendingLabel}>
              <i className={s.fixed} />
              정기 지출
            </span>
            <b>{money(fixed)}</b>
            <em>목록 보기 →</em>
          </Link>
          <Link href={summaryTransactionsHref("VARIABLE", month)} className={s.spendingItem}>
            <span className={s.spendingLabel}>
              <i className={s.variable} />
              일반 지출
            </span>
            <b>{money(variable)}</b>
            <em>목록 보기 →</em>
          </Link>
        </div>
      </div>
    </section>
  );
}

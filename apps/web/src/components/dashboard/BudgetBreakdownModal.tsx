import type { DashboardBalance } from "@/lib/api";
import { formatBudgetPeriod, formatDate } from "@/lib/date-parser";
import { Modal } from "../ui/Modal";
import s from "./BudgetBreakdownModal.module.scss";

const money = (value: number) => `${value.toLocaleString("ko-KR")}원`;
const signedMoney = (value: number) =>
  `${value >= 0 ? "+ " : "- "}${money(Math.abs(value))}`;

export function BudgetBreakdownModal({
  open,
  balance,
  asOf,
  onClose,
}: {
  open: boolean;
  balance?: DashboardBalance;
  asOf: string;
  onClose: () => void;
}) {
  if (!balance) return null;
  const { breakdown } = balance;
  const creditCardPrepaid = breakdown.creditCardPrepaid ?? 0;
  const incomeTotal = breakdown.incomeTotal ?? 0;
  const unassignedSpent = breakdown.unassignedSpent ?? 0;
  const immediateSpending = breakdown.spendingByPaymentMethod;
  const methodTypeLabels = {
    CASH: "현금 소비 · 소비일 기준 즉시 차감",
    CHECK_CARD: "체크카드 소비 · 소비일 기준 즉시 차감",
    BANK_ACCOUNT: "계좌이체 소비 · 소비일 기준 즉시 차감",
    UNASSIGNED: "결제 방법 없이 등록된 지출 · 사용일 기준 즉시 반영",
  };

  return (
    <Modal open={open} title="현재 예산 계산 상세" onClose={onClose}>
      <div className={s.content}>
        {balance.budgetPeriod && (
          <p className={s.description}>예산 주기 · {formatBudgetPeriod(balance.budgetPeriod)}</p>
        )}
        <p className={s.description}>
          {formatDate(asOf)}까지 입력된 예산과 결제 내역을 기준으로 계산했어요.
        </p>

        <div className={s.formula}>
          <div>
            <span>사용자 입력 예산</span>
            <strong className={breakdown.budgetInput >= 0 ? s.positive : s.negative}>
              {signedMoney(breakdown.budgetInput)}
            </strong>
            {balance.mode === "MONTHLY_RESET" && breakdown.calculationFrom && (
              <small>
                {formatDate(breakdown.calculationFrom)} 초기 예산 {money(breakdown.resetBase)}
                {breakdown.budgetAdjustments !== 0
                  ? ` · 이후 증감 ${money(breakdown.budgetAdjustments)}`
                  : ""}
              </small>
            )}
          </div>
          {incomeTotal !== 0 && (
            <div>
              <span>들어온 수입</span>
              <strong className={s.positive}>+ {money(incomeTotal)}</strong>
              <small>기간 내 등록된 수입(정기 수입 회차 포함)</small>
            </div>
          )}
          {immediateSpending ? (
            immediateSpending.map((item) => (
              <div key={item.paymentMethodId ?? "unassigned"}>
                <span>{item.name}</span>
                <strong className={s.negative}>- {money(item.amount)}</strong>
                <small>{methodTypeLabels[item.type]}</small>
              </div>
            ))
          ) : (
            <>
              <div>
                <span>체크카드 소비</span>
                <strong className={s.negative}>- {money(breakdown.checkCardSpent)}</strong>
                <small>소비일 기준 즉시 차감</small>
              </div>
              <div>
                <span>결제 방법 미지정 지출</span>
                <strong className={s.negative}>- {money(unassignedSpent)}</strong>
                <small>결제 방법 없이 등록된 지출을 사용일 기준으로 반영</small>
              </div>
            </>
          )}
          <div>
            <span>통장에서 빠진 돈</span>
            <strong className={s.negative}>- {money(creditCardPrepaid)}</strong>
            <small>카드 대금 등으로 통장에서 실제 빠져나간 금액</small>
          </div>
        </div>

        <div className={s.total}>
          <span>현재 예산</span>
          <strong>{money(balance.balance)}</strong>
        </div>

        <p className={s.notice}>
          신용카드 결제일은 참고 정보이며 자동으로 예산을 차감하지 않아요. 실제
          카드 대금은 예산 감소로 직접 등록해주세요.
        </p>
      </div>
    </Modal>
  );
}

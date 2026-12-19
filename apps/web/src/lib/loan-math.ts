import type {Loan} from "./loans-api";
export const percent = (part: number, total: number) =>
    total ? Math.min(100, Math.max(0, (part / total) * 100)) : 0;
export function estimate(loan: Loan, today: string) {
    const {
        remainingBalance: balance,
        principalAmount,
        interestRate,
        repaymentType,
        monthlyPayment,
        maturityDate,
        paymentDay,
    } = loan;
    const line = repaymentType === "CREDIT_LINE";
    const grace = !!loan.graceEndDate && loan.graceEndDate >= today;
    const [y, m, d] = today.split("-").map(Number);
    let days = null, months = null, gap = null;
    if (maturityDate) {
        days = (Date.parse(maturityDate) - Date.parse(today)) / 86400000;
        const [year, month, end] = maturityDate.split("-").map(Number);
        gap = (year - y) * 12 + month - m;
        months = Math.max(0, gap + Number(end > d));
    }
    const rate = interestRate / 1200;
    const interest = Math.round((balance * (interestRate / 100)) / 12);
    const due = Math.min(paymentDay ?? 31, new Date(Date.UTC(y, m, 0)).getUTCDate());
    const installments = gap === null ? null : Math.max(1, gap + Number(d <= due));
    // 월 납입액은 이자를 포함한 총액. 미입력 시 남은 회차 기준으로 추정한다.
    let principal = 0;
    if (gap !== null && gap <= 0) principal = balance;
    else if (!grace) {
        if (monthlyPayment != null)
            principal = Math.max(0, monthlyPayment - interest);
        else if (installments !== null && (
            repaymentType === "EQUAL_PRINCIPAL" ||
            (repaymentType === "EQUAL_PRINCIPAL_AND_INTEREST" && !rate))
        )
            principal = Math.round(balance / installments);
        else if (installments !== null && repaymentType === "EQUAL_PRINCIPAL_AND_INTEREST")
            principal = Math.round(
                (balance * rate) / Math.expm1(installments * Math.log1p(rate)),
            );
    }
    const future = !!loan.startDate && loan.startDate > today;
    return {
        line,
        days,
        months,
        status: !balance
            ? "완납"
            : future
              ? "실행 예정"
              : grace
                ? "거치중"
                : "상환중",
        progress: percent(
            line ? balance : principalAmount - balance,
            principalAmount,
        ),
        interest: future ? 0 : interest,
        payment: future ? 0 : Math.min(balance, principal) + interest,
    };
}
export function summarize(loans: Loan[], today: string) {
    let balance = 0,
        original = 0,
        paid = 0,
        payment = 0;
    for (const loan of loans) {
        const info = estimate(loan, today);
        balance += loan.remainingBalance;
        payment += info.payment;
        if (!info.line) {
            original += loan.principalAmount;
            paid += loan.principalAmount - loan.remainingBalance;
        }
    }
    return {
        balance,
        original,
        paid,
        payment,
        progress: percent(paid, original),
    };
}

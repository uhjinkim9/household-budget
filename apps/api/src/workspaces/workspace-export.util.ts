export const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  FIXED: "정기 지출",
  VARIABLE: "일반 지출",
  BALANCE: "예산",
};

export interface ExportTransactionRow {
  date: string;
  type: string;
  category: string;
  title: string;
  amount: number | string;
  memo: string | null;
}

/**
 * CSV 셀 하나를 따옴표로 감싸고 내부 따옴표를 두 번 반복해 이스케이프한다.
 * 스프레드시트 수식으로 해석될 수 있는 =, +, -, @ 로 시작하는 값은
 * 앞에 작은따옴표를 붙여 수식 인젝션을 막는다.
 */
export function csvCell(value: string | number | null | undefined, guardFormula = true) {
  let text = value === null || value === undefined ? "" : String(value);
  if (guardFormula && /^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildTransactionsCsv(rows: ExportTransactionRow[]) {
  const header = ["날짜", "유형", "카테고리", "내역", "금액", "메모"].join(",");
  const lines = rows.map((row) =>
    [
      csvCell(row.date, false),
      csvCell(TRANSACTION_TYPE_LABELS[row.type] ?? row.type),
      csvCell(row.category),
      csvCell(row.title),
      csvCell(Number(row.amount ?? 0), false),
      csvCell(row.memo ?? ""),
    ].join(","),
  );
  return `\uFEFF${[header, ...lines].join("\r\n")}\r\n`;
}

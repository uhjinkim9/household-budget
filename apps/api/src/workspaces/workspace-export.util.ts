/** `GET /workspaces/:id/export?format=json`이 만드는 내보내기 JSON의 형식 버전. */
export const EXPORT_FORMAT_VERSION = 1;

/** 가져오기 요청 본문의 최대 크기(12MB). 화면에서 고르는 파일 상한(10MB)이 재직렬화로 조금 커져도 받는다. */
export const EXPORT_IMPORT_BODY_LIMIT_BYTES = 12 * 1024 * 1024;

export const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  FIXED: "정기 지출",
  VARIABLE: "일반 지출",
  BALANCE: "예산",
  INCOME: "수입",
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

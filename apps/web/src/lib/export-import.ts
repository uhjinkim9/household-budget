/** `GET /workspaces/:id/export?format=json`이 만드는 가계 데이터 내보내기 파일의 형식 버전. */
export const EXPORT_FORMAT_VERSION = 1;

/** 화면에서 가져오기 파일로 고를 수 있는 최대 크기(10MB). 서버는 12MB까지 받는다. */
export const EXPORT_IMPORT_MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface ExportImportDomainResult {
  added: number;
  skipped: number;
}

export interface ExportImportResults {
  categories: ExportImportDomainResult;
  paymentMethods: ExportImportDomainResult;
  savingsPlans: ExportImportDomainResult;
  loans: ExportImportDomainResult;
  loanPayments: ExportImportDomainResult;
  transactions: ExportImportDomainResult;
  dailyNotes: ExportImportDomainResult;
}

/** `POST /workspaces/:id/import` 결과. 항목별로 새로 추가한 건수와 건너뛴 건수를 돌려준다. */
export interface ExportImportResult {
  formatVersion: number;
  importedAt: string;
  summary: { added: number; skipped: number };
  results: ExportImportResults;
}

/** 결과 요약에 보여 줄 항목과 순서. */
export const EXPORT_IMPORT_DOMAINS: {
  key: keyof ExportImportResults;
  label: string;
}[] = [
  { key: "transactions", label: "거래 내역" },
  { key: "categories", label: "카테고리" },
  { key: "paymentMethods", label: "결제 수단" },
  { key: "savingsPlans", label: "저축" },
  { key: "loans", label: "대출" },
  { key: "loanPayments", label: "대출 상환 기록" },
  { key: "dailyNotes", label: "날짜 메모" },
];

/**
 * API에 보내기 전에 JSON 파싱과 최소한의 형식(formatVersion)을 확인한다.
 * 씀씀이표 내보내기 파일이 아니면 사용자가 읽을 수 있는 안내 문구로 실패한다.
 */
export function parseExportFile(text: string): Record<string, unknown> {
  const normalized = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let parsed: unknown;
  try {
    parsed = JSON.parse(normalized);
  } catch {
    throw new Error(
      "JSON 파일을 읽을 수 없어요. 씀씀이표에서 내보낸 JSON 파일인지 확인해 주세요.",
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(
      "내보내기 파일 형식이 아니에요. 씀씀이표에서 내보낸 JSON 파일을 선택해 주세요.",
    );
  }
  const formatVersion = (parsed as { formatVersion?: unknown }).formatVersion;
  if (typeof formatVersion !== "number") {
    throw new Error(
      "내보내기 파일에 버전 정보가 없어요. 씀씀이표에서 내보낸 JSON 파일인지 확인해 주세요.",
    );
  }
  if (formatVersion !== EXPORT_FORMAT_VERSION) {
    throw new Error(
      `지원하지 않는 내보내기 파일 버전이에요. (버전 ${formatVersion})`,
    );
  }
  return parsed as Record<string, unknown>;
}

/** 결과 전체 요약 문구: `추가 12건 · 건너뜀 3건` */
export function importResultMessage(result: ExportImportResult): string {
  return `추가 ${result.summary.added}건 · 건너뜀 ${result.summary.skipped}건`;
}

/** 항목별 요약 줄. 추가·건너뜀 모두 0인 항목은 표시하지 않는다. */
export function importResultDetails(result: ExportImportResult): string[] {
  const lines: string[] = [];
  for (const { key, label } of EXPORT_IMPORT_DOMAINS) {
    const domain = result.results[key];
    if (!domain || (!domain.added && !domain.skipped)) continue;
    lines.push(
      `${label} 추가 ${domain.added}건` +
        (domain.skipped > 0 ? ` · 건너뜀 ${domain.skipped}건` : ""),
    );
  }
  return lines;
}

/** 가져오기 실패를 사용자에게 보여 줄 문구로 바꾼다. */
export function exportImportErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "데이터를 가져오지 못했어요. 파일을 확인하고 잠시 후 다시 시도해 주세요.";
}

export function formatFileSizeLimit(bytes = EXPORT_IMPORT_MAX_FILE_BYTES): string {
  return `${Math.round(bytes / (1024 * 1024))}MB`;
}

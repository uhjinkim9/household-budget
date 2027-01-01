const assert = require("node:assert/strict");
const test = require("node:test");
const {
  EXPORT_FORMAT_VERSION,
  EXPORT_IMPORT_MAX_FILE_BYTES,
  EXPORT_IMPORT_DOMAINS,
  parseExportFile,
  importResultMessage,
  importResultDetails,
  exportImportErrorMessage,
  formatFileSizeLimit,
} = require("../.test-dist/export-import.js");

const emptyResult = () => ({
  categories: { added: 0, skipped: 0 },
  paymentMethods: { added: 0, skipped: 0 },
  savingsPlans: { added: 0, skipped: 0 },
  loans: { added: 0, skipped: 0 },
  loanPayments: { added: 0, skipped: 0 },
  transactions: { added: 0, skipped: 0 },
  dailyNotes: { added: 0, skipped: 0 },
});

test("내보내기 파일은 JSON과 형식 버전을 확인하고 안내 문구로 거절한다", () => {
  assert.equal(EXPORT_FORMAT_VERSION, 1);
  assert.equal(EXPORT_IMPORT_MAX_FILE_BYTES, 10 * 1024 * 1024);
  assert.equal(formatFileSizeLimit(), "10MB");

  const parsed = parseExportFile(
    JSON.stringify({ formatVersion: 1, workspace: { name: "우리 가계" } }),
  );
  assert.equal(parsed.formatVersion, 1);
  // 엑셀 등에서 저장한 파일 앞의 BOM이 있어도 읽는다.
  assert.equal(
    parseExportFile("\uFEFF" + JSON.stringify({ formatVersion: 1 })).formatVersion,
    1,
  );

  assert.throws(() => parseExportFile("{not json"), /JSON 파일을 읽을 수 없어요/);
  assert.throws(() => parseExportFile("[]"), /내보내기 파일 형식이 아니에요/);
  assert.throws(() => parseExportFile("null"), /내보내기 파일 형식이 아니에요/);
  assert.throws(
    () => parseExportFile(JSON.stringify({ transactions: [] })),
    /버전 정보가 없어요/,
  );
  assert.throws(
    () => parseExportFile(JSON.stringify({ formatVersion: 2 })),
    /지원하지 않는 내보내기 파일 버전이에요. \(버전 2\)/,
  );
});

test("가져오기 결과는 전체 요약과 0건이 아닌 항목별 요약을 보여 준다", () => {
  const result = {
    formatVersion: 1,
    importedAt: "2026-12-30T00:00:00.000Z",
    summary: { added: 14, skipped: 3 },
    results: {
      ...emptyResult(),
      transactions: { added: 5, skipped: 2 },
      categories: { added: 3, skipped: 0 },
      loanPayments: { added: 1, skipped: 1 },
    },
  };
  assert.equal(importResultMessage(result), "추가 14건 · 건너뜀 3건");
  assert.deepEqual(importResultDetails(result), [
    "거래 내역 추가 5건 · 건너뜀 2건",
    "카테고리 추가 3건",
    "대출 상환 기록 추가 1건 · 건너뜀 1건",
  ]);

  // 모든 항목이 0이면 빈 목록이다.
  assert.deepEqual(
    importResultDetails({
      formatVersion: 1,
      importedAt: "2026-12-30T00:00:00.000Z",
      summary: { added: 0, skipped: 0 },
      results: emptyResult(),
    }),
    [],
  );
  // 표시 항목은 모두 결과 키에 있다.
  for (const { key } of EXPORT_IMPORT_DOMAINS) {
    assert.ok(key in emptyResult(), `${key}가 결과 타입에 없습니다`);
  }
});

test("가져오기 오류는 서버·파일 안내 문구를 그대로 보여 주고, 문구가 없으면 기본 안내를 쓴다", () => {
  assert.equal(
    exportImportErrorMessage(new Error("파일이 너무 커요. 10MB 이하의 JSON 파일을 선택해 주세요.")),
    "파일이 너무 커요. 10MB 이하의 JSON 파일을 선택해 주세요.",
  );
  assert.equal(
    exportImportErrorMessage(new Error("   ")),
    "데이터를 가져오지 못했어요. 파일을 확인하고 잠시 후 다시 시도해 주세요.",
  );
  assert.equal(
    exportImportErrorMessage("알 수 없는 오류"),
    "데이터를 가져오지 못했어요. 파일을 확인하고 잠시 후 다시 시도해 주세요.",
  );
});

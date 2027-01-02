import { BadRequestException } from "@nestjs/common";
import { EXPORT_FORMAT_VERSION } from "./workspace-export.util";

/**
 * 가져오기 JSON 한 파일에서 다룰 수 있는 항목 수의 상한.
 * 요청 본문 한도(12MB)와 함께 지나치게 큰 파일이 메모리와 시간을 잡아먹지 않게 막는다.
 */
const LIMITS = {
  categories: 5_000,
  paymentMethods: 1_000,
  savingsPlans: 1_000,
  loans: 500,
  loanPaymentsPerLoan: 2_000,
  transactions: 50_000,
  foodItemsPerTransaction: 200,
  dailyNotes: 10_000,
} as const;

const PAYMENT_METHOD_TYPES = new Set([
  "CREDIT_CARD",
  "CHECK_CARD",
  "BANK_ACCOUNT",
  "CASH",
]);
const TRANSACTION_TYPES = new Set(["FIXED", "VARIABLE", "BALANCE", "INCOME"]);
const APPROVAL_STATUSES = new Set(["APPROVED", "CANCELLED"]);
const BALANCE_MODES = new Set(["CUMULATIVE", "MONTHLY_RESET"]);
const RATE_TYPES = new Set(["FIXED", "VARIABLE"]);
const INTEREST_METHODS = new Set(["SIMPLE", "COMPOUND"]);
const REPAYMENT_TYPES = new Set([
  "EQUAL_PRINCIPAL_AND_INTEREST",
  "EQUAL_PRINCIPAL",
  "BULLET",
  "CREDIT_LINE",
]);

const DATE_PATTERN = /^([12]\d{3})-(\d{2})-(\d{2})$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MAX_MONEY = 9_999_999_999_999; // decimal(15,2)의 정수부 최대치
const DEFAULT_CATEGORY_COLOR = "#43836a";

export interface ImportCategory {
  name: string;
  color: string;
  sortOrder: number | null;
  isActive: boolean;
}

export interface ImportPaymentMethod {
  id: string;
  name: string;
  type: string;
  cardIssuer: string | null;
  billingDay: number | null;
  rollToBusinessDay: boolean;
  targetPerformance: number | null;
  annualFee: number | null;
}

export interface ImportSavingsPlan {
  id: string;
  name: string;
  bank: string;
  monthlyAmount: number;
  transferDay: number;
  rollToBusinessDay: boolean;
  startDate: string;
  termYears: number;
}

export interface ImportLoanPayment {
  date: string;
  principal: number;
  interest: number;
  transactionId: string | null;
}

export interface ImportLoan {
  id: string;
  name: string;
  bank: string;
  owner: string | null;
  principalAmount: number;
  remainingBalance: number;
  interestRate: number;
  rateType: string;
  interestMethod: string;
  repaymentType: string;
  startDate: string | null;
  maturityDate: string | null;
  paymentDay: number | null;
  monthlyPayment: number | null;
  earlyRepaymentFeeRate: number | null;
  memo: string | null;
  graceEndDate: string | null;
  payments: ImportLoanPayment[];
}

export interface ImportFoodItem {
  name: string;
  unitPrice: number;
  quantity: number;
  expirationDate: string | null;
}

export interface ImportTransaction {
  id: string;
  type: string;
  amount: number;
  title: string;
  category: string;
  memo: string | null;
  date: string;
  paymentMethodId: string | null;
  approvalStatus: string;
  recurrenceRule: string | null;
  rollToBusinessDay: boolean;
  recurrenceStopDate: string | null;
  savingsPlanId: string | null;
  recurrenceExceptions: string[];
  balanceMode: string | null;
  isPerformanceExcluded: boolean;
  foodItems: ImportFoodItem[];
}

export interface ImportDailyNote {
  date: string;
  content: string;
}

export interface ImportPayload {
  categories: ImportCategory[];
  paymentMethods: ImportPaymentMethod[];
  savingsPlans: ImportSavingsPlan[];
  loans: ImportLoan[];
  transactions: ImportTransaction[];
  dailyNotes: ImportDailyNote[];
}

/** 내보내기 행과 가져오기 항목이 같은 중복 판정 키를 쓰도록 하는 공통 모양. */
export interface TransactionKeySource {
  type: string;
  amount: number | string;
  title: string;
  category: string;
  memo?: string | null;
  date: string;
  paymentMethodId?: string | null;
  approvalStatus?: string | null;
  recurrenceRule?: string | null;
  rollToBusinessDay?: boolean | null;
  recurrenceStopDate?: string | null;
  savingsPlanId?: string | null;
  recurrenceExceptions?: string[] | null;
  balanceMode?: string | null;
  isPerformanceExcluded?: boolean | null;
  foodItems?: Array<{
    name: string;
    unitPrice: number | string;
    quantity: number;
    expirationDate?: string | null;
  }> | null;
}

function moneyKey(value: number | string): string {
  return Number(value).toFixed(2);
}

/**
 * 거래 한 건의 중복 판정 키. 같은 파일을 다시 가져와도 새 거래가 생기지 않도록
 * 사용자가 입력한 값과 연결된 결제 수단·저축·식재료 품목까지 모두 포함한다.
 * 연결된 결제 수단·저축은 가져올 때 새 ID로 바꾼 뒤 그 ID로 키를 만든다.
 */
export function transactionImportKey(row: TransactionKeySource): string {
  const foodItems = (row.foodItems ?? []).map((item) => [
    item.name.trim(),
    moneyKey(item.unitPrice),
    Number(item.quantity),
    item.expirationDate ?? "",
  ]);
  return JSON.stringify([
    row.date,
    row.type,
    moneyKey(row.amount),
    row.title.trim(),
    row.category.trim(),
    (row.memo ?? "").trim(),
    row.approvalStatus ?? "APPROVED",
    row.recurrenceRule ?? "",
    row.rollToBusinessDay ? "1" : "0",
    row.recurrenceStopDate ?? "",
    row.balanceMode ?? "",
    row.isPerformanceExcluded ? "1" : "0",
    row.paymentMethodId ?? "",
    row.savingsPlanId ?? "",
    [...(row.recurrenceExceptions ?? [])].sort(),
    foodItems,
  ]);
}

export function paymentMethodImportKey(type: string, name: string): string {
  return `${type}|${name.trim()}`;
}

export function savingsPlanImportKey(plan: {
  name: string;
  bank: string;
  monthlyAmount: number | string;
  transferDay: number | string;
  rollToBusinessDay?: boolean | null;
  startDate: string;
  termYears: number | string;
}): string {
  return [
    plan.name.trim(),
    plan.bank.trim(),
    Number(plan.monthlyAmount),
    Number(plan.transferDay),
    plan.rollToBusinessDay ? "1" : "0",
    plan.startDate,
    Number(plan.termYears),
  ].join("|");
}

export function loanImportKey(loan: {
  name: string;
  bank: string;
  principalAmount: number | string;
  startDate?: string | null;
  maturityDate?: string | null;
}): string {
  return [
    loan.name.trim(),
    loan.bank.trim(),
    Number(loan.principalAmount),
    loan.startDate ?? "",
    loan.maturityDate ?? "",
  ].join("|");
}

/* ------------------------------------------------------------------ */
/* 검증 도우미                                                         */
/* ------------------------------------------------------------------ */

function invalid(message: string): never {
  throw new BadRequestException(message);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readArray(
  source: Record<string, unknown>,
  key: string,
  label: string,
  options: { required: boolean; max: number },
): Record<string, unknown>[] {
  const value = source[key];
  if (value === undefined || value === null) {
    if (options.required)
      invalid(`내보내기 파일 형식이 올바르지 않습니다. (${label} 목록이 없습니다.)`);
    return [];
  }
  if (!Array.isArray(value))
    invalid(`내보내기 파일 형식이 올바르지 않습니다. (${label} 목록이 배열이 아닙니다.)`);
  if (value.length > options.max)
    invalid(`${label} 항목이 너무 많습니다. 한 번에 ${options.max.toLocaleString("ko-KR")}개까지 가져올 수 있습니다.`);
  return value.map((item, index) => {
    if (!isPlainObject(item))
      invalid(`${label} ${index + 1}번째 항목의 형식이 올바르지 않습니다.`);
    return item;
  });
}

function readText(
  item: Record<string, unknown>,
  key: string,
  label: string,
  options: { max: number; required?: boolean; trim?: boolean },
): string | null {
  const value = item[key];
  const required = options.required ?? true;
  if (value === undefined || value === null) {
    if (required) invalid(`${label} 값이 비어 있습니다.`);
    return null;
  }
  if (typeof value !== "string") invalid(`${label} 값은 문자열이어야 합니다.`);
  const text = options.trim === false ? value : value.trim();
  if (required && !text) invalid(`${label} 값이 비어 있습니다.`);
  if (text.length > options.max)
    invalid(`${label} 값은 ${options.max}자 이하이어야 합니다.`);
  return text;
}

function readOptionalText(
  item: Record<string, unknown>,
  key: string,
  label: string,
  max: number,
): string | null {
  return readText(item, key, label, { max, required: false });
}

function readId(item: Record<string, unknown>, label: string): string {
  const value = item.id;
  if (typeof value !== "string" || !value.trim() || value.length > 100)
    invalid(`${label} 항목에 id가 없습니다. 씀씀이표에서 내보낸 파일인지 확인해 주세요.`);
  return value.trim();
}

function assertUniqueIds(ids: string[], label: string) {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) invalid(`${label} 목록에 같은 id가 두 번 있습니다.`);
    seen.add(id);
  }
}

function readDate(
  value: unknown,
  label: string,
  required: boolean,
): string | null {
  if (value === undefined || value === null || value === "") {
    if (required) invalid(`${label} 값이 비어 있습니다.`);
    return null;
  }
  if (typeof value !== "string") invalid(`${label} 값은 날짜(YYYY-MM-DD)여야 합니다.`);
  const match = DATE_PATTERN.exec(value);
  if (!match) invalid(`${label} 값은 날짜(YYYY-MM-DD)여야 합니다.`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    invalid(`${label} 날짜가 달력에 없습니다. (${value})`);
  return value;
}

function readBoolean(value: unknown, label: string, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") invalid(`${label} 값은 true 또는 false여야 합니다.`);
  return value;
}

function readInteger(
  value: unknown,
  label: string,
  options: { min: number; max: number; required?: boolean },
): number | null {
  if (value === undefined || value === null) {
    if (options.required ?? true) invalid(`${label} 값이 비어 있습니다.`);
    return null;
  }
  if (typeof value !== "number" || !Number.isInteger(value))
    invalid(`${label} 값은 정수여야 합니다.`);
  if (value < options.min || value > options.max)
    invalid(`${label} 값이 허용 범위(${options.min}~${options.max})를 벗어났습니다.`);
  return value;
}

function readDecimal(
  value: unknown,
  label: string,
  options: { min: number; max: number; required?: boolean },
): number | null {
  if (value === undefined || value === null) {
    if (options.required ?? true) invalid(`${label} 값이 비어 있습니다.`);
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value))
    invalid(`${label} 값은 숫자여야 합니다.`);
  if (value < options.min || value > options.max)
    invalid(`${label} 값이 허용 범위(${options.min}~${options.max})를 벗어났습니다.`);
  const rounded = Math.round(value * 100) / 100;
  if (Math.abs(rounded - value) > 1e-6)
    invalid(`${label} 값은 소수 둘째 자리까지만 입력할 수 있습니다.`);
  return rounded;
}

function readEnum(
  value: unknown,
  label: string,
  allowed: Set<string>,
  fallback?: string,
): string {
  if ((value === undefined || value === null) && fallback !== undefined)
    return fallback;
  if (typeof value !== "string" || !allowed.has(value))
    invalid(`${label} 값이 올바르지 않습니다.`);
  return value;
}

/* ------------------------------------------------------------------ */
/* 도메인별 파싱                                                       */
/* ------------------------------------------------------------------ */

function parseCategories(rows: Record<string, unknown>[]): ImportCategory[] {
  return rows.map((item, index) => {
    const label = `카테고리 ${index + 1}번째 항목`;
    const name = readText(item, "name", `카테고리 이름`, { max: 50 })!;
    const colorValue = item.color;
    const color =
      typeof colorValue === "string" && COLOR_PATTERN.test(colorValue)
        ? colorValue
        : DEFAULT_CATEGORY_COLOR;
    return {
      name,
      color,
      sortOrder: readInteger(item.sortOrder, `${label}의 정렬 순서`, {
        min: 0,
        max: 1_000_000,
        required: false,
      }),
      isActive: readBoolean(item.isActive, `${label}의 사용 여부`, true),
    };
  });
}

function parsePaymentMethods(
  rows: Record<string, unknown>[],
): ImportPaymentMethod[] {
  const items = rows.map((item, index) => {
    const label = `결제 수단 ${index + 1}번째 항목`;
    const id = readId(item, "결제 수단");
    const name = readText(item, "name", `${label}의 이름`, { max: 100 })!;
    const type = readEnum(item.type, `${label}의 유형`, PAYMENT_METHOD_TYPES);
    const isCard = type === "CREDIT_CARD" || type === "CHECK_CARD";
    return {
      id,
      name,
      type,
      cardIssuer: isCard
        ? readOptionalText(item, "cardIssuer", `${label}의 카드사`, 100)
        : null,
      billingDay:
        type === "CREDIT_CARD"
          ? readInteger(item.billingDay, `${label}의 결제일`, {
              min: 1,
              max: 31,
              required: false,
            })
          : null,
      rollToBusinessDay: readBoolean(
        item.rollToBusinessDay,
        `${label}의 영업일 이월`,
        true,
      ),
      targetPerformance: isCard
        ? readDecimal(item.targetPerformance, `${label}의 목표 실적`, {
            min: 0,
            max: MAX_MONEY,
            required: false,
          })
        : null,
      annualFee: type === "CREDIT_CARD"
        ? readDecimal(item.annualFee, `${label}의 연회비`, {
            min: 0,
            max: MAX_MONEY,
            required: false,
          })
        : null,
    };
  });
  assertUniqueIds(items.map((item) => item.id), "결제 수단");
  return items;
}

function parseSavingsPlans(rows: Record<string, unknown>[]): ImportSavingsPlan[] {
  const items = rows.map((item, index) => {
    const label = `저축 ${index + 1}번째 항목`;
    return {
      id: readId(item, "저축"),
      name: readText(item, "name", `${label}의 이름`, { max: 100 })!,
      bank: readText(item, "bank", `${label}의 은행`, { max: 100 })!,
      monthlyAmount: readInteger(item.monthlyAmount, `${label}의 월 납입액`, {
        min: 1,
        max: 2_147_483_647,
      })!,
      transferDay: readInteger(item.transferDay, `${label}의 이체일`, {
        min: 1,
        max: 31,
      })!,
      rollToBusinessDay: readBoolean(
        item.rollToBusinessDay,
        `${label}의 영업일 이월`,
        false,
      ),
      startDate: readDate(item.startDate, `${label}의 시작일`, true)!,
      termYears: readInteger(item.termYears, `${label}의 가입 기간`, {
        min: 1,
        max: 50,
      })!,
    };
  });
  assertUniqueIds(items.map((item) => item.id), "저축");
  return items;
}

function parseLoans(rows: Record<string, unknown>[]): ImportLoan[] {
  const items = rows.map((item, index) => {
    const label = `대출 ${index + 1}번째 항목`;
    const id = readId(item, "대출");
    const principalAmount = readInteger(
      item.principalAmount,
      `${label}의 최초 원금`,
      { min: 1, max: MAX_MONEY },
    )!;
    const remainingBalance = readInteger(
      item.remainingBalance,
      `${label}의 잔액`,
      { min: 0, max: principalAmount },
    )!;
    const startDate = readDate(item.startDate, `${label}의 실행일`, false);
    const maturityDate = readDate(item.maturityDate, `${label}의 만기일`, false);
    if (startDate && maturityDate && startDate > maturityDate)
      invalid(`${label}의 실행일이 만기일보다 늦습니다.`);
    const graceEndDate = readDate(item.graceEndDate, `${label}의 거치 종료일`, false);
    if (graceEndDate && startDate && graceEndDate < startDate)
      invalid(`${label}의 거치 종료일이 실행일보다 빠릅니다.`);
    if (graceEndDate && maturityDate && graceEndDate > maturityDate)
      invalid(`${label}의 거치 종료일이 만기일보다 늦습니다.`);
    const paymentRows = readArray(item, "payments", `${label}의 상환 기록`, {
      required: false,
      max: LIMITS.loanPaymentsPerLoan,
    });
    const payments: ImportLoanPayment[] = paymentRows.map((payment, payIndex) => ({
      date: readDate(
        payment.date,
        `${label}의 상환 기록 ${payIndex + 1}번째 날짜`,
        true,
      )!,
      principal: readInteger(
        payment.principal,
        `${label}의 상환 기록 ${payIndex + 1}번째 원금`,
        { min: 0, max: MAX_MONEY },
      )!,
      interest: readInteger(
        payment.interest,
        `${label}의 상환 기록 ${payIndex + 1}번째 이자`,
        { min: 0, max: MAX_MONEY },
      )!,
      transactionId:
        typeof payment.transactionId === "string" && payment.transactionId.trim()
          ? payment.transactionId.trim()
          : null,
    }));
    return {
      id,
      name: readText(item, "name", `${label}의 이름`, { max: 100 })!,
      bank: readText(item, "bank", `${label}의 은행`, { max: 100 })!,
      owner: readOptionalText(item, "owner", `${label}의 명의`, 50),
      principalAmount,
      remainingBalance,
      interestRate: readDecimal(item.interestRate, `${label}의 연 이자율`, {
        min: 0,
        max: 100,
      })!,
      rateType: readEnum(item.rateType, `${label}의 금리 유형`, RATE_TYPES),
      interestMethod: readEnum(
        item.interestMethod,
        `${label}의 이자 계산 방식`,
        INTEREST_METHODS,
        "SIMPLE",
      ),
      repaymentType: readEnum(
        item.repaymentType,
        `${label}의 상환 방식`,
        REPAYMENT_TYPES,
      ),
      startDate,
      maturityDate,
      paymentDay: readInteger(item.paymentDay, `${label}의 납입일`, {
        min: 1,
        max: 31,
        required: false,
      }),
      monthlyPayment: readInteger(item.monthlyPayment, `${label}의 월 납입액`, {
        min: 0,
        max: MAX_MONEY,
        required: false,
      }),
      earlyRepaymentFeeRate: readDecimal(
        item.earlyRepaymentFeeRate,
        `${label}의 중도상환수수료율`,
        { min: 0, max: 100, required: false },
      ),
      memo: readOptionalText(item, "memo", `${label}의 메모`, 500),
      graceEndDate,
      payments,
    };
  });
  assertUniqueIds(items.map((item) => item.id), "대출");
  return items;
}

function parseTransactions(rows: Record<string, unknown>[]): ImportTransaction[] {
  const items = rows.map((item, index) => {
    const label = `거래 ${index + 1}번째 항목`;
    const id = readId(item, "거래");
    const type = readEnum(item.type, `${label}의 유형`, TRANSACTION_TYPES);
    const amount = readDecimal(item.amount, `${label}의 금액`, {
      min: type === "BALANCE" ? -MAX_MONEY : 0,
      max: MAX_MONEY,
    })!;
    if (type === "INCOME" && amount <= 0) {
      invalid(`${label}의 금액은 0보다 커야 합니다.`);
    }
    const exceptionValues = item.recurrenceExceptions;
    let recurrenceExceptions: string[] = [];
    if (exceptionValues !== undefined && exceptionValues !== null) {
      if (!Array.isArray(exceptionValues) || exceptionValues.length > 1_000)
        invalid(`${label}의 제외된 정기 지출 날짜 목록이 올바르지 않습니다.`);
      recurrenceExceptions = exceptionValues.map((value) => {
        const date = readDate(value, `${label}의 제외된 정기 지출 날짜`, true)!;
        return date;
      });
    }
    const foodRows = readArray(item, "foodItems", `${label}의 식재료 품목`, {
      required: false,
      max: LIMITS.foodItemsPerTransaction,
    });
    const foodItems: ImportFoodItem[] = foodRows.map((food, foodIndex) => ({
      name: readText(food, "name", `${label}의 식재료 ${foodIndex + 1}번째 이름`, {
        max: 100,
      })!,
      unitPrice: readDecimal(
        food.unitPrice,
        `${label}의 식재료 ${foodIndex + 1}번째 단가`,
        { min: 0, max: MAX_MONEY },
      )!,
      quantity: readInteger(
        food.quantity,
        `${label}의 식재료 ${foodIndex + 1}번째 수량`,
        { min: 1, max: 100_000 },
      )!,
      expirationDate: readDate(
        food.expirationDate,
        `${label}의 식재료 ${foodIndex + 1}번째 유통기한`,
        false,
      ),
    }));
    const recurrenceStopDate = readDate(
      item.recurrenceStopDate,
      `${label}의 정기 지출 중지일`,
      false,
    );
    const balanceMode = item.balanceMode;
    return {
      id,
      type,
      amount,
      title: readText(item, "title", `${label}의 내역`, { max: 255 })!,
      category: readText(item, "category", `${label}의 카테고리`, { max: 50 })!,
      memo: readOptionalText(item, "memo", `${label}의 메모`, 500),
      date: readDate(item.date, `${label}의 날짜`, true)!,
      paymentMethodId:
        typeof item.paymentMethodId === "string" && item.paymentMethodId.trim()
          ? item.paymentMethodId.trim()
          : null,
      approvalStatus: readEnum(
        item.approvalStatus,
        `${label}의 승인 상태`,
        APPROVAL_STATUSES,
        "APPROVED",
      ),
      recurrenceRule: readOptionalText(
        item,
        "recurrenceRule",
        `${label}의 반복 규칙`,
        100,
      ),
      rollToBusinessDay: readBoolean(
        item.rollToBusinessDay,
        `${label}의 영업일 이월`,
        false,
      ),
      recurrenceStopDate,
      savingsPlanId:
        type !== "INCOME" &&
        typeof item.savingsPlanId === "string" &&
        item.savingsPlanId.trim()
          ? item.savingsPlanId.trim()
          : null,
      recurrenceExceptions,
      balanceMode:
        balanceMode === undefined || balanceMode === null
          ? null
          : readEnum(balanceMode, `${label}의 예산 계산 방식`, BALANCE_MODES),
      isPerformanceExcluded: readBoolean(
        item.isPerformanceExcluded,
        `${label}의 카드 실적 제외`,
        false,
      ),
      foodItems,
    };
  });
  assertUniqueIds(items.map((item) => item.id), "거래");
  return items;
}

function parseDailyNotes(rows: Record<string, unknown>[]): ImportDailyNote[] {
  return rows.map((item, index) => ({
    date: readDate(item.date, `날짜 메모 ${index + 1}번째 항목의 날짜`, true)!,
    content: readText(item, "content", `날짜 메모 ${index + 1}번째 항목의 내용`, {
      max: 500,
    })!,
  }));
}

/**
 * `POST /workspaces/:id/import`로 받은 본문을 검증하고 가져오기에 필요한 모양으로 바꾼다.
 * 형식이 하나라도 어긋나면 아무것도 저장하지 않고 400(BadRequestException)을 던진다.
 */
export function parseWorkspaceExportPayload(rawPayload: unknown): ImportPayload {
  if (!isPlainObject(rawPayload))
    invalid("내보내기 파일 형식이 올바르지 않습니다. 씀씀이표에서 내보낸 JSON 파일을 선택해 주세요.");

  const formatVersion = rawPayload.formatVersion;
  if (formatVersion === undefined || formatVersion === null)
    invalid("내보내기 파일에 형식 버전이 없습니다. 씀씀이표에서 내보낸 JSON 파일인지 확인해 주세요.");
  if (typeof formatVersion !== "number" || formatVersion !== EXPORT_FORMAT_VERSION)
    invalid(`지원하지 않는 내보내기 파일 버전입니다. (버전 ${String(formatVersion)})`);

  const categories = parseCategories(
    readArray(rawPayload, "categories", "카테고리", {
      required: false,
      max: LIMITS.categories,
    }),
  );
  const paymentMethods = parsePaymentMethods(
    readArray(rawPayload, "payment_methods", "결제 수단", {
      required: true,
      max: LIMITS.paymentMethods,
    }),
  );
  const savingsPlans = parseSavingsPlans(
    readArray(rawPayload, "savings_plans", "저축", {
      required: true,
      max: LIMITS.savingsPlans,
    }),
  );
  const loans = parseLoans(
    readArray(rawPayload, "loans", "대출", {
      required: true,
      max: LIMITS.loans,
    }),
  );
  const transactions = parseTransactions(
    readArray(rawPayload, "transactions", "거래", {
      required: true,
      max: LIMITS.transactions,
    }),
  );
  const dailyNotes = parseDailyNotes(
    readArray(rawPayload, "daily_notes", "날짜 메모", {
      required: false,
      max: LIMITS.dailyNotes,
    }),
  );

  return {
    categories,
    paymentMethods,
    savingsPlans,
    loans,
    transactions,
    dailyNotes,
  };
}

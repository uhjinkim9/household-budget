import type { PaymentMethod, Transaction } from "./types";
import type { WorkspaceCategory } from "./workspace-settings-api";

/**
 * 로그인 없이 체험하는 `/demo` 화면용 더미 데이터.
 * 실제 개인 데이터가 아니며, 화면에서 등록한 내역은 메모리 상태에만 반영됩니다.
 */
export interface DemoData {
  workspaceId: string;
  workspaceName: string;
  month: string;
  previousMonth: string;
  budget: number;
  categories: WorkspaceCategory[];
  paymentMethods: PaymentMethod[];
  categoryColors: Record<string, string>;
  currentItems: Transaction[];
  previousItems: Transaction[];
}

export const DEMO_WORKSPACE_ID = "demo-workspace";
export const DEMO_WORKSPACE_NAME = "우리 가계";
export const DEMO_BUDGET = 3_000_000;

export const DEMO_CATEGORIES: WorkspaceCategory[] = [
  { id: "demo-category-food", workspaceId: DEMO_WORKSPACE_ID, name: "식비", color: "#e49758", sortOrder: 1, isActive: true },
  { id: "demo-category-housing", workspaceId: DEMO_WORKSPACE_ID, name: "주거", color: "#28634a", sortOrder: 2, isActive: true },
  { id: "demo-category-living", workspaceId: DEMO_WORKSPACE_ID, name: "생활", color: "#9b6fb0", sortOrder: 3, isActive: true },
  { id: "demo-category-transport", workspaceId: DEMO_WORKSPACE_ID, name: "교통", color: "#607cb2", sortOrder: 4, isActive: true },
  { id: "demo-category-culture", workspaceId: DEMO_WORKSPACE_ID, name: "문화", color: "#d6a32f", sortOrder: 5, isActive: true },
  { id: "demo-category-telecom", workspaceId: DEMO_WORKSPACE_ID, name: "통신", color: "#4f9ca5", sortOrder: 6, isActive: true },
  { id: "demo-category-health", workspaceId: DEMO_WORKSPACE_ID, name: "의료", color: "#c96f6f", sortOrder: 7, isActive: true },
];

export const DEMO_PAYMENT_METHODS: PaymentMethod[] = [
  {
    id: "demo-card-credit",
    workspaceId: DEMO_WORKSPACE_ID,
    name: "데일리 신용카드",
    type: "CREDIT_CARD",
    billingDay: 14,
    targetPerformance: 600_000,
  },
  {
    id: "demo-card-check",
    workspaceId: DEMO_WORKSPACE_ID,
    name: "생활 체크카드",
    type: "CHECK_CARD",
    billingDay: null,
    targetPerformance: 300_000,
  },
  {
    id: "demo-account-rent",
    workspaceId: DEMO_WORKSPACE_ID,
    name: "월세 통장",
    type: "BANK_ACCOUNT",
    billingDay: null,
    targetPerformance: null,
  },
];

const CREDIT = "demo-card-credit";
const CHECK = "demo-card-check";
const RENT_ACCOUNT = "demo-account-rent";

const pad = (value: number) => String(value).padStart(2, "0");

function lastDayOfMonth(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

/**
 * 오늘 날짜(YYYY-MM-DD)를 기준으로 이번 달·지난달 같은 기간의 데모 거래를 만듭니다.
 * 방문한 날짜가 달 초여도 미래 날짜가 생기지 않도록 오늘 일자로 잘라 맞춥니다.
 */
export function createDemoData(today: string): DemoData {
  const [year, month, day] = today.slice(0, 10).split("-").map(Number);
  const previous = new Date(year, month - 2, 1);
  const previousYear = previous.getFullYear();
  const previousMonth = previous.getMonth() + 1;

  const todayDay = Math.min(Math.max(day, 1), lastDayOfMonth(year, month));
  const previousDay = Math.min(todayDay, lastDayOfMonth(previousYear, previousMonth));

  const monthKey = `${year}-${pad(month)}`;
  const previousMonthKey = `${previousYear}-${pad(previousMonth)}`;
  const onCurrent = (value: number) =>
    `${monthKey}-${pad(Math.min(Math.max(value, 1), todayDay))}`;
  const onPrevious = (value: number) =>
    `${previousMonthKey}-${pad(Math.min(Math.max(value, 1), previousDay))}`;

  let sequence = 0;
  function tx(
    date: string,
    type: Transaction["type"],
    title: string,
    category: string,
    amount: number,
    paymentMethodId?: string,
    extra: Partial<Transaction> = {},
  ): Transaction {
    return {
      id: `demo-tx-${++sequence}`,
      workspaceId: DEMO_WORKSPACE_ID,
      paymentMethodId,
      type,
      amount,
      title,
      category,
      date,
      ...extra,
    };
  }

  const currentItems: Transaction[] = [
    tx(`${monthKey}-01`, "BALANCE", "이번 달 시작 예산", "예산", DEMO_BUDGET),
    // 매월 반복되는 정기 지출
    tx(onCurrent(1), "FIXED", "월세", "주거", 780_000, RENT_ACCOUNT, {
      recurrenceRule: "MONTHLY",
    }),
    tx(onCurrent(2), "FIXED", "통신비", "통신", 55_000, CREDIT, {
      recurrenceRule: "MONTHLY",
    }),
    tx(onCurrent(3), "FIXED", "정기 구독", "문화", 17_000, CREDIT, {
      recurrenceRule: "MONTHLY",
    }),
    // 이번 달 일반 지출
    tx(onCurrent(4), "VARIABLE", "지하철 충전", "교통", 30_000, CHECK),
    tx(onCurrent(6), "VARIABLE", "주말 장보기", "식비", 84_200, CREDIT),
    tx(onCurrent(7), "VARIABLE", "생필품 구매", "생활", 38_900, CREDIT),
    tx(onCurrent(8), "VARIABLE", "영화 관람", "문화", 28_000, CREDIT),
    tx(onCurrent(9), "VARIABLE", "동네 마트", "식비", 46_800, CHECK),
    tx(onCurrent(10), "VARIABLE", "버스 교통카드", "교통", 22_000, CHECK),
    tx(onCurrent(11), "VARIABLE", "점심 식사", "식비", 12_000, CHECK),
    tx(onCurrent(13), "VARIABLE", "겨울옷 구매", "생활", 79_000, CREDIT),
    tx(onCurrent(14), "VARIABLE", "저녁 약속", "식비", 58_000, CREDIT),
    tx(onCurrent(15), "VARIABLE", "책 구매", "문화", 18_900, CREDIT),
    tx(onCurrent(15), "VARIABLE", "세제·휴지", "생활", 27_400, CREDIT),
    tx(onCurrent(16), "VARIABLE", "카페", "식비", 9_600, CHECK),
    tx(onCurrent(17), "VARIABLE", "약국", "의료", 12_000, CHECK),
    tx(onCurrent(18), "VARIABLE", "장보기", "식비", 63_400, CREDIT),
  ];

  // 지난달 같은 기간(1일~같은 일자)에 쓴 금액 — 카테고리별 페이스 비교용
  const previousItems: Transaction[] = [
    tx(onPrevious(1), "FIXED", "월세", "주거", 780_000, RENT_ACCOUNT),
    tx(onPrevious(2), "FIXED", "통신비", "통신", 55_000, CREDIT),
    tx(onPrevious(3), "FIXED", "정기 구독", "문화", 17_000, CREDIT),
    tx(onPrevious(4), "VARIABLE", "지하철 충전", "교통", 38_000, CHECK),
    tx(onPrevious(5), "VARIABLE", "주말 장보기", "식비", 76_500, CREDIT),
    tx(onPrevious(7), "VARIABLE", "생필품 구매", "생활", 31_200, CREDIT),
    tx(onPrevious(8), "VARIABLE", "영화 관람", "문화", 28_000, CREDIT),
    tx(onPrevious(9), "VARIABLE", "동네 마트", "식비", 41_300, CHECK),
    tx(onPrevious(10), "VARIABLE", "버스 교통카드", "교통", 40_000, CHECK),
    tx(onPrevious(11), "VARIABLE", "점심 식사", "식비", 12_000, CHECK),
    tx(onPrevious(13), "VARIABLE", "저녁 약속", "식비", 42_000, CREDIT),
    tx(onPrevious(15), "VARIABLE", "책 구매", "문화", 18_000, CREDIT),
    tx(onPrevious(16), "VARIABLE", "카페", "식비", 8_400, CHECK),
  ];

  return {
    workspaceId: DEMO_WORKSPACE_ID,
    workspaceName: DEMO_WORKSPACE_NAME,
    month: monthKey,
    previousMonth: previousMonthKey,
    budget: DEMO_BUDGET,
    categories: DEMO_CATEGORIES,
    paymentMethods: DEMO_PAYMENT_METHODS,
    categoryColors: Object.fromEntries(
      DEMO_CATEGORIES.map((category) => [category.name, category.color]),
    ),
    currentItems,
    previousItems,
  };
}

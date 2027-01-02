import type { DailyNote, PaymentMethod, RecurrenceDeleteScope, Transaction } from "./types";
import { ACTIVE_WORKSPACE_KEY, request } from "./http";

export interface Workspace {
  id: string;
  name: string;
  createdBy: string;
  createdAt?: string;
  role: "OWNER" | "MEMBER" | "VIEWER";
}

export interface WorkspaceSetup {
  categories: { name: string; color: string }[];
  paymentMethods: Pick<PaymentMethod, "name" | "type">[];
}

export interface Holiday {
  date: string;
  name: string;
}

export interface DashboardBalance {
  balance: number;
  mode: "CUMULATIVE" | "MONTHLY_RESET";
  resetAt: string | null;
  budgetPeriod?: { from: string; nextResetAt: string | null } | null;
  breakdown: {
    budgetInput: number;
    resetBase: number;
    budgetAdjustments: number;
    incomeTotal?: number;
    checkCardSpent: number;
    unassignedSpent?: number;
    spendingByPaymentMethod?: Array<{
      paymentMethodId: string | null;
      name: string;
      type: "CASH" | "CHECK_CARD" | "BANK_ACCOUNT" | "UNASSIGNED";
      amount: number;
    }>;
    creditCardPaid: number;
    creditCardGross?: number;
    creditCardPrepaid?: number;
    calculationFrom: string | null;
  };
}

async function listWorkspaces() {
  return request<Workspace[]>("/workspaces");
}

async function getActiveWorkspace(): Promise<Workspace | null> {
  const list = await listWorkspaces();
  if (!list.length) {
    localStorage.removeItem(ACTIVE_WORKSPACE_KEY);
    return null;
  }
  const stored = localStorage.getItem(ACTIVE_WORKSPACE_KEY);
  const selected = list.find((item) => item.id === stored) ?? list[0];
  localStorage.setItem(ACTIVE_WORKSPACE_KEY, selected.id);
  return selected;
}

async function requireActiveWorkspace(): Promise<Workspace> {
  const workspace = await getActiveWorkspace();
  if (!workspace) {
    window.location.replace("/onboarding/workspace");
    return new Promise(() => {});
  }
  return workspace;
}

export const api = {
  listWorkspaces,
  getActiveWorkspace,
  getOrCreateWorkspace: requireActiveWorkspace,
  setActiveWorkspace: (id: string) =>
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, id),
  workspaceCreationDefaults: () =>
    request<WorkspaceSetup["categories"]>("/workspaces/creation-defaults"),
  createWorkspace: (name: string, setup?: WorkspaceSetup) =>
    request<Workspace>("/workspaces", {
      method: "POST",
      body: JSON.stringify({ name, ...setup }),
    }),
  updateWorkspace: (id: string, name: string) =>
    request<Workspace>(`/workspaces/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),
  deleteWorkspace: (id: string) =>
    request<{ id: string }>(`/workspaces/${id}`, { method: "DELETE" }),
  joinWorkspace: (code: string) =>
    request<Workspace>("/workspaces/join", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  transactions: (
    workspaceId: string,
    from: string,
    to: string,
    expandRecurring = false,
  ) =>
    request<Transaction[]>(
      `/transactions?workspaceId=${workspaceId}&from=${from}&to=${to}${expandRecurring ? "&expandRecurring=true" : ""}`,
    ),
  createTransaction: (body: Omit<Transaction, "id">) =>
    request<Transaction>("/transactions", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateTransaction: (id: string, body: Omit<Transaction, "id">) =>
    request<Transaction>(`/transactions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteTransaction: (id: string, workspaceId: string, scope?: RecurrenceDeleteScope, date?: string) => {
    const query = new URLSearchParams({ workspaceId });
    if (scope) query.set("scope", scope);
    if (date) query.set("date", date);
    return request<{ id: string }>(`/transactions/${id}?${query}`, { method: "DELETE" });
  },
  dashboardBalance: (workspaceId: string, asOf: string) =>
    request<DashboardBalance>(
      `/dashboard/balance?workspaceId=${workspaceId}&asOf=${asOf}`,
    ),
  nextCardPaymentBalance: (workspaceId: string, asOf: string) =>
    request<{ paymentDate: string; balance: number } | null>(
      `/dashboard/next-card-payment-balance?workspaceId=${workspaceId}&asOf=${asOf}`,
    ),
  categoryReport: (workspaceId: string, from: string, to: string) =>
    request<{
      total: number;
      categories: Array<{
        category: string;
        amount: number;
        percentage: number;
      }>;
      transactions: Array<{
        id: string;
        title: string;
        category: string;
        type: "FIXED" | "VARIABLE";
        amount: number;
        date: string;
        memo: string | null;
        paymentMethodId: string | null;
      }>;
      foodItems: Array<{
        name: string;
        quantity: number;
        purchaseCount: number;
        amount: number;
      }>;
    }>(
      `/dashboard/category-report?workspaceId=${workspaceId}&from=${from}&to=${to}`,
    ),
  paymentMethods: (workspaceId: string) =>
    request<PaymentMethod[]>(`/payment-methods?workspaceId=${workspaceId}`),
  holidays: (year: number) => request<Holiday[]>(`/holidays?year=${year}`),
  nextBusinessDay: (date: string) =>
    request<{ date: string }>(`/holidays/next-business-day?date=${encodeURIComponent(date)}`),
  dailyNotes: (workspaceId: string, from: string, to: string) =>
    request<DailyNote[]>(
      `/daily-notes?workspaceId=${workspaceId}&from=${from}&to=${to}`,
    ),
  createDailyNote: (body: {
    workspaceId: string;
    date: string;
    content: string;
  }) =>
    request<DailyNote>("/daily-notes", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateDailyNote: (
    id: string,
    body: { workspaceId: string; date: string; content: string },
  ) =>
    request<DailyNote>(`/daily-notes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteDailyNote: (id: string, workspaceId: string) =>
    request<{ id: string }>(`/daily-notes/${id}?workspaceId=${workspaceId}`, {
      method: "DELETE",
    }),
};

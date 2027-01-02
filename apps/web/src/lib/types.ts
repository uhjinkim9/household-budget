export interface DailyNote {
  id: string;
  workspaceId: string;
  date: string;
  content: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type TransactionType = "FIXED" | "VARIABLE" | "BALANCE" | "INCOME";
export type BalanceMode = "CUMULATIVE" | "MONTHLY_RESET";
export interface TransactionFoodItem {
  id?: string;
  name: string;
  unitPrice: number;
  quantity: number;
  expirationDate?: string | null;
}
export interface Transaction {
  savingsPlanId?: string | null;
  id: string;
  workspaceId: string;
  paymentMethodId?: string;
  type: TransactionType;
  amount: number;
  title: string;
  category: string;
  memo?: string | null;
  date: string;
  recurrenceRule?: string;
  rollToBusinessDay?: boolean;
  recurrenceStopDate?: string | null;
  recurrenceExceptions?: string[];
  seriesDate?: string;
  scheduledOccurrenceDate?: string;
  balanceMode?: BalanceMode | null;
  isPerformanceExcluded?: boolean;
  foodItems?: TransactionFoodItem[];
}
export type RecurrenceDeleteScope = "ONE" | "FUTURE" | "ALL";
export type PaymentMethodType =
  "CREDIT_CARD" | "CHECK_CARD" | "BANK_ACCOUNT" | "CASH";
export interface PaymentMethod {
  id: string;
  workspaceId?: string;
  name: string;
  type: PaymentMethodType;
  cardIssuer?: string | null;
  billingDay?: number | null;
  rollToBusinessDay?: boolean;
  targetPerformance?: number | null;
  annualFee?: number | null;
  createdAt?: string;
}

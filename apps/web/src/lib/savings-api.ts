import { request } from "./http";

export interface SavingsInput {
  name: string;
  bank: string;
  monthlyAmount: number;
  transferDay: number;
  rollToBusinessDay?: boolean;
  startDate: string;
  termYears: number;
}

export interface SavingsPlan extends SavingsInput {
  id: string;
  maturityDate: string;
  nextTransferDate: string | null;
  plannedAmount: string;
  paidAmount: string;
  paymentCount: number;
}

function path(workspaceId: string, id?: string) {
  return `/savings${id ? `/${encodeURIComponent(id)}` : ""}?workspaceId=${encodeURIComponent(workspaceId)}`;
}

export const savingsApi = {
  list: (workspaceId: string) => request<SavingsPlan[]>(path(workspaceId)),
  save: (workspaceId: string, input: SavingsInput, id?: string) =>
    request<{ id: string }>(path(workspaceId, id), {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(input),
    }),
  remove: (workspaceId: string, id: string) =>
    request<{ id: string }>(path(workspaceId, id), { method: "DELETE" }),
};

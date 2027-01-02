"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TransactionModal } from "./TransactionModal";
import { TransactionCreatedToast } from "@/components/ui/TransactionCreatedToast";
import { api } from "@/lib/api";
import { workspaceSettingsApi } from "@/lib/workspace-settings-api";
import { toLocalDateString } from "@/lib/date-parser";
import type { RecurrenceDeleteScope, Transaction } from "@/lib/types";

export function TransactionEditor({ workspaceId, selected, onClose, readOnly }: {
  workspaceId: string;
  selected: Transaction | null;
  onClose: () => void;
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const [createdTransaction, setCreatedTransaction] = useState<Transaction | null>(null);
  const { data: methods = [] } = useQuery({
    queryKey: ["payment-methods", workspaceId],
    queryFn: () => api.paymentMethods(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ["workspace-categories", workspaceId],
    queryFn: () => workspaceSettingsApi.categories(workspaceId),
    enabled: Boolean(workspaceId),
  });

  async function refresh() {
    await Promise.all(
      ["transactions", "category-report", "dashboard-balance", "next-card-payment-balance"].map(
        (key) => queryClient.invalidateQueries({ queryKey: [key, workspaceId] }),
      ),
    );
  }

  async function save(
    value: Omit<Transaction, "id" | "workspaceId">,
    options?: { copy: boolean },
  ) {
    if (!selected || selected.workspaceId !== workspaceId || readOnly) return;
    const body = {
      ...value,
      workspaceId,
      recurrenceRule:
        value.type === "INCOME"
          ? value.recurrenceRule === "MONTHLY"
            ? "MONTHLY"
            : undefined
          : value.type === "FIXED" ||
              (value.type === "BALANCE" && value.balanceMode === "MONTHLY_RESET")
            ? "MONTHLY"
            : undefined,
    };
    if (options?.copy) {
      const created = await api.createTransaction(body);
      setCreatedTransaction(created);
    }
    else await api.updateTransaction(selected.id, body);
    await refresh();
  }

  async function remove(scope?: RecurrenceDeleteScope) {
    if (!selected || selected.workspaceId !== workspaceId || readOnly) return;
    await api.deleteTransaction(selected.id, workspaceId, scope, scope ? selected.date : undefined);
    await refresh();
  }
  async function undoCreatedTransaction() {
    if (!workspaceId || !createdTransaction) return;
    await api.deleteTransaction(createdTransaction.id, workspaceId, "ALL");
    await refresh();
  }

  return (
    <>
      <TransactionModal
        workspaceId={workspaceId}
        key={selected?.id ?? "closed"}
        type={null}
        date={selected?.date ?? toLocalDateString()}
        transaction={selected}
        methods={methods}
        categories={categories}
        onClose={onClose}
        onSubmit={save}
        onDelete={selected ? remove : undefined}
        readOnly={readOnly}
      />
      {createdTransaction && (
        <TransactionCreatedToast
          key={createdTransaction.id}
          transaction={createdTransaction}
          onUndo={undoCreatedTransaction}
          onDismiss={() => setCreatedTransaction(null)}
        />
      )}
    </>
  );
}

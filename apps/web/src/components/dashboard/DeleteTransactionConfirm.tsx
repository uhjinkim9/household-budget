"use client";

import { useState } from "react";
import type { RecurrenceDeleteScope, Transaction } from "@/lib/types";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { ConfirmModal } from "../ui/ConfirmModal";
import { Modal } from "../ui/Modal";
import { Select } from "../ui/Select";
import { FormField } from "../ui/FormField";
import s from "./TransactionModal.module.scss";

export function DeleteTransactionConfirm({ transaction, loading, onClose, onConfirm }: {
  transaction: Transaction;
  loading: boolean;
  onClose: () => void;
  onConfirm: (scope?: RecurrenceDeleteScope) => void | Promise<void>;
}) {
  const [scope, setScope] = useState<RecurrenceDeleteScope>("ONE");
  const [confirmAll, setConfirmAll] = useState(false);
  const [error, setError] = useState("");
  const recurring =
    transaction.recurrenceRule === "MONTHLY" &&
    (transaction.type === "FIXED" || transaction.type === "INCOME");
  if (!recurring) {
    return <ConfirmModal open title="내역 삭제" description={`'${transaction.title}' 내역을 삭제할까요?`}
      confirmLabel="삭제" danger loading={loading} onClose={onClose} onConfirm={() => onConfirm()} />;
  }
  const kindLabel = transaction.type === "INCOME" ? "정기 수입" : "정기 지출";
  return (
    <Modal open title={`${kindLabel} 삭제`} onClose={() => { if (!loading) onClose(); }}>
      <div className={s.form}>
        <p>{transaction.date} · {transaction.title}</p>
        <FormField label="삭제할 범위">
          <Select value={scope} disabled={loading} onChange={(event) => {
            setScope(event.target.value as RecurrenceDeleteScope);
            setConfirmAll(false);
          }}>
            <option value="ONE">선택한 내역만 삭제</option>
            <option value="FUTURE">선택한 내역부터 이후 모두 삭제</option>
            <option value="ALL">이전 내역까지 전체 삭제</option>
          </Select>
        </FormField>
        {scope === "ALL" && (
          <Checkbox checked={confirmAll} disabled={loading} onChange={(event) => setConfirmAll(event.target.checked)}>
            지난달을 포함해 이 {kindLabel}의 모든 내역을 삭제할게요.
          </Checkbox>
        )}
        {error && <p role="alert" className={s.error}>{error}</p>}
        <div className={s.actions}>
          <Button type="button" variant="ghost" disabled={loading} onClick={onClose}>취소</Button>
          <Button type="button" variant="danger" disabled={loading || (scope === "ALL" && !confirmAll)}
            onClick={async () => {
              setError("");
              try { await onConfirm(scope); }
              catch (caught) { setError(caught instanceof Error ? caught.message : "삭제하지 못했어요."); }
            }}>
            {loading ? "삭제 중…" : "삭제"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

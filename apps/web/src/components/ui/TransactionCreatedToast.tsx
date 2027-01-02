"use client";

import { useEffect, useState } from "react";
import type { Transaction } from "@/lib/types";
import s from "./TransactionCreatedToast.module.scss";

export function TransactionCreatedToast({
  transaction,
  onUndo,
  onDismiss,
}: {
  transaction: Transaction;
  onUndo: () => Promise<void>;
  onDismiss: () => void;
}) {
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 4000);
    return () => window.clearTimeout(timer);
  }, [onDismiss, transaction.id]);

  const [, month, day] = transaction.date.split("-").map(Number);
  const amount = Number(transaction.amount).toLocaleString("ko-KR");
  const isIncome = transaction.type === "INCOME";
  const label =
    transaction.type === "BALANCE"
      ? "예산"
      : isIncome
        ? "수입"
        : transaction.category;

  async function undo() {
    setUndoing(true);
    setError("");
    try {
      await onUndo();
      onDismiss();
    } catch {
      setError("되돌리지 못했어요. 잠시 후 다시 시도해주세요.");
      setUndoing(false);
    }
  }

  return (
    <aside className={s.toast} role="status" aria-live="polite">
      <div>
        <b>
          {month}월 {day}일 {label} {isIncome ? "+" : ""}
          {amount}원을 등록했어요.
        </b>
        {error && <small>{error}</small>}
      </div>
      <button type="button" onClick={undo} disabled={undoing}>
        {undoing ? "되돌리는 중…" : "되돌리기"}
      </button>
      <button
        className={s.close}
        type="button"
        onClick={onDismiss}
        aria-label="완료 알림 닫기"
      >
        ×
      </button>
    </aside>
  );
}

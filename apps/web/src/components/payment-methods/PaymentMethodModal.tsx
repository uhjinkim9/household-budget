"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Select } from "@/components/ui/Select";
import type { PaymentMethod, PaymentMethodType } from "@/lib/types";
import type { PaymentMethodPayload } from "@/lib/payment-method-api";
import s from "./PaymentMethodModal.module.scss";

export function PaymentMethodModal({ open, group, item, workspaceId, onClose, onSave }: {
  group?: "cards" | "cash";
  open: boolean;
  item: PaymentMethod | null;
  workspaceId: string;
  onClose: () => void;
  onSave: (value: PaymentMethodPayload) => Promise<void>;
}) {
  const title = group === "cards" ? "카드" : group === "cash" ? "현금" : "카드·현금";
  const [type, setType] = useState<PaymentMethodType>(item?.type ?? (group === "cards" ? "CREDIT_CARD" : "CASH"));
  const [billingDay, setBillingDay] = useState(String(item?.billingDay ?? 14));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const isCard = type === "CHECK_CARD" || type === "CREDIT_CARD";
  const billingDayNumber = Number(billingDay);
  const billingDayInvalid = type === "CREDIT_CARD" && billingDay !== "" &&
    (billingDayNumber < 1 || billingDayNumber > 31);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (billingDayInvalid) {
      setError("결제일을 확인해주세요.");
      return;
    }
    setLoading(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      await onSave({
        workspaceId,
        name: String(data.get("name")),
        type,
        cardIssuer: isCard ? String(data.get("cardIssuer")) : null,
        targetPerformance: isCard ? Number(data.get("targetPerformance") || 0) : null,
        billingDay: type === "CREDIT_CARD" ? billingDayNumber : null,
        rollToBusinessDay: type === "CREDIT_CARD" ? data.has("rollToBusinessDay") : undefined,
        annualFee: type === "CREDIT_CARD" ? Number(data.get("annualFee") || 0) : null,
      });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "저장하지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} compact title={title + (item ? " 수정" : " 추가")} onClose={onClose}>
      <form className={s.form} onSubmit={submit}>
        {error && <p className={s.error}>{error}</p>}
        <FormField label="종류">
          <Select value={type} onChange={(event) => setType(event.target.value as PaymentMethodType)}>
            {group !== "cards" && <option value="CASH">현금</option>}
            {group !== "cards" && <option value="BANK_ACCOUNT">계좌이체</option>}
            {group !== "cash" && <option value="CHECK_CARD">체크카드</option>}
            {group !== "cash" && <option value="CREDIT_CARD">신용카드</option>}
          </Select>
        </FormField>
        <FormField label="표시 이름">
          <Input name="name" defaultValue={item?.name} placeholder={type === "CASH" ? "예: 생활비 현금" : "예: 신한 딥드림"} required autoFocus={Boolean(item)} />
        </FormField>
        {isCard && <>
          <FormField label="카드사">
            <Input name="cardIssuer" defaultValue={item?.cardIssuer ?? ""} list="card-issuers" placeholder="예: 신한카드" required />
            <datalist id="card-issuers">
              <option value="신한카드" /><option value="삼성카드" /><option value="현대카드" />
              <option value="KB국민카드" /><option value="롯데카드" /><option value="하나카드" />
              <option value="우리카드" /><option value="NH농협카드" />
            </datalist>
          </FormField>
          <FormField label="월 실적 목표" hint="카드 혜택을 받기 위한 전월 실적 기준이에요.">
            <MoneyInput name="targetPerformance" defaultValue={item?.targetPerformance ?? 0} required />
          </FormField>
        </>}
        {type === "CREDIT_CARD" && <>
          <div className={s.row}>
            <FormField label="결제일">
              <div>
                <Input name="billingDay" type="number" min="1" max="31" value={billingDay} onChange={(event) => setBillingDay(event.target.value)} aria-invalid={billingDayInvalid} aria-describedby={billingDayInvalid ? "billing-day-error" : undefined} required />
                {billingDayInvalid && <small id="billing-day-error" className={s.fieldError}>결제일은 1 이상 31 이하로만 입력할 수 있어요.</small>}
              </div>
            </FormField>
            <FormField label="연회비">
              <MoneyInput name="annualFee" defaultValue={item?.annualFee ?? 0} required />
            </FormField>
          </div>
          <Checkbox name="rollToBusinessDay" defaultChecked={item?.rollToBusinessDay ?? true}>
            주말·공휴일이면 다음 영업일로 이월
          </Checkbox>
        </>}
        <div className={s.actions}>
          <Button type="button" variant="ghost" onClick={onClose}>취소</Button>
          <Button disabled={loading || billingDayInvalid}>{loading ? "저장 중…" : "저장"}</Button>
        </div>
      </form>
    </Modal>
  );
}

"use client";

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type Workspace, type WorkspaceSetup } from "@/lib/api";
import { Button } from "../ui/Button";
import { FormField } from "../ui/FormField";
import { Input } from "../ui/Input";
import { Modal } from "../ui/Modal";
import { Select } from "../ui/Select";
import s from "./CreateWorkspaceModal.module.scss";

const paymentLabels = {
  CREDIT_CARD: "신용카드",
  CHECK_CARD: "체크카드",
  CASH: "현금",
  BANK_ACCOUNT: "계좌",
};
const steps = ["가계 이름", "카테고리", "카드·현금", "생성 확인"];

export function CreateWorkspaceModal({ onClose, onCreated }: {
  onClose: () => void;
  onCreated: (workspace: Workspace) => void;
}) {
  const defaults = useQuery({
    queryKey: ["workspace-creation-defaults"],
    queryFn: api.workspaceCreationDefaults,
  });
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [editedCategories, setCategories] = useState<WorkspaceSetup["categories"]>();
  const categories = editedCategories ?? defaults.data ?? [];
  const [paymentMethods, setPaymentMethods] = useState<WorkspaceSetup["paymentMethods"]>([
    { name: "현금", type: "CASH" },
    { name: "이체", type: "BANK_ACCOUNT" },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (step === 0 && name.trim().length < 2) {
      setError("가계 이름을 두 글자 이상 입력해주세요.");
      return;
    }
    if (step === 1) {
      const names = categories.map((item) => item.name.trim());
      if (!names.length || names.some((value) => !value) || new Set(names).size !== names.length) {
        setError("카테고리는 하나 이상 필요하며, 이름은 비어 있거나 중복될 수 없어요.");
        return;
      }
    }
    if (step === 2 && paymentMethods.some((item) => !item.name.trim())) {
      setError("결제 수단 이름을 입력하거나 빈 항목을 삭제해주세요.");
      return;
    }
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    setBusy(true);
    try {
      const workspace = await api.createWorkspace(name.trim(), { categories, paymentMethods });
      onCreated(workspace);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "가계를 만들지 못했습니다.");
      setBusy(false);
    }
  }

  return (
    <Modal open title="새 가계 만들기" onClose={() => { if (!busy) onClose(); }}>
      <form className={s.form} onSubmit={advance}>
        <p className={s.step}>{step + 1} / {steps.length} · {steps[step]}</p>
        {step === 0 && (
          <FormField label="가계 이름">
            <Input autoFocus required minLength={2} maxLength={100}
              value={name} onChange={(event) => setName(event.target.value)} />
          </FormField>
        )}
        {step === 1 && (
          <>
            <p>기본 카테고리를 그대로 쓰거나 이름과 색상을 바꿀 수 있어요.</p>
            {defaults.isPending && <p role="status">기본 카테고리를 불러오는 중이에요.</p>}
            {defaults.isError && (
              <Button type="button" variant="ghost" onClick={() => void defaults.refetch()}>
                기본 카테고리 다시 불러오기
              </Button>
            )}
            {categories.map((item, index) => (
              <div className={s.category} key={index}>
                <input type="color" value={item.color} aria-label={`카테고리 ${index + 1} 색상`}
                  onChange={(event) => setCategories(categories.map((row, i) =>
                    i === index ? { ...row, color: event.target.value } : row))} />
                <Input required maxLength={50} value={item.name} aria-label={`카테고리 ${index + 1} 이름`}
                  onChange={(event) => setCategories(categories.map((row, i) =>
                    i === index ? { ...row, name: event.target.value } : row))} />
                <Button type="button" variant="danger" aria-label={`카테고리 ${index + 1} 삭제`}
                  onClick={() => setCategories(categories.filter((_, i) => i !== index))}>삭제</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" disabled={!defaults.isSuccess || categories.length >= 100}
              onClick={() => setCategories([...categories, { name: "", color: "#43836a" }])}>
              ＋ 카테고리 추가
            </Button>
          </>
        )}
        {step === 2 && (
          <>
            <p>지금 추가하거나 가계를 만든 뒤 등록할 수 있어요.</p>
            {paymentMethods.map((item, index) => (
              <div className={s.payment} key={index}>
                <Select value={item.type} aria-label={`결제 수단 ${index + 1} 유형`}
                  onChange={(event) => setPaymentMethods(paymentMethods.map((row, i) =>
                    i === index ? { ...row, type: event.target.value as typeof item.type } : row))}>
                  {Object.entries(paymentLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
                </Select>
                <Input required maxLength={100} value={item.name} aria-label={`결제 수단 ${index + 1} 이름`}
                  onChange={(event) => setPaymentMethods(paymentMethods.map((row, i) =>
                    i === index ? { ...row, name: event.target.value } : row))} />
                <Button type="button" variant="danger" aria-label={`결제 수단 ${index + 1} 삭제`}
                  onClick={() => setPaymentMethods(paymentMethods.filter((_, i) => i !== index))}>삭제</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" disabled={paymentMethods.length >= 100}
              onClick={() => setPaymentMethods([...paymentMethods, { name: "", type: "CASH" }])}>
              ＋ 카드·현금 추가
            </Button>
          </>
        )}
        {step === 3 && (
          <dl className={s.review}>
            <dt>가계 이름</dt><dd>{name.trim()}</dd>
            <dt>카테고리</dt><dd>{categories.map((item) => item.name.trim()).join(", ")}</dd>
            <dt>카드·현금</dt>
            <dd>{paymentMethods.map((item) => `${item.name.trim()} (${paymentLabels[item.type]})`).join(", ") || "추가한 결제 수단 없음"}</dd>
          </dl>
        )}
        {error && <p className={s.error} role="alert">{error}</p>}
        <footer className={s.actions}>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => {
            setError("");
            if (step === 0) onClose();
            else setStep(step - 1);
          }}>{step === 0 ? "취소" : "이전"}</Button>
          <Button type="submit" disabled={busy || (step === 1 && !defaults.isSuccess)}>
            {busy ? "생성 중…" : step === 3 ? "확인하고 가계 생성" : "다음"}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}

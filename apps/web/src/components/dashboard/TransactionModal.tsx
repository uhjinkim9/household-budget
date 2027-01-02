"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { savingsApi } from "@/lib/savings-api";
import { api } from "@/lib/api";
import Link from "next/link";
import type {
  PaymentMethod,
  RecurrenceDeleteScope,
  Transaction,
  TransactionFoodItem,
  TransactionType,
} from "@/lib/types";
import type { WorkspaceCategory } from "@/lib/workspace-settings-api";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { DeleteTransactionConfirm } from "./DeleteTransactionConfirm";
import { FormField } from "../ui/FormField";
import { Input } from "../ui/Input";
import { Modal } from "../ui/Modal";
import { MoneyInput } from "../ui/MoneyInput";
import { Select } from "../ui/Select";
import { Textarea } from "../ui/Textarea";
import s from "./TransactionModal.module.scss";

const labels: Record<TransactionType, string> = {
  BALANCE: "예산",
  FIXED: "정기 지출",
  VARIABLE: "일반 지출",
  INCOME: "수입",
};

/** 수입 등록/수정 시 바로 고를 수 있는 카테고리 프리셋 (직접 입력도 가능) */
export const INCOME_CATEGORY_PRESETS = [
  "급여",
  "부수입",
  "용돈",
  "이자/배당",
  "환급",
  "기타 수입",
];

export interface TransactionFormValue {
  type: TransactionType;
  title: string;
  amount: number;
  category: string;
  memo?: string;
  date: string;
  paymentMethodId?: string;
  rollToBusinessDay?: boolean;
  recurrenceRule?: string;
  savingsPlanId?: string;
  balanceMode?: "CUMULATIVE" | "MONTHLY_RESET";
  isPerformanceExcluded?: boolean;
  foodItems?: TransactionFoodItem[];
}

export function TransactionModal({
  workspaceId,
  type,
  date,
  transaction,
  methods,
  categories,
  onClose,
  onSubmit,
  onDelete,
  readOnly = false,
  initialCopyMode = false,
  localOnly = false,
}: {
  workspaceId: string;
  type: TransactionType | null;
  date: string;
  transaction?: Transaction | null;
  methods: PaymentMethod[];
  categories: WorkspaceCategory[];
  onClose: () => void;
  onSubmit: (
    value: TransactionFormValue,
    options?: { copy: boolean },
  ) => Promise<void>;
  onDelete?: (scope?: RecurrenceDeleteScope) => Promise<void>;
  readOnly?: boolean;
  initialCopyMode?: boolean;
  /** 서버 조회 없이 화면 안에서만 동작할 때 true (데모 화면) */
  localOnly?: boolean;
}) {
  const activeType = transaction?.type ?? type;
  const isIncome = activeType === "INCOME";
  const isSpending = activeType === "FIXED" || activeType === "VARIABLE";
  const focusTitleOnDesktop = useCallback((input: HTMLInputElement | null) => {
    if (
      input &&
      !window.matchMedia("(max-width: 600px), (pointer: coarse)").matches
    ) {
      input.focus({ preventScroll: true });
    }
  }, []);
  const [loading, setLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copying, setCopying] = useState(initialCopyMode);
  const [dateOverride, setDateOverride] = useState<string>();
  const selectedDate =
    dateOverride ??
    (copying
      ? transaction?.date
      : (transaction?.seriesDate ?? transaction?.date)) ??
    date;
  const [rollToBusinessDay, setRollToBusinessDay] = useState(
    transaction?.rollToBusinessDay ?? false,
  );
  const [incomeMonthly, setIncomeMonthly] = useState(
    transaction?.recurrenceRule === "MONTHLY",
  );
  const effectiveDate = useQuery({
    queryKey: ["next-business-day", selectedDate],
    queryFn: () => api.nextBusinessDay(selectedDate),
    enabled:
      !localOnly &&
      (activeType === "FIXED" || (isIncome && incomeMonthly)) &&
      rollToBusinessDay &&
      /^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(selectedDate),
  });
  const [error, setError] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState(
    transaction?.paymentMethodId ?? "",
  );
  const creditCards = methods.filter((method) => method.type === "CREDIT_CARD");
  const existingPrepayment =
    activeType === "BALANCE" &&
    Number(transaction?.amount ?? 0) < 0 &&
    creditCards.some((method) => method.id === transaction?.paymentMethodId);
  const [amount, setAmount] = useState<number | null>(() => {
    if (transaction?.amount == null) return null;
    const value = Math.trunc(Number(transaction.amount));
    if (!Number.isFinite(value)) return null;
    return existingPrepayment ? Math.abs(value) : value;
  });
  const [creditCardPrepayment, setCreditCardPrepayment] =
    useState(existingPrepayment);
  const [prepaymentCardId, setPrepaymentCardId] = useState(
    existingPrepayment ? (transaction?.paymentMethodId ?? "") : "",
  );
  const [amountIsNegative, setAmountIsNegative] = useState(
    activeType === "BALANCE" && Number(transaction?.amount ?? 0) < 0,
  );
  const [category, setCategory] = useState(
    activeType === "BALANCE"
      ? "예산"
      : isIncome
        ? (transaction?.category ?? INCOME_CATEGORY_PRESETS[0])
        : (transaction?.category ?? categories[0]?.name ?? ""),
  );
  const [foodItems, setFoodItems] = useState<TransactionFoodItem[]>(() =>
    (transaction?.foodItems ?? []).map((item) => ({ ...item })),
  );
  const selectedCategory = category || categories[0]?.name || "";
  const [savingsPlanId, setSavingsPlanId] = useState(
    transaction?.savingsPlanId ?? "",
  );
  const savings = useQuery({
    queryKey: ["savings", workspaceId],
    queryFn: () => savingsApi.list(workspaceId),
    enabled: Boolean(
      !localOnly &&
      workspaceId &&
      activeType &&
      activeType !== "BALANCE" &&
      activeType !== "INCOME" &&
      selectedCategory === "저축" &&
      !readOnly,
    ),
  });
  const [showAdditional, setShowAdditional] = useState(
    readOnly ||
    Boolean(
      transaction?.memo ||
      transaction?.savingsPlanId ||
      transaction?.foodItems?.length ||
      transaction?.isPerformanceExcluded ||
      transaction?.balanceMode === "MONTHLY_RESET" ||
      existingPrepayment,
    ),
  );
  const editing = Boolean(transaction) && !copying;
  const incomeCategoryIsCustom = isIncome && !INCOME_CATEGORY_PRESETS.includes(category);
  const categoryOptions =
    activeType === "BALANCE"
      ? ["예산"]
      : isIncome
        ? INCOME_CATEGORY_PRESETS
        : categories.map((category) => category.name);
  if (
    transaction?.category &&
    activeType !== "BALANCE" &&
    !isIncome &&
    !categoryOptions.includes(transaction.category)
  ) {
    categoryOptions.unshift(transaction.category);
  }

  if (!activeType) return null;
  const isBudgetDeduction =
    activeType === "BALANCE" && (creditCardPrepayment || amountIsNegative);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const enteredAmount = Number(form.get("amount"));
    if (creditCardPrepayment && (!prepaymentCardId || enteredAmount === 0)) {
      setLoading(false);
      setError("결제액을 차감할 신용카드와 금액을 확인해주세요.");
      return;
    }
    const income = activeType === "INCOME";
    const spending = activeType === "FIXED" || activeType === "VARIABLE";
    const recurringRollover = activeType === "FIXED" || (income && incomeMonthly);
    try {
      await onSubmit(
        {
          type: activeType!,
          title: String(form.get("title")),
          amount: creditCardPrepayment
            ? -Math.abs(enteredAmount)
            : enteredAmount,
          category:
            activeType === "BALANCE" ? "예산" : String(form.get("category")),
          recurrenceRule: income
            ? incomeMonthly
              ? "MONTHLY"
              : undefined
            : undefined,
          rollToBusinessDay: recurringRollover ? rollToBusinessDay : undefined,
          savingsPlanId:
            spending && selectedCategory === "저축"
              ? savingsPlanId || undefined
              : undefined,
          memo: String(form.get("memo") || "").trim() || undefined,
          date: String(form.get("date")),
          paymentMethodId: creditCardPrepayment
            ? prepaymentCardId
            : spending
              ? String(form.get("paymentMethodId") || "") || undefined
              : undefined,
          balanceMode:
            activeType === "BALANCE"
              ? form.get("monthlyReset")
                ? "MONTHLY_RESET"
                : "CUMULATIVE"
              : undefined,
          isPerformanceExcluded: spending
            ? selectedCategory === "저축"
              ? transaction?.isPerformanceExcluded
              : form.get("isPerformanceExcluded") === "on"
            : undefined,
          foodItems:
            spending && category === "식비"
              ? foodItems
                .filter((item) => item.name.trim())
                .map((item) => ({
                  name: item.name.trim(),
                  unitPrice: Number(item.unitPrice),
                  quantity: Math.trunc(Number(item.quantity)),
                  expirationDate: item.expirationDate || undefined,
                }))
              : [],
        },
        { copy: copying },
      );
      onClose();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "저장하지 못했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function remove(scope?: RecurrenceDeleteScope) {
    if (!onDelete) return;
    setLoading(true);
    setError("");
    try {
      await onDelete(scope);
      setConfirmDelete(false);
      onClose();
    } catch (caught) {
      setConfirmDelete(false);
      setError(
        caught instanceof Error ? caught.message : "삭제하지 못했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Modal
        compact
        open
        title={`${labels[activeType]} ${copying ? "복사 등록" : editing ? "상세/수정" : "등록"}`}
        onClose={onClose}
        size={category === "식비" ? "wide" : "default"}
      >
        <form className={s.form} onSubmit={submit}>
          <FormField
            label={
              activeType === "BALANCE"
                ? "내역 이름"
                : isIncome
                  ? "어디서 들어왔나요?"
                  : "어디에 썼나요?"
            }
          >
            <Input
              name="title"
              lang="ko"
              inputMode="text"
              required
              defaultValue={transaction?.title ?? ""}
              placeholder={
                activeType === "BALANCE"
                  ? "통장 예산"
                  : isIncome
                    ? "예: 1월 급여"
                    : "무엇에 사용했나요?"
              }
              ref={focusTitleOnDesktop}
              disabled={readOnly}
            />
          </FormField>

          <div className={s.row}>
            <FormField
              label={
                activeType === "BALANCE"
                  ? "금액"
                  : isIncome
                    ? "얼마를 받았나요?"
                    : "얼마를 썼나요?"
              }
            >
              <MoneyInput
                name="amount"
                required
                className={isBudgetDeduction ? s.deductionInput : undefined}
                value={amount}
                onValueChange={setAmount}
                allowNegative={
                  activeType === "BALANCE" && !creditCardPrepayment
                }
                onNegativeChange={(negative) =>
                  setAmountIsNegative(creditCardPrepayment || negative)
                }
                placeholder="0"
                disabled={readOnly}
              />
              {isBudgetDeduction && (
                <small className={s.deductionHint}>
                  입력한 금액이 통장에서 빠진 돈으로 반영됩니다.
                </small>
              )}
            </FormField>
            <FormField
              label={
                activeType === "BALANCE"
                  ? "날짜"
                  : isIncome
                    ? "언제 받았나요?"
                    : "언제 썼나요?"
              }
            >
              <Input
                name="date"
                type="date"
                key={copying ? "copy-date" : "edit-date"}
                value={selectedDate}
                onChange={(event) => setDateOverride(event.target.value)}
                required
                disabled={readOnly}
              />
            </FormField>
          </div>

          {activeType === "BALANCE" && (
            <p className={s.notice}>
              월초 시작 예산·예산 조정용이에요. 월급·용돈은 &apos;수입&apos;에
              입력해 주세요.
            </p>
          )}

          {isIncome && (
            <Checkbox
              checked={incomeMonthly}
              disabled={readOnly}
              onChange={(event) => setIncomeMonthly(event.target.checked)}
            >
              매월 반복 (정기 수입)
              <small>월급처럼 매달 같은 날 반복되는 수입이에요.</small>
            </Checkbox>
          )}

          {(activeType === "FIXED" || (isIncome && incomeMonthly)) && (
            <Checkbox
              checked={rollToBusinessDay}
              disabled={readOnly}
              onChange={(event) => setRollToBusinessDay(event.target.checked)}
            >
              주말·공휴일이면 다음 영업일로 이월
              {rollToBusinessDay && effectiveDate.data && (
                <small>
                  이 날짜의 이체 예정일은 {effectiveDate.data.date}이에요.
                </small>
              )}
            </Checkbox>
          )}

          {isIncome && (
            <p className={s.incomeHint}>
              수입은 소비·카드 실적에 잡히지 않아요. 입금받은 계좌는 메모에
              남겨두면 편해요.
            </p>
          )}

          {isSpending && (
            <FormField label="어떻게 결제했나요?">
              <Select
                name="paymentMethodId"
                value={paymentMethodId}
                onChange={(event) => setPaymentMethodId(event.target.value)}
                disabled={readOnly}
              >
                <option value="">선택 안 함</option>
                {methods.map((method) => (
                  <option value={method.id} key={method.id}>
                    {method.name}
                  </option>
                ))}
              </Select>
            </FormField>
          )}

          {isIncome && (
            <FormField label="수입 카테고리">
              <Select
                name={incomeCategoryIsCustom ? undefined : "category"}
                required={!incomeCategoryIsCustom}
                value={incomeCategoryIsCustom ? "__custom" : category}
                onChange={(event) => {
                  const value = event.target.value;
                  setCategory(value === "__custom" ? "" : value);
                }}
                disabled={readOnly}
              >
                {INCOME_CATEGORY_PRESETS.map((preset) => (
                  <option value={preset} key={preset}>
                    {preset}
                  </option>
                ))}
                <option value="__custom">직접 입력</option>
              </Select>
              {incomeCategoryIsCustom && (
                <Input
                  name="category"
                  lang="ko"
                  inputMode="text"
                  required
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  placeholder="예: 중고 거래"
                  disabled={readOnly}
                />
              )}
            </FormField>
          )}

          {activeType !== "BALANCE" && !isIncome && (
            <FormField label="카테고리">
              <Select
                name="category"
                required
                value={category || categoryOptions[0] || ""}
                onChange={(event) => {
                  setCategory(event.target.value);
                  if (event.target.value === "저축") {
                    setShowAdditional(true);
                    const transfer = methods.find(
                      (method) =>
                        method.type === "BANK_ACCOUNT" &&
                        method.name === "이체",
                    );
                    if (transfer) setPaymentMethodId(transfer.id);
                  }
                }}
                disabled={readOnly}
              >
                {categoryOptions.length === 0 && (
                  <option value="">환경설정에서 카테고리를 추가해주세요</option>
                )}
                {categoryOptions.map((category) => (
                  <option value={category} key={category}>
                    {category}
                  </option>
                ))}
              </Select>
            </FormField>
          )}

          {activeType !== "BALANCE" && !readOnly && (
            <button
              className={s.additionalToggle}
              type="button"
              aria-expanded={showAdditional}
              aria-controls="transaction-additional-fields"
              onClick={() => setShowAdditional((current) => !current)}
            >
              <span>
                <b>추가 정보 입력</b>
                <small>
                  {isIncome
                    ? "메모"
                    : selectedCategory === "저축"
                      ? "저축 연결, 메모"
                      : "식재료, 메모, 카드 실적 제외"}
                </small>
              </span>
              <i aria-hidden="true">⌄</i>
            </button>
          )}

          {activeType !== "BALANCE" && (
            <div
              id="transaction-additional-fields"
              className={s.additionalFields}
              hidden={!showAdditional}
            >
              {!isIncome && selectedCategory === "저축" && !readOnly && (
                <FormField
                  label="어떤 저축에 납입했나요?"
                  hint="선택한 저축의 납입액에 반영돼요."
                >
                  <Select
                    value={savingsPlanId}
                    onChange={(event) => {
                      const id = event.target.value;
                      setSavingsPlanId(id);
                      const plan = savings.data?.find((item) => item.id === id);
                      if (plan) {
                        setAmount(plan.monthlyAmount);
                        if (activeType === "FIXED") {
                          setRollToBusinessDay(plan.rollToBusinessDay ?? false);
                        }
                      }
                    }}
                  >
                    <option value="">연결 안 함</option>
                    {transaction?.savingsPlanId &&
                      !savings.data?.some(
                        (plan) => plan.id === transaction.savingsPlanId,
                      ) && (
                        <option value={transaction.savingsPlanId}>
                          현재 연결 유지
                        </option>
                      )}
                    {savings.data?.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.name} · {plan.bank}
                      </option>
                    ))}
                  </Select>
                  {savings.isError && (
                    <small role="alert">저축 목록을 불러오지 못했어요.</small>
                  )}
                  {savings.data?.length === 0 && (
                    <Link href="/savings">저축 관리 열기</Link>
                  )}
                </FormField>
              )}
              {!isIncome && category === "식비" && (
                <section className={s.foodItems}>
                  <div className={s.foodItemsHeader}>
                    <div>
                      <b>식재료 정보</b>
                      <small>구매한 식재료와 유통기한을 기록해보세요.</small>
                    </div>
                    {!readOnly && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() =>
                          setFoodItems((current) => [
                            ...current,
                            {
                              name: "",
                              unitPrice: 0,
                              quantity: 1,
                              expirationDate: "",
                            },
                          ])
                        }
                      >
                        + 식재료 정보 추가
                      </Button>
                    )}
                  </div>
                  {foodItems.map((item, index) => (
                    <div className={s.foodItemRow} key={item.id ?? index}>
                      <Input
                        lang="ko"
                        inputMode="text"
                        value={item.name}
                        onChange={(event) =>
                          updateFoodItem(index, { name: event.target.value })
                        }
                        placeholder="식재료명"
                        aria-label="식재료명"
                        required
                        disabled={readOnly}
                      />
                      <MoneyInput
                        name={`foodItemUnitPrice-${index}`}
                        value={Number(item.unitPrice)}
                        onValueChange={(value) =>
                          updateFoodItem(index, { unitPrice: value ?? 0 })
                        }
                        placeholder="단가"
                        aria-label="단가"
                        required
                        disabled={readOnly}
                      />
                      <Input
                        type="number"
                        min="1"
                        step="1"
                        value={item.quantity}
                        onChange={(event) =>
                          updateFoodItem(index, {
                            quantity: Math.trunc(Number(event.target.value)),
                          })
                        }
                        placeholder="수량"
                        aria-label="수량"
                        required
                        disabled={readOnly}
                      />
                      <Input
                        type="date"
                        value={item.expirationDate ?? ""}
                        onChange={(event) =>
                          updateFoodItem(index, {
                            expirationDate: event.target.value,
                          })
                        }
                        aria-label="유통기한"
                        disabled={readOnly}
                      />
                      {!readOnly && (
                        <button
                          className={s.removeFoodItem}
                          type="button"
                          aria-label={`${item.name || "식재료"} 삭제`}
                          onClick={() =>
                            setFoodItems((current) =>
                              current.filter(
                                (_, itemIndex) => itemIndex !== index,
                              ),
                            )
                          }
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                  {foodItems.length === 0 && (
                    <p className={s.emptyFoodItems}>
                      추가 버튼을 눌러 식재료를 입력할 수 있어요.
                    </p>
                  )}
                </section>
              )}

              {isSpending && selectedCategory !== "저축" && (
                <Checkbox
                  name="isPerformanceExcluded"
                  defaultChecked={transaction?.isPerformanceExcluded ?? false}
                  disabled={readOnly}
                >
                  카드 실적에서 제외
                  <small>
                    카드 사용액에는 남기되 실적 합계에는 포함하지 않아요.
                  </small>
                </Checkbox>
              )}

              <FormField
                label="메모 (선택)"
                hint={
                  isIncome
                    ? "입금 계좌나 기억해둘 내용을 간단히 남겨보세요."
                    : "구매처나 기억해둘 내용을 간단히 남겨보세요."
                }
              >
                <Textarea
                  name="memo"
                  lang="ko"
                  inputMode="text"
                  maxLength={500}
                  rows={3}
                  defaultValue={transaction?.memo ?? ""}
                  placeholder={
                    isIncome
                      ? "예: 월급 통장 입금"
                      : "예: 쿠팡에서 생필품 구매"
                  }
                  disabled={readOnly}
                />
              </FormField>
            </div>
          )}

          {activeType === "BALANCE" && !readOnly && (
            <button
              className={s.additionalToggle}
              type="button"
              aria-expanded={showAdditional}
              aria-controls="balance-additional-fields"
              onClick={() => setShowAdditional((current) => !current)}
            >
              <span>
                <b>추가 설정</b>
                <small>통장에서 빠진 돈, 매월 반복 설정</small>
              </span>
              <i aria-hidden="true">⌄</i>
            </button>
          )}

          {activeType === "BALANCE" && (
            <div
              id="balance-additional-fields"
              className={s.balanceOption}
              hidden={!showAdditional}
            >
              <Checkbox
                checked={creditCardPrepayment}
                onChange={(event) => {
                  setCreditCardPrepayment(event.target.checked);
                  setAmountIsNegative(event.target.checked);
                  if (!event.target.checked) setPrepaymentCardId("");
                }}
                disabled={readOnly}
              >
                통장에서 빠진 돈
                <small>
                  실제로 출금된 카드 대금을 예산 감소 내역으로 직접 등록해요.
                </small>
              </Checkbox>
              {creditCardPrepayment && (
                <FormField label="결제 신용카드">
                  <Select
                    value={prepaymentCardId}
                    onChange={(event) =>
                      setPrepaymentCardId(event.target.value)
                    }
                    required
                    disabled={readOnly}
                  >
                    <option value="">신용카드 선택</option>
                    {creditCards.map((method) => (
                      <option value={method.id} key={method.id}>
                        {method.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
              )}
              <Checkbox
                name="monthlyReset"
                defaultChecked={transaction?.balanceMode === "MONTHLY_RESET"}
                disabled={readOnly || creditCardPrepayment}
              >
                매월 반복
                <small>
                  선택하면 매월 등록일에 입력한 금액으로 다시 시작해요. 선택하지
                  않으면 예산과 체크카드 소비를 계속 누적해요.
                </small>
              </Checkbox>
            </div>
          )}

          {activeType === "FIXED" && (
            <p className={s.notice}>
              {copying
                ? "날짜를 확인한 뒤 새로운 정기 지출로 등록해주세요."
                : "수정은 정기 지출 전체에 적용돼요. 삭제 범위는 따로 선택할 수 있어요."}
            </p>
          )}

          {isIncome && incomeMonthly && !readOnly && (
            <p className={s.notice}>
              {copying
                ? "날짜를 확인한 뒤 새로운 정기 수입으로 등록해주세요."
                : "수정은 정기 수입 전체에 적용돼요. 삭제 범위는 따로 선택할 수 있어요."}
            </p>
          )}

          {error && <p className={s.error}>{error}</p>}

          <div className={s.actions}>
            {!readOnly && editing && (
              <div className={s.leftActions}>
                {onDelete && (
                  <Button
                    type="button"
                    variant="danger"
                    onClick={() => setConfirmDelete(true)}
                    disabled={loading}
                  >
                    삭제
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setCopying(true);
                    setDateOverride(undefined);
                    setError("");
                  }}
                  disabled={loading}
                >
                  복사
                </Button>
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={loading}
            >
              {readOnly ? "닫기" : "취소"}
            </Button>
            {!readOnly && (
              <Button disabled={loading}>
                {loading
                  ? "처리 중…"
                  : copying
                    ? "복사 등록하기"
                    : editing
                      ? "수정하기"
                      : "등록하기"}
              </Button>
            )}
          </div>
        </form>
      </Modal>

      {confirmDelete && transaction && (
        <DeleteTransactionConfirm
          transaction={transaction}
          loading={loading}
          onClose={() => setConfirmDelete(false)}
          onConfirm={remove}
        />
      )}
    </>
  );

  function updateFoodItem(index: number, patch: Partial<TransactionFoodItem>) {
    setFoodItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    );
  }
}

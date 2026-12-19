"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sidebar } from "@/components/layout/Sidebar";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Select } from "@/components/ui/Select";
import { api } from "@/lib/api";
import { toLocalDateString } from "@/lib/date-parser";
import { loansApi, methods, type Loan } from "@/lib/loans-api";
import { estimate, summarize } from "@/lib/loan-math";
import l from "./LoansScreen.module.scss";
import s from "../savings/SavingsScreen.module.scss";

const won = (amount: string | number) =>
    `${Number(amount).toLocaleString("ko-KR")}원`;

export function LoansScreen() {
    const qc = useQueryClient();
    const [editing, setEditing] = useState<Loan | "new" | null>(null);
    const [deleting, setDeleting] = useState<Loan | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const workspace = useQuery({
        queryKey: ["active-workspace"],
        queryFn: api.getOrCreateWorkspace,
    });
    const workspaceId = workspace.data?.id ?? "";
    const owner = workspace.data?.role === "OWNER";
    const allowed = Boolean(workspaceId && workspace.data?.role !== "VIEWER");
    const plans = useQuery({
        queryKey: ["loans", workspaceId],
        queryFn: () => loansApi.list(workspaceId),
        enabled: allowed,
        staleTime: 0,
    });
    const edit = editing === "new" ? null : editing;

    const [paying, setPaying] = useState<Loan | null>(null);
    const today = toLocalDateString();
    const totals = summarize(plans.data ?? [], today);
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!owner || busy) return;
        const data = new FormData(event.currentTarget);
        setBusy(true);
        setError("");
        try {
            const str = (key: string) => String(data.get(key) ?? "").trim();
            if (paying) {
                const principal = Number(str("principal")),
                    interest = Number(str("interest"));
                if (
                    principal > paying.remainingBalance ||
                    principal + interest <= 0
                )
                    throw new Error("잔액과 납입 금액을 확인하세요.");
                await loansApi.pay(workspaceId, paying.id, {
                    principal,
                    interest,
                    expense: data.has("expense"),
                    version: paying.version,
                });
                setPaying(null);
                await qc.invalidateQueries();
            } else {
                if (
                    Number(str("remainingBalance")) >
                    Number(str("principalAmount"))
                )
                    throw new Error("잔액이 최초 원금 또는 한도를 초과해요.");
                await loansApi.save(
                    workspaceId,
                    {
                        version: edit?.version,
                        name: str("name"),
                        bank: str("bank"),
                        owner: str("owner") || null,
                        principalAmount: Number(str("principalAmount")),
                        remainingBalance: Number(str("remainingBalance")),
                        interestRate: Number(str("interestRate")),
                        rateType: str("rateType") as Loan["rateType"],
                        interestMethod: str(
                            "interestMethod",
                        ) as Loan["interestMethod"],
                        repaymentType: str(
                            "repaymentType",
                        ) as Loan["repaymentType"],
                        startDate: str("startDate") || null,
                        maturityDate: str("maturityDate") || null,
                        paymentDay: str("paymentDay") ? Number(str("paymentDay")) : null,
                        monthlyPayment: str("monthlyPayment")
                            ? Number(str("monthlyPayment"))
                            : null,
                        earlyRepaymentFeeRate: str("earlyRepaymentFeeRate")
                            ? Number(str("earlyRepaymentFeeRate"))
                            : null,
                        memo: str("memo") || null,
                        graceEndDate: str("graceEndDate") || null,
                    },
                    edit?.id,
                );
                setEditing(null);
                await qc.invalidateQueries({ queryKey: ["loans", workspaceId] });
            }
        } catch (caught) {
            setError(
                caught instanceof Error
                    ? caught.message
                    : "대출을 저장하지 못했어요.",
            );
        } finally {
            setBusy(false);
        }
    }

    async function remove() {
        if (!deleting || !owner || busy) return;
        setBusy(true);
        setError("");
        try {
            await loansApi.remove(workspaceId, deleting.id);
            await qc.invalidateQueries({ queryKey: ["loans", workspaceId] });
        } catch (caught) {
            setError(
                caught instanceof Error
                    ? caught.message
                    : "대출을 삭제하지 못했어요.",
            );
        } finally {
            setDeleting(null);
            setBusy(false);
        }
    }

    return (
        <div className={s.shell}>
            <Sidebar />
            <main>
                <header className={`${s.heading} page-heading`}>
                    <div>
                        <p>대출</p>
                        <h1>대출 관리</h1>
                        <span>
                            대출별 잔액과 월 상환 일정, 예상 이자를 확인하세요.
                        </span>
                    </div>
                    <div className={s.actions}>
                        {owner && (
                            <Button
                                onClick={() => {
                                    setError("");
                                    setEditing("new");
                                }}
                            >
                                ＋ 대출 추가
                            </Button>
                        )}
                    </div>
                </header>
                {error && !paying && !editing && (
                    <p
                        role="alert"
                        className={s.error}
                    >
                        {error}
                    </p>
                )}
                {workspace.isError || plans.isError ? (
                    <p role="alert">대출 목록을 불러오지 못했어요.</p>
                ) : workspace.isPending || (allowed && plans.isPending) ? (
                    <p role="status">대출을 불러오고 있어요…</p>
                ) : !allowed ? (
                    <p>
                        대출 내역은 가계 소유자와 편집 권한이 있는 구성원이 볼
                        수 있어요.
                    </p>
                ) : !plans.data?.length ? (
                    <p>등록된 대출이 없어요.</p>
                ) : (
                    <>
                        <section
                            className={l.summary}
                            aria-label="대출 요약"
                        >
                            <span>
                                총 대출 잔액
                                <strong>{won(totals.balance)}</strong>
                            </span>
                            <span>
                                최초 대출 총액
                                <strong>{won(totals.original)}</strong>
                            </span>
                            <span>
                                누적 상환 원금
                                <strong>{won(totals.paid)}</strong>
                            </span>
                            <span>
                                전체 상환율
                                <strong>{totals.progress.toFixed(1)}%</strong>
                            </span>
                            <span>
                                이번 달 예상 상환액
                                <strong>{won(totals.payment)}</strong>
                            </span>
                            {plans.data.some(
                                (p) => p.repaymentType === "CREDIT_LINE",
                            ) && (
                                    <small>
                                        마이너스통장은 잔액과 예상 상환액에만
                                        포함합니다.
                                    </small>
                                )}
                        </section>
                        <div className={s.grid}>
                            {plans.data.map((plan) => {
                                const info = estimate(plan, today);
                                return (
                                    <article
                                        className={s.card}
                                        key={plan.id}
                                    >
                                        <div
                                            className={s.icon}
                                            aria-hidden="true"
                                        >
                                            ₩
                                        </div>
                                        <div className={s.cardHead}>
                                            <span>{plan.bank}</span>
                                            {owner && (
                                                <div className={s.cardActions}>
                                                    <button
                                                        type="button"
                                                        className={s.edit}
                                                        aria-label={`${plan.name} 수정`}
                                                        onClick={() => {
                                                            setError("");
                                                            setEditing(plan);
                                                        }}
                                                    >
                                                        수정
                                                    </button>
                                                    <button
                                                        type="button"
                                                        aria-label={`${plan.name} 삭제`}
                                                        onClick={() => {
                                                            setError("");
                                                            setDeleting(plan);
                                                        }}
                                                    >
                                                        삭제
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                        <h2>{plan.name}</h2>
                                        <div className={l.badges}>
                                            {plan.owner && (
                                                <span>{plan.owner}</span>
                                            )}
                                            <span>{info.status}</span>
                                        </div>
                                        <dl>
                                            <div>
                                                <dt>
                                                    {info.line
                                                        ? "사용액 / 한도"
                                                        : "잔액 / 최초 원금"}
                                                </dt>
                                                <dd>
                                                    {won(plan.remainingBalance)}{" "}
                                                    /{" "}
                                                    {won(plan.principalAmount)}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt>
                                                    {info.line
                                                        ? "한도 사용률"
                                                        : "상환율"}
                                                </dt>
                                                <dd>
                                                    {info.progress.toFixed(1)}%
                                                </dd>
                                            </div>
                                        </dl>
                                        <progress
                                            aria-label={
                                                plan.name +
                                                (info.line
                                                    ? " 사용률"
                                                    : " 상환율")
                                            }
                                            max={100}
                                            value={info.progress}
                                        />
                                        <dl style={{ marginTop: 14 }}>
                                            <div>
                                                <dt>연 이자율</dt>
                                                <dd>
                                                    {plan.interestRate.toFixed(
                                                        2,
                                                    )}
                                                    % ·{" "}
                                                    {plan.rateType === "FIXED"
                                                        ? "고정"
                                                        : "변동"}{" "}
                                                    ·{" "}
                                                    {plan.interestMethod ===
                                                        "SIMPLE"
                                                        ? "단리"
                                                        : "복리"}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt>상환 방식</dt>
                                                <dd>{methods[plan.repaymentType]}</dd>
                                            </div>
                                            {plan.paymentDay != null && (
                                                <div>
                                                    <dt>납입일</dt>
                                                    <dd>매월 {plan.paymentDay}일</dd>
                                                </div>
                                            )}
                                            <div>
                                                <dt>만기일</dt>
                                                <dd>
                                                    {info.days === null ? "없음 (취업 후 상환)" : (
                                                        <>{plan.maturityDate} ({info.days === 0 ? "D-day" :
                                                            info.days < 0 ? "D+" + -info.days :
                                                            "D-" + info.days + " · " + info.months + "개월"})</>
                                                    )}
                                                </dd>
                                            </div>
                                            {plan.graceEndDate && (
                                                <div>
                                                    <dt>거치 종료일</dt>
                                                    <dd>{plan.graceEndDate}</dd>
                                                </div>
                                            )}
                                            <div>
                                                <dt>이번 달 예상 이자</dt>
                                                <dd>{won(info.interest)}</dd>
                                            </div>
                                            <div>
                                                <dt>이번 달 예상 상환액</dt>
                                                <dd>
                                                    <strong>
                                                        {won(info.payment)}
                                                    </strong>
                                                </dd>
                                            </div>
                                        </dl>
                                        {plan.memo && (
                                            <p className={l.details}>
                                                {plan.memo}
                                            </p>
                                        )}
                                        {!!plan.payments.length && (
                                            <details className={l.details}>
                                                <summary>
                                                    상환 기록{" "}
                                                    {plan.payments.length}건
                                                </summary>
                                                {plan.payments.map((p) => (
                                                    <p key={p.id}>
                                                        {p.date} · 원금{" "}
                                                        {won(p.principal)} ·
                                                        이자 {won(p.interest)}
                                                    </p>
                                                ))}
                                            </details>
                                        )}
                                        {owner && plan.remainingBalance > 0 && (
                                            <Button
                                                onClick={() => {
                                                    setError("");
                                                    setPaying(plan);
                                                }}
                                            >
                                                상환 기록
                                            </Button>
                                        )}
                                    </article>
                                );
                            })}
                        </div>
                    </>
                )}
            </main>
            <Modal
                open={Boolean(editing) && owner}
                title={edit ? "대출 편집" : "대출 추가"}
                onClose={() => {
                    if (!busy) setEditing(null);
                }}
            >
                <form
                    className={s.form}
                    key={edit?.id ?? "new"}
                    onSubmit={save}
                >
                    <div className={l.fields}>
                        <FormField label="대출명">
                            <Input
                                name="name"
                                required
                                defaultValue={edit?.name ?? ""}
                                maxLength={100}
                            />
                        </FormField>
                        <FormField label="금융기관">
                            <Input
                                name="bank"
                                required
                                defaultValue={edit?.bank ?? ""}
                                maxLength={100}
                            />
                        </FormField>
                        <FormField label="명의 (선택)">
                            <Input
                                name="owner"
                                defaultValue={edit?.owner ?? ""}
                                maxLength={50}
                            />
                        </FormField>
                        <FormField label="최초 원금 / 한도">
                            <MoneyInput
                                name="principalAmount"
                                required
                                defaultValue={edit?.principalAmount ?? ""}
                            />
                        </FormField>
                        <FormField label="대출 잔액">
                            <MoneyInput
                                name="remainingBalance"
                                required
                                defaultValue={edit?.remainingBalance ?? ""}
                            />
                        </FormField>
                        <FormField label="연 이자율 (%)">
                            <Input
                                name="interestRate"
                                required
                                defaultValue={edit?.interestRate ?? ""}
                                type="number"
                                step="0.01"
                                min="0"
                                max="100"
                            />
                        </FormField>
                        <FormField label="금리 유형">
                            <Select
                                name="rateType"
                                required
                                defaultValue={edit?.rateType ?? "FIXED"}
                            >
                                {Object.entries({
                                    FIXED: "고정",
                                    VARIABLE: "변동",
                                }).map(([key, label]) => (
                                    <option
                                        key={key}
                                        value={key}
                                    >
                                        {label}
                                    </option>
                                ))}
                            </Select>
                        </FormField>
                        <FormField label="이자 계산 방식">
                            <Select
                                name="interestMethod"
                                required
                                defaultValue={edit?.interestMethod ?? "SIMPLE"}
                            >
                                {Object.entries({
                                    SIMPLE: "단리",
                                    COMPOUND: "복리",
                                }).map(([key, label]) => (
                                    <option
                                        key={key}
                                        value={key}
                                    >
                                        {label}
                                    </option>
                                ))}
                            </Select>
                        </FormField>
                        <FormField label="상환 방식">
                            <Select
                                name="repaymentType"
                                required
                                defaultValue={
                                    edit?.repaymentType ??
                                    "EQUAL_PRINCIPAL_AND_INTEREST"
                                }
                            >
                                {Object.entries(methods).map(([key, label]) => (
                                    <option
                                        key={key}
                                        value={key}
                                    >
                                        {label}
                                    </option>
                                ))}
                            </Select>
                        </FormField>
                        <FormField label="실행일 (선택)">
                            <Input
                                name="startDate"
                                defaultValue={edit?.startDate ?? ""}
                                type="date"
                            />
                        </FormField>
                        <LoanSchedule edit={edit} />
                        <FormField label="월 납입 예정액 (이자 포함, 선택)">
                            <MoneyInput
                                name="monthlyPayment"
                                defaultValue={edit?.monthlyPayment ?? ""}
                            />
                        </FormField>
                        <FormField label="중도상환수수료율 (%, 선택)">
                            <Input
                                name="earlyRepaymentFeeRate"
                                defaultValue={edit?.earlyRepaymentFeeRate ?? ""}
                                type="number"
                                step="0.01"
                                min="0"
                                max="100"
                            />
                        </FormField>
                        <FormField label="메모 (선택)">
                            <Input
                                name="memo"
                                defaultValue={edit?.memo ?? ""}
                                maxLength={500}
                            />
                        </FormField>
                        <FormField label="거치 종료일 (선택)">
                            <Input
                                name="graceEndDate"
                                defaultValue={edit?.graceEndDate ?? ""}
                                type="date"
                            />
                        </FormField>
                    </div>
                    {error && (
                        <p
                            role="alert"
                            className={s.error}
                        >
                            {error}
                        </p>
                    )}
                    <Button disabled={busy}>
                        {busy ? "저장 중…" : "저장"}
                    </Button>
                </form>
            </Modal>
            <Modal
                open={!!paying && owner}
                compact
                title="상환 기록"
                onClose={() => {
                    if (!busy) setPaying(null);
                }}
            >
                <form
                    key={paying?.id}
                    className={s.form}
                    onSubmit={save}
                >
                    <strong>
                        {paying?.name} · 잔액{" "}
                        {won(paying?.remainingBalance ?? 0)}
                    </strong>
                    <FormField label="납입 원금">
                        <MoneyInput
                            required
                            name="principal"
                        />
                    </FormField>
                    <FormField label="납입 이자">
                        <MoneyInput
                            required
                            name="interest"
                            defaultValue={0}
                        />
                    </FormField>
                    <Checkbox name="expense">지출 내역에 함께 기록</Checkbox>
                    {error && (
                        <p
                            className={s.error}
                            role="alert"
                        >
                            {error}
                        </p>
                    )}
                    <Button disabled={busy}>상환 기록 저장</Button>
                </form>
            </Modal>
            <ConfirmModal
                open={Boolean(deleting)}
                title="대출 삭제"
                description={`‘${deleting?.name ?? ""}’ 대출과 상환 기록을 삭제할까요? 지출 내역은 유지됩니다.`}
                danger
                confirmLabel="삭제"
                loading={busy}
                onClose={() => {
                    if (!busy) setDeleting(null);
                }}
                onConfirm={remove}
            />
        </div>
    );
}

function LoanSchedule({edit}: {edit: Loan | null}) {
    const [afterEmployment, setAfterEmployment] = useState(edit?.maturityDate === null);
    const [noPaymentDay, setNoPaymentDay] = useState(edit?.paymentDay === null);
    return (
        <>
            <div className={l.schedule}>
                <FormField label="만기일">
                    <Input name="maturityDate" type="date" disabled={afterEmployment}
                        required={!afterEmployment} defaultValue={edit?.maturityDate ?? ""} />
                </FormField>
                <Checkbox checked={afterEmployment} onChange={e => setAfterEmployment(e.target.checked)}>
                    취업 후 상환
                </Checkbox>
            </div>
            <div className={l.schedule}>
                <FormField label="매월 납입일 (1~31일)">
                    <Input name="paymentDay" type="number" min="1" max="31" disabled={noPaymentDay}
                        required={!noPaymentDay} defaultValue={edit?.paymentDay ?? ""} />
                </FormField>
                <Checkbox checked={noPaymentDay} onChange={e => setNoPaymentDay(e.target.checked)}>
                    납입일 없음
                </Checkbox>
            </div>
        </>
    );
}

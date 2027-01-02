"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CalendarView } from "calendar-mercury-lab";
import { Sidebar } from "@/components/layout/Sidebar";
import { SummaryCards } from "@/components/dashboard/SummaryCards";
import { BudgetBreakdownModal } from "@/components/dashboard/BudgetBreakdownModal";
import { CardPerformance } from "@/components/dashboard/CardPerformance";
import { BudgetCalendar } from "@/components/dashboard/BudgetCalendar";
import { CreateMenu, RecordTypeSheet } from "@/components/dashboard/CreateMenu";
import { TransactionModal } from "@/components/dashboard/TransactionModal";
import { DailyNoteModal } from "@/components/dashboard/DailyNoteModal";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { DeleteTransactionConfirm } from "@/components/dashboard/DeleteTransactionConfirm";
import { TransactionCreatedToast } from "@/components/ui/TransactionCreatedToast";
import { HomePopupNotice } from "@/components/notice/HomePopupNotice";
import { api } from "@/lib/api";
import { workspaceSettingsApi } from "@/lib/workspace-settings-api";
import type { DailyNote, RecurrenceDeleteScope, Transaction, TransactionType } from "@/lib/types";
import {
  calendarDataRange,
  formatBudgetPeriod,
  toLocalDateString,
} from "@/lib/date-parser";
import {
  currentMonthKey,
  monthBoundsFromKey,
  monthDisplayName,
  summarizeMonthSpending,
} from "@/lib/dashboard-month";
import s from "./page.module.scss";
export default function Dashboard() {
  const router = useRouter();
  // 캘린더가 보고 있는 달(YYYY-MM). 상단 요약 카드와 카드 사용액 위젯이 함께 이 달을 따릅니다.
  const todayMonth = currentMonthKey();
  const [selectedMonth, setSelectedMonth] = useState(todayMonth);
  // 캘린더에 표시된 달의 연도 기준 전년~다음 해를 조회합니다(연도 경계 이동 대비).
  const calendarYear = Number(selectedMonth.slice(0, 4));
  const range = calendarDataRange(calendarYear),
    qc = useQueryClient();
  const {
    data: workspace,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["active-workspace"],
    queryFn: api.getOrCreateWorkspace,
  });
  const workspaceId = workspace?.id ?? "";
  const balanceAsOf = toLocalDateString();
  const { data: transactionData } = useQuery({
    queryKey: ["transactions", workspaceId, "dashboard", range.from, range.to],
    queryFn: () => api.transactions(workspaceId, range.from, range.to),
    enabled: Boolean(workspaceId),
    // 연도 이동으로 조회 기간이 바뀌는 동안 이전 목록을 유지해 캘린더가 잠시 비지 않게 합니다.
    placeholderData: (previous) => previous,
  });
  const items = useMemo(() => {
    const source = Array.isArray(transactionData) ? transactionData : [];
    const byId = new Map<string, Transaction>();
    for (const item of source) {
      const existing = byId.get(item.id);
      if (!existing || item.date < existing.date) byId.set(item.id, item);
    }
    return [...byId.values()];
  }, [transactionData]);
  const { data: noteData } = useQuery({
    queryKey: ["daily-notes", workspaceId, range.from, range.to],
    queryFn: () => api.dailyNotes(workspaceId, range.from, range.to),
    enabled: Boolean(workspaceId && workspace?.role !== "VIEWER"),
    placeholderData: (previous) => previous,
  });
  const notes = Array.isArray(noteData) ? noteData : [];
  const { data: methodData } = useQuery({
    queryKey: ["payment-methods", workspaceId],
    queryFn: () => api.paymentMethods(workspaceId),
    enabled: Boolean(workspaceId && workspace?.role !== "VIEWER"),
  });
  const methods = Array.isArray(methodData) ? methodData : [];
  const { data: categoryData } = useQuery({
    queryKey: ["workspace-categories", workspaceId],
    queryFn: () => workspaceSettingsApi.categories(workspaceId),
    enabled: Boolean(workspaceId && workspace?.role !== "VIEWER"),
  });
  const categories = Array.isArray(categoryData) ? categoryData : [];
  const { data: balanceData } = useQuery({
    queryKey: ["dashboard-balance", workspaceId, "current", balanceAsOf],
    queryFn: () => api.dashboardBalance(workspaceId, balanceAsOf),
    enabled: Boolean(workspaceId && workspace?.role !== "VIEWER"),
  });
  useEffect(() => {
    if (workspace?.role === "VIEWER")
      router.replace("/transactions?type=SPENDING");
  }, [workspace?.role, router]);
  const [view, setView] = useState<CalendarView>("month"),
    [type, setType] = useState<TransactionType | null>(null),
    [date, setDate] = useState(() => toLocalDateString()),
    [selected, setSelected] = useState<Transaction | null>(null),
    [copyMode, setCopyMode] = useState(false),
    [noteDate, setNoteDate] = useState<string | null>(null),
    [selectedNote, setSelectedNote] = useState<DailyNote | null>(null),
    [copiedNoteContent, setCopiedNoteContent] = useState(""),
    [calendarDeleteTarget, setCalendarDeleteTarget] = useState<
      | { kind: "transaction"; item: Transaction }
      | { kind: "note"; item: DailyNote }
      | null
    >(null),
    [calendarDeleteLoading, setCalendarDeleteLoading] = useState(false);
  const [budgetBreakdownOpen, setBudgetBreakdownOpen] = useState(false);
  const [recordDate, setRecordDate] = useState<string | null>(null);
  const [createdTransaction, setCreatedTransaction] = useState<Transaction | null>(null);
  const selectedMonthBounds = monthBoundsFromKey(selectedMonth);
  const summary = useMemo(
    () => summarizeMonthSpending(items, selectedMonth),
    [items, selectedMonth],
  );
  function start(t: TransactionType, d = date) {
    setNoteDate(null);
    setSelectedNote(null);
    setCopiedNoteContent("");
    setSelected(null);
    setCopyMode(false);
    setCopiedNoteContent("");
    setType(t);
    setDate(d);
  }
  function startNote(nextDate: string, note: DailyNote | null = null) {
    setType(null);
    setSelected(null);
    setCopyMode(false);
    setNoteDate(nextDate);
    setSelectedNote(note);
  }
  function closeModal() {
    setType(null);
    setSelected(null);
    setCopyMode(false);
  }
  async function save(
    v: Omit<Transaction, "id" | "workspaceId">,
    options?: { copy: boolean },
  ) {
    if (!workspaceId) return;
    const body = {
      ...v,
      workspaceId,
      recurrenceRule:
        v.type === "INCOME"
          ? v.recurrenceRule === "MONTHLY"
            ? "MONTHLY"
            : undefined
          : v.type === "FIXED" ||
              (v.type === "BALANCE" && v.balanceMode === "MONTHLY_RESET")
            ? "MONTHLY"
            : undefined,
    };
    if (selected && !options?.copy)
      await api.updateTransaction(selected.id, body);
    else {
      const created = await api.createTransaction(body);
      setCreatedTransaction(created);
    }
    await qc.invalidateQueries({ queryKey: ["transactions", workspaceId] });
    await qc.invalidateQueries({
      queryKey: ["dashboard-balance", workspaceId],
    });
    await qc.invalidateQueries({
      queryKey: ["next-card-payment-balance", workspaceId],
    });
  }
  async function remove(scope?: RecurrenceDeleteScope) {
    if (!workspaceId || !selected) return;
    await api.deleteTransaction(selected.id, workspaceId, scope,
      scope ? selected.scheduledOccurrenceDate ?? selected.date : undefined);
    await qc.invalidateQueries({ queryKey: ["transactions", workspaceId] });
    await qc.invalidateQueries({
      queryKey: ["dashboard-balance", workspaceId],
    });
    await qc.invalidateQueries({
      queryKey: ["next-card-payment-balance", workspaceId],
    });
  }
  async function undoCreatedTransaction() {
    if (!workspaceId || !createdTransaction) return;
    await api.deleteTransaction(createdTransaction.id, workspaceId, "ALL");
    await qc.invalidateQueries({ queryKey: ["transactions", workspaceId] });
    await qc.invalidateQueries({ queryKey: ["dashboard-balance", workspaceId] });
    await qc.invalidateQueries({
      queryKey: ["next-card-payment-balance", workspaceId],
    });
  }
  async function saveNote(value: { date: string; content: string }) {
    if (!workspaceId) return;
    const body = { workspaceId, ...value };
    if (selectedNote) await api.updateDailyNote(selectedNote.id, body);
    else await api.createDailyNote(body);
    await qc.invalidateQueries({ queryKey: ["daily-notes", workspaceId] });
  }
  async function removeNote() {
    if (!workspaceId || !selectedNote) return;
    await api.deleteDailyNote(selectedNote.id, workspaceId);
    await qc.invalidateQueries({ queryKey: ["daily-notes", workspaceId] });
  }
  async function confirmCalendarDelete(scope?: RecurrenceDeleteScope) {
    if (!workspaceId || !calendarDeleteTarget) return;
    setCalendarDeleteLoading(true);
    try {
      if (calendarDeleteTarget.kind === "transaction") {
        const { id, date, scheduledOccurrenceDate } = calendarDeleteTarget.item;
        await api.deleteTransaction(id, workspaceId, scope, scope ? scheduledOccurrenceDate ?? date : undefined);
        await qc.invalidateQueries({
          queryKey: ["transactions", workspaceId],
        });
        await qc.invalidateQueries({
          queryKey: ["dashboard-balance", workspaceId],
        });
        await qc.invalidateQueries({
          queryKey: ["next-card-payment-balance", workspaceId],
        });
      } else {
        await api.deleteDailyNote(calendarDeleteTarget.item.id, workspaceId);
        await qc.invalidateQueries({
          queryKey: ["daily-notes", workspaceId],
        });
      }
      setCalendarDeleteTarget(null);
    } finally {
      setCalendarDeleteLoading(false);
    }
  }
  if (isLoading)
    return <main className={s.state}>가계를 준비하고 있어요…</main>;
  if (error || !workspace)
    return (
      <main className={s.state}>
        가계를 불러오지 못했습니다. 서버 연결을 확인해주세요.
      </main>
    );
  if (workspace.role === "VIEWER")
    return <main className={s.state}>거래 내역으로 이동하고 있어요…</main>;
  return (
    <div className={s.shell}>
      <Sidebar />
      <main>
        <header className={`${s.top} page-heading`}>
          <div>
            <p>우리 가계의 오늘</p>
            <h1>{workspace.name}</h1>
          </div>
          <div className={s.topActions}>
            <CreateMenu
              onSelect={start}
              onChooseRecord={() => setRecordDate(toLocalDateString())}
            />
          </div>
        </header>
        <SummaryCards
          balance={balanceData?.balance ?? 0}
          budgetPeriod={balanceData?.budgetPeriod ? formatBudgetPeriod(balanceData.budgetPeriod) : undefined}
          spent={summary.spent}
          income={summary.income}
          fixed={summary.fixed}
          variable={summary.variable}
          month={selectedMonth}
          currentMonth={todayMonth}
          onBalanceClick={() => setBudgetBreakdownOpen(true)}
        />
        <div className={s.sectionTitle}>
          <div>
            <h2>가계 캘린더</h2>
            <p>지출과 예산 흐름을 날짜별로 확인하세요</p>
          </div>
          <span>캘린더의 날짜를 눌러 바로 기록할 수 있어요</span>
        </div>
        <div className={s.content}>
          <BudgetCalendar
            items={items}
            view={view}
            onViewChange={setView}
            onMonthChange={setSelectedMonth}
            onCreate={start}
            onChooseRecord={setRecordDate}
            onSelect={(transaction) => {
              setSelected(transaction);
              setCopyMode(false);
              setType(null);
            }}
            onDuplicate={(transaction, duplicateDate) => {
              setNoteDate(null);
              setSelectedNote(null);
              setType(null);
              setDate(duplicateDate);
              setSelected({ ...transaction, date: duplicateDate });
              setCopyMode(true);
            }}
            onDelete={(transaction) =>
              setCalendarDeleteTarget({
                kind: "transaction",
                item: transaction,
              })
            }
            notes={notes}
            onCreateNote={(nextDate) => startNote(nextDate)}
            onSelectNote={(note) => startNote(note.date, note)}
            onDuplicateNote={(note, duplicateDate) => {
              setType(null);
              setSelected(null);
              setCopyMode(false);
              setSelectedNote(null);
              setCopiedNoteContent(note.content);
              setNoteDate(duplicateDate);
            }}
            onDeleteNote={(note) =>
              setCalendarDeleteTarget({ kind: "note", item: note })
            }
          />
          <aside>
            <CardPerformance
              cards={methods.filter((x) => x.type.includes("CARD"))}
              items={items}
              monthFrom={selectedMonthBounds.from}
              monthTo={selectedMonthBounds.to}
              periodName={monthDisplayName(selectedMonth, todayMonth)}
            />
          </aside>
        </div>
      </main>
      <RecordTypeSheet
        open={recordDate !== null}
        onClose={() => setRecordDate(null)}
        onSelect={(type) => {
          if (!recordDate) return;
          setRecordDate(null);
          start(type, recordDate);
        }}
        onNote={() => {
          if (!recordDate) return;
          setRecordDate(null);
          startNote(recordDate, notes.find((note) => note.date === recordDate));
        }}
      />
      <TransactionModal
        workspaceId={workspaceId}
        key={`${selected?.id ?? `${type}-${date}`}-${copyMode ? "copy" : "edit"}`}
        type={type}
        date={date}
        transaction={selected}
        methods={methods}
        categories={categories}
        onClose={closeModal}
        onSubmit={save}
        onDelete={selected ? remove : undefined}
        initialCopyMode={copyMode}
      />
      <DailyNoteModal
        key={`${selectedNote?.id ?? noteDate ?? "note-closed"}-${copiedNoteContent ? "copy" : "normal"}`}
        date={noteDate}
        note={selectedNote}
        onClose={() => {
          setNoteDate(null);
          setSelectedNote(null);
          setCopiedNoteContent("");
        }}
        onSave={saveNote}
        onDelete={removeNote}
        initialContent={copiedNoteContent}
      />
      {calendarDeleteTarget?.kind === "transaction" && (
        <DeleteTransactionConfirm transaction={calendarDeleteTarget.item}
          loading={calendarDeleteLoading}
          onClose={() => setCalendarDeleteTarget(null)}
          onConfirm={confirmCalendarDelete} />
      )}
      <ConfirmModal
        open={calendarDeleteTarget?.kind === "note"}
        title="날짜 메모 삭제"
        description={`정말 '${calendarDeleteTarget?.kind === "note" ? calendarDeleteTarget.item.content : ""}' 메모를 삭제하시겠어요?`}
        confirmLabel="삭제"
        danger
        loading={calendarDeleteLoading}
        onClose={() => setCalendarDeleteTarget(null)}
        onConfirm={confirmCalendarDelete}
      />
      <BudgetBreakdownModal
        open={budgetBreakdownOpen}
        balance={balanceData}
        asOf={balanceAsOf}
        onClose={() => setBudgetBreakdownOpen(false)}
      />
      {createdTransaction && (
        <TransactionCreatedToast
          key={createdTransaction.id}
          transaction={createdTransaction}
          onUndo={undoCreatedTransaction}
          onDismiss={() => setCreatedTransaction(null)}
        />
      )}
      {/* 홈(/home)에 들어왔을 때만 어드민 팝업 공지를 조회해 모달로 보여준다. */}
      <HomePopupNotice />
    </div>
  );
}

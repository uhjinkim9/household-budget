"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  KoreanCalendar,
  type CalendarEvent,
  type CalendarView,
  type CellClickPayload,
  type DropdownActionPayload,
} from "calendar-mercury-lab";
import { api } from "@/lib/api";
import { monthKeyFromCalendarTitle } from "@/lib/dashboard-month";
import { CALENDAR_RECURRING_YEAR_OFFSETS } from "@/lib/date-parser";
import { businessDayOccurrence, occurrenceInMonth } from "@/lib/recurring-transaction";
import type { DailyNote, Transaction, TransactionType } from "@/lib/types";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { registerOverlay } from "../ui/overlayNavigation";
import s from "./BudgetCalendar.module.scss";

const colors: Record<TransactionType, string> = {
  BALANCE: "#43836a",
  FIXED: "#607cb2",
  VARIABLE: "#e49758",
  INCOME: "#2f9b88",
};
const balanceDeductionColor = "#78a994";
const holidayQuery = (year: number) => ({
  queryKey: ["calendar-holidays", year],
  queryFn: () => api.holidays(year),
  staleTime: 60 * 60_000,
});

export function BudgetCalendar({
  items,
  view,
  onViewChange,
  onCreate,
  onChooseRecord,
  onSelect,
  onDuplicate,
  onDuplicateNote,
  onDelete,
  onDeleteNote,
  notes,
  onCreateNote,
  onSelectNote,
  onMonthChange,
  disableRemoteHolidays = false,
}: {
  items: Transaction[];
  view: CalendarView;
  onViewChange: (view: CalendarView) => void;
  onCreate: (type: TransactionType, date: string) => void;
  onChooseRecord: (date: string) => void;
  onSelect: (transaction: Transaction) => void;
  onDuplicate: (transaction: Transaction, date: string) => void;
  onDuplicateNote: (note: DailyNote, date: string) => void;
  onDelete: (transaction: Transaction) => void;
  onDeleteNote: (note: DailyNote) => void;
  notes: DailyNote[];
  onCreateNote: (date: string) => void;
  onSelectNote: (note: DailyNote) => void;
  /** 캘린더가 표시하는 달(YYYY-MM)이 바뀔 때 알립니다(대시보드 요약·조회 기간 동기화용) */
  onMonthChange?: (month: string) => void;
  /** 공휴일 API를 호출하지 않고 체험용으로만 쓸 때 true (데모 화면) */
  disableRemoteHolidays?: boolean;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const [calendarYear, setCalendarYear] = useState(() => new Date().getFullYear());
  const onMonthChangeRef = useRef(onMonthChange);
  onMonthChangeRef.current = onMonthChange;
  const reportMonth = useCallback((date: string) => {
    const month = date.slice(0, 7);
    setCalendarYear(Number(month.slice(0, 4)));
    onMonthChangeRef.current?.(month);
  }, []);
  const queryClient = useQueryClient();
  const fetchHolidays = useCallback(
    (year: number) =>
      disableRemoteHolidays
        ? Promise.resolve([])
        : queryClient.fetchQuery(holidayQuery(year)),
    [queryClient, disableRemoteHolidays],
  );
  const hasRollover =
    !disableRemoteHolidays &&
    items.some((item) =>
      (item.type === "FIXED" || item.type === "INCOME") &&
      item.recurrenceRule === "MONTHLY" &&
      item.rollToBusinessDay,
    );
  const holidayQueries = useQueries({
    queries: hasRollover ? [-1, 0, 1, 2].map((offset) => holidayQuery(calendarYear + offset)) : [],
  });
  const holidayDates = new Set(holidayQueries.flatMap(
    ({ data }) => (data ?? []).map((holiday) => holiday.date),
  ));

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    let unregister: (() => void) | undefined;
    function updateMobileLabels() {
      const close = panel?.querySelector<HTMLButtonElement>(".kc-mobile-panel__close");
      if (close && !unregister) {
        unregister = registerOverlay(() =>
          panel?.querySelector<HTMLButtonElement>(".kc-mobile-panel__close")?.click(),
        );
      } else if (!close && unregister) {
        unregister();
        unregister = undefined;
      }
      const create = panel?.querySelector(".kc-mobile-panel__new");
      if (create?.textContent?.includes("새 일정 등록")) {
        create.textContent = "＋ 새 내역 기록";
      }
      const empty = panel?.querySelector(".kc-mobile-panel__empty");
      if (empty?.textContent?.trim() === "일정이 없습니다.") {
        empty.textContent = "기록된 내역이 없어요.";
      }
    }

    const observer = new MutationObserver(updateMobileLabels);
    observer.observe(panel, { childList: true, subtree: true });
    updateMobileLabels();
    return () => {
      observer.disconnect();
      unregister?.();
    };
  }, []);

  useEffect(() => {
    const title = panelRef.current?.querySelector<HTMLElement>(".kc-toolbar__title");
    if (!title) return;
    // 연 보기에서 월을 클릭하면 라이브러리가 onNavigate를 부르지 않고 표시 달만 바꿉니다.
    // 툴바 제목("2027년 5월")을 읽어 선택 달을 항상 캘린더 표시와 맞춥니다.
    const syncVisibleMonth = () => {
      const month = monthKeyFromCalendarTitle(title.textContent ?? "");
      if (month) reportMonth(`${month}-01`);
    };
    const observer = new MutationObserver(syncVisibleMonth);
    observer.observe(title, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [reportMonth]);

  const [duplicatePicker, setDuplicatePicker] = useState<{
    date: string;
    events: CalendarEvent[];
  } | null>(null);
  const uniqueItems = [
    ...items
      .reduce((byId, item) => {
        const existing = byId.get(item.id);
        if (!existing || item.date < existing.date) byId.set(item.id, item);
        return byId;
      }, new Map<string, Transaction>())
      .values(),
  ];
  const transactionEvents: CalendarEvent[] = uniqueItems.flatMap((item) => {
    const amountLabel = `${item.type === "INCOME" ? "+" : ""}${Number(item.amount).toLocaleString()}원`;
    const event: CalendarEvent = {
    id: item.id,
    calendarId: item.type,
    title: `${item.title} · ${amountLabel}`,
    start: item.date,
    end: item.date,
    allDay: true,
    color:
      item.type === "BALANCE" && Number(item.amount) < 0
        ? balanceDeductionColor
        : colors[item.type],
    recurrence: item.recurrenceRule
      ? { freq: item.recurrenceRule as "MONTHLY" }
      : undefined,
    };
    const expandsRecurring =
      item.recurrenceRule === "MONTHLY" &&
      (item.type === "FIXED" || item.type === "INCOME");
    if (!expandsRecurring) return [event];
    return CALENDAR_RECURRING_YEAR_OFFSETS.flatMap((offset) =>
      Array.from({ length: 12 }, (_, index) => index + 1).flatMap((monthNumber) => {
        const year = calendarYear + offset;
        const month = String(monthNumber).padStart(2, "0");
        const scheduled = occurrenceInMonth(item, `${year}-${month}-01`);
        if (!scheduled) return [];
        const date = item.rollToBusinessDay ? businessDayOccurrence(scheduled, holidayDates) : scheduled;
        return [{ ...event, id: `${item.id}_${scheduled}`, start: date, end: date, recurrence: undefined }];
      }),
    );
  });
  const noteEvents: CalendarEvent[] = notes.map((note) => ({
    id: `note:${note.id}`,
    calendarId: "NOTE",
    title: `📝 ${note.content}`,
    start: note.date,
    end: note.date,
    allDay: true,
    color: "#f4df9d",
  }));
  const events = [...noteEvents, ...transactionEvents];

  function findTransaction(event: CalendarEvent) {
    const [originalId, scheduledOccurrenceDate] = event.id.split("_");
    const item = uniqueItems.find((item) => item.id === originalId);
    if (
      item?.recurrenceRule === "MONTHLY" &&
      (item.type === "FIXED" || item.type === "INCOME")
    ) {
      return { ...item, seriesDate: item.date, scheduledOccurrenceDate, date: event.start.slice(0, 10) };
    }
    return item;
  }

  function dropdownAction(payload: DropdownActionPayload) {
    if (payload.action === "create") {
      onChooseRecord(payload.date);
      return;
    }
    if (!payload.event) return;
    if (payload.event.calendarId === "NOTE") {
      const note = findNote(payload.event);
      if (!note) return;
      if (payload.action === "edit") onSelectNote(note);
      if (payload.action === "duplicate") onDuplicateNote(note, payload.date);
      if (payload.action === "delete") onDeleteNote(note);
      return;
    }
    const transaction = findTransaction(payload.event);
    if (!transaction) return;
    if (payload.action === "edit") onSelect(transaction);
    if (payload.action === "duplicate") onDuplicate(transaction, payload.date);
    if (payload.action === "delete") onDelete(transaction);
  }

  function findNote(event: CalendarEvent) {
    return notes.find((item) => `note:${item.id}` === event.id);
  }

  function menu(payload: CellClickPayload, close: () => void) {
    const actions: [TransactionType, string, string][] = [
      ["BALANCE", "예산", "현재 자산을 기록해요"],
      ["FIXED", "정기 지출", "매월 반복되는 지출"],
      ["VARIABLE", "일반 지출", "한 번 발생한 지출"],
      ["INCOME", "수입", "월급·용돈 등 들어온 돈"],
    ];
    const duplicableEvents = [
      ...new Map(
        payload.events
          .filter((event) => event.calendarId !== "NOTE")
          .map((event) => [event.id, event]),
      ).values(),
    ];
    return (
      <div className={s.cellMenu}>
        {actions.map(([type, label, hint]) => (
          <button
            key={type}
            onClick={() => {
              onCreate(type, payload.date);
              close();
            }}
          >
            <i className={s[type.toLowerCase()]} />
            <span>
              <b>{label}</b>
              <small>{hint}</small>
            </span>
          </button>
        ))}
        {duplicableEvents.length > 0 && (
          <button
            onClick={() => {
              setDuplicatePicker({
                date: payload.date,
                events: duplicableEvents,
              });
              close();
            }}
          >
            <i className={s.duplicate} />
            <span>
              <b>항목 복제</b>
              <small>{duplicableEvents.length}개 내역 중에서 선택</small>
            </span>
          </button>
        )}
        <button
          onClick={() => {
            const existing = notes.find((note) => note.date === payload.date);
            if (existing) onSelectNote(existing);
            else onCreateNote(payload.date);
            close();
          }}
        >
          <i className={s.note} />
          <span>
            <b>메모/일기</b>
            <small>오늘의 소비 소회를 남겨요</small>
          </span>
        </button>
      </div>
    );
  }

  function selectEvent(event: CalendarEvent) {
    if (event.calendarId === "NOTE") {
      const note = findNote(event);
      if (note) onSelectNote(note);
      return;
    }
    const transaction = findTransaction(event);
    if (transaction) onSelect(transaction);
  }

  return (
    <section className={s.panel} ref={panelRef}>
      <KoreanCalendar
        view={view}
        events={events}
        calendars={[
          { id: "BALANCE", name: "예산", color: colors.BALANCE },
          { id: "FIXED", name: "정기 지출", color: colors.FIXED },
          { id: "VARIABLE", name: "일반 지출", color: colors.VARIABLE },
          { id: "INCOME", name: "수입", color: colors.INCOME },
          { id: "NOTE", name: "메모", color: "#f4df9d" },
        ]}
        onViewChange={onViewChange}
        onNavigate={reportMonth}
        onEventClick={selectEvent}
        onDropdownAction={dropdownAction}
        renderDropdown={menu}
        fetchHolidays={fetchHolidays}
      />
      <Modal
        open={Boolean(duplicatePicker)}
        title="복제할 내역 선택"
        onClose={() => setDuplicatePicker(null)}
      >
        <div className={s.duplicateOptions}>
          {duplicatePicker?.events.map((event) => (
            <Button
              type="button"
              variant="ghost"
              key={event.id}
              onClick={() => {
                const date = duplicatePicker.date;
                setDuplicatePicker(null);
                dropdownAction({
                  action: "duplicate",
                  date,
                  event,
                });
              }}
            >
              <i
                className={s.optionDot}
                style={{ background: event.color ?? "#8a6bb1" }}
              />
              <span>
                <b>{event.title}</b>
                <small>같은 내용으로 새 내역을 등록해요.</small>
              </span>
            </Button>
          ))}
        </div>
      </Modal>
    </section>
  );
}

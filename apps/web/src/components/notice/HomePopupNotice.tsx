"use client";

import { useEffect, useState } from "react";
import {
  dismissNotice,
  fetchActiveNotices,
  type PopupNotice,
} from "@/lib/noticeApi";
import {
  resolveNoticeCloseAction,
  type NoticeCloseReason,
  type NoticeHideSelection,
} from "@/lib/noticeFormat";
import { NoticeModalView } from "./NoticeModalView";

/**
 * 홈(/home) 전용 팝업 공지.
 * - 홈 화면에 들어왔을 때만 `/api/notices/active`를 조회한다(기록 작성·수정 화면은 방해하지 않음).
 * - 우선순위 순 목록을 하나씩 보여주고, 닫으면 다음 공지로 넘어간다.
 * - 일회용 공지는 닫으면 서버에 영구 기록되고, 기간 숨김은 체크박스를 고르고 닫았을 때만 저장한다.
 * - 조회에 실패하거나 401이어도 홈 화면은 그대로 쓸 수 있다.
 */
export function HomePopupNotice() {
  const [notices, setNotices] = useState<PopupNotice[]>([]);
  const [index, setIndex] = useState(0);
  const [selection, setSelection] = useState<NoticeHideSelection>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchActiveNotices(controller.signal).then((list) => {
      if (!controller.signal.aborted) setNotices(list);
    });
    return () => controller.abort();
  }, []);

  const current = notices[index];
  if (!current) return null;

  async function close(reason: NoticeCloseReason) {
    if (!current || busy) return;
    const mode = resolveNoticeCloseAction(current, selection, reason);
    if (mode) {
      setBusy(true);
      try {
        await dismissNotice(current.id, mode);
      } finally {
        setBusy(false);
      }
    }
    setSelection(null);
    setIndex((value) => value + 1);
  }

  return (
    <NoticeModalView
      notice={current}
      selection={selection}
      onToggleHide={setSelection}
      onClose={(reason) => void close(reason)}
      busy={busy}
    />
  );
}

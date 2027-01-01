"use client";

import Link from "next/link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { clearSession } from "@/lib/auth";
import { request } from "@/lib/http";
import s from "./DeleteAccountCard.module.scss";

const CONFIRM_PHRASE = "탈퇴";

export function DeleteAccountCard() {
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const canDelete = !isDeleting && confirmText.trim() === CONFIRM_PHRASE;

  function resetConfirmation() {
    setConfirmOpen(false);
    setConfirmText("");
    setErrorMessage("");
  }

  async function deleteAccount() {
    if (!canDelete) return;
    if (
      !window.confirm(
        "씀씀이표 계정과 데이터를 영구 삭제할까요? 이 작업은 되돌릴 수 없어요.",
      )
    ) {
      return;
    }
    setIsDeleting(true);
    setErrorMessage("");
    try {
      await request<{ deleted: boolean }>(
        "/users/me",
        { method: "DELETE" },
        30_000,
      );
      clearSession();
      queryClient.clear();
      // 서버에서 세션 쿠키를 만료했으므로 로그인 화면에서 삭제 완료 안내를 보여준다.
      window.location.assign("/login?deleted=1");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "앱 탈퇴 처리에 실패했어요. 잠시 후 다시 시도해 주세요.",
      );
      setIsDeleting(false);
    }
  }

  return (
    <section className={s.card} aria-labelledby="delete-account-title">
      <p className={s.eyebrow}>ACCOUNT</p>
      <h2 id="delete-account-title">앱 탈퇴 및 데이터 삭제</h2>
      <div className={s.warning}>
        <p className={s.warningTitle}>
          씀씀이표를 탈퇴하면 앱 계정과 데이터가 영구 삭제되며 되돌릴 수 없어요.
        </p>
        <ul>
          <li>
            <b>혼자만 쓰는 가계부</b>는 가계부와 거래·결제 수단·저축·대출·메모·
            알림 설정 등 모든 기록이 함께 삭제돼요.
          </li>
          <li>
            <b>다른 구성원이 있는 공동 가계부</b>는 내 구성원 자격만 정리되고
            가계부와 다른 구성원의 기록은 그대로 보존돼요. 내가 소유자라면 남은
            구성원에게 소유권이 넘어가요.
          </li>
          <li>프로필, 로그인 세션, Mercury 계정 연결 정보</li>
        </ul>
      </div>
      <p className={s.note}>
        Mercury Lab 통합계정(Keycloak) 자체는 삭제되지 않으며, 푸 다이어리 등 다른
        Mercury Lab 서비스는 그대로 이용할 수 있어요.
      </p>
      <p className={s.note}>
        필요한 기록이 있다면 탈퇴 전에{" "}
        <Link href="/settings">데이터 내보내기 · 가져오기</Link>에서 JSON 파일로
        먼저 보관해 주세요. CSV 거래 내역은{" "}
        <Link href="/settings/workspaces">가계 관리</Link>에서 내려받을 수
        있어요.
      </p>

      {!confirmOpen ? (
        <button
          type="button"
          className={s.openButton}
          onClick={() => setConfirmOpen(true)}
        >
          앱 탈퇴 및 데이터 삭제
        </button>
      ) : (
        <div className={s.confirmBox}>
          <label htmlFor="delete-account-confirm" className={s.confirmLabel}>
            계속하려면 아래에 <b>탈퇴</b>를 입력해 주세요.
          </label>
          <input
            id="delete-account-confirm"
            type="text"
            value={confirmText}
            onChange={(event) => setConfirmText(event.target.value)}
            disabled={isDeleting}
            autoComplete="off"
            placeholder="탈퇴"
            className={s.confirmInput}
          />
          {errorMessage && (
            <p role="alert" className={s.error}>
              {errorMessage}
            </p>
          )}
          <div className={s.actions}>
            <button
              type="button"
              onClick={resetConfirmation}
              disabled={isDeleting}
              className={s.cancelButton}
            >
              취소
            </button>
            <button
              type="button"
              disabled={!canDelete}
              onClick={() => void deleteAccount()}
              className={s.deleteButton}
            >
              {isDeleting ? "탈퇴 처리 중…" : "영구 삭제"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

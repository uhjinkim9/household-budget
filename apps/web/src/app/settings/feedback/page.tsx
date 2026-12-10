"use client";

import { useState, type FormEvent } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { Button } from "@/components/ui/Button";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { FormField } from "@/components/ui/FormField";
import { Textarea } from "@/components/ui/Textarea";
import { request } from "@/lib/http";
import s from "../page.module.scss";

export default function FeedbackPage() {
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  function confirmSubmission(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sending && message.trim()) setConfirming(true);
  }

  async function submit() {
    if (sending || !message.trim()) return;
    setSending(true);
    setSent(false);
    setError("");
    try {
      await request("/feedback", {
        method: "POST",
        body: JSON.stringify({ message: message.trim() }),
      });
      setMessage("");
      setSent(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : "문의를 보내지 못했어요.");
    } finally {
      setSending(false);
      setConfirming(false);
    }
  }

  return (
    <div className={s.shell}>
      <Sidebar />
      <main>
        <header className="page-heading settings-heading">
          <div>
            <p>환경설정</p>
            <h1>개발자 문의</h1>
            <span>불편한 점이나 추가하고 싶은 기능을 알려주세요.</span>
          </div>
        </header>
        <form className={s.card} onSubmit={confirmSubmission}>
          {sent && <p className={s.success} role="status">문의를 보냈어요.</p>}
          {error && <p className={s.error} role="alert">{error}</p>}
          <FormField label="문의 내용">
            <Textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={6}
              maxLength={1500}
              disabled={sending}
              required
            />
          </FormField>
          <small className={s.description}>
            문의 내용과 계정 이메일, 요청자 ID가 개발자에게 전달돼요.
            <br />
            기능 요청은 검토 후 반영 여부를 결정해요. 질문에 대한 답변은 계정 이메일로 보내드릴 수 있어요.
          </small>
          <footer>
            <Button type="submit" disabled={sending || !message.trim()}>
              {sending ? "보내는 중…" : "문의 보내기"}
            </Button>
          </footer>
        </form>
      </main>
      <ConfirmModal
        open={confirming}
        title="개발자에게 문의를 보낼까요?"
        description="작성한 내용과 계정 이메일, 요청자 ID가 개발자에게 전달돼요."
        confirmLabel="보내기"
        loading={sending}
        onConfirm={submit}
        onClose={() => {
          if (!sending) setConfirming(false);
        }}
      />
    </div>
  );
}

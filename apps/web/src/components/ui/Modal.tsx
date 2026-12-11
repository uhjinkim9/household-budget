"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { registerOverlay } from "./overlayNavigation";
import s from "./Modal.module.scss";
export function Modal({
  open,
  title,
  onClose,
  children,
  size = "default",
  compact = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  size?: "default" | "wide";
  compact?: boolean;
}) {
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useLayoutEffect(() => {
    if (open) return registerOverlay(() => close.current());
  }, [open]);
  if (!open) return null;
  return (
    <div
      className={s.backdrop}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        className={`${s.modal} ${size === "wide" ? s.wide : ""} ${compact ? s.compact : ""}`}
        role="dialog"
        aria-modal="true"
      >
        <header>
          <h2>{title}</h2>
          <button onClick={onClose} aria-label="닫기">
            ×
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

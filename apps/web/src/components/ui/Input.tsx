import { forwardRef, type InputHTMLAttributes } from "react";
import s from "./Input.module.scss";
export const Input = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement>
>(function Input({ className = "", ...p }, ref) {
  // Chromium에서 연도 네 자리를 입력하면 다음 날짜 칸으로 이동하도록 한다.
  const max = p.max ?? (p.type === "date" ? "9999-12-31" : undefined);
  return <input ref={ref} className={`${s.input} ${className}`} {...p} max={max} />;
});

"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type SelectHTMLAttributes,
} from "react";
import s from "./Select.module.scss";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
}

type NativeProps = SelectHTMLAttributes<HTMLSelectElement> & {
  options?: never;
  tone?: never;
  onValueChange?: never;
  width?: CSSProperties["width"];
};
type CustomProps = {
  options: SelectOption[];
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  tone?: "light" | "dark";
  width?: CSSProperties["width"];
  name?: string;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
};
export type SelectProps = NativeProps | CustomProps;

export function Select(props: SelectProps) {
  if ("options" in props && props.options)
    return <CustomSelect {...(props as CustomProps)} />;
  const { className = "", width, style, ...native } = props as NativeProps;
  return (
    <select
      className={`${s.select} ${className}`}
      style={{ ...style, width }}
      {...native}
    />
  );
}

function CustomSelect({
  options,
  value,
  onValueChange,
  placeholder = "선택해주세요",
  tone = "light",
  width,
  name,
  disabled,
  className = "",
  ...aria
}: CustomProps) {
  const [open, setOpen] = useState(false);
  const [menuOffset, setMenuOffset] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    function outside(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", key);
    };
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setMenuOffset(0);
      return;
    }
    function keepInsideViewport() {
      if (!root.current || !menu.current) return;
      const margin = 12;
      const rootRect = root.current.getBoundingClientRect();
      const menuWidth = menu.current.getBoundingClientRect().width;
      let nextOffset = 0;
      if (rootRect.left + menuWidth > window.innerWidth - margin)
        nextOffset = window.innerWidth - margin - rootRect.left - menuWidth;
      if (rootRect.left + nextOffset < margin)
        nextOffset = margin - rootRect.left;
      setMenuOffset(nextOffset);
    }
    keepInsideViewport();
    window.addEventListener("resize", keepInsideViewport);
    return () => window.removeEventListener("resize", keepInsideViewport);
  }, [open, options.length]);

  function choose(next: string) {
    onValueChange(next);
    setOpen(false);
  }
  function move(delta: number) {
    const index = Math.max(
      0,
      options.findIndex((option) => option.value === value),
    );
    const next = options[(index + delta + options.length) % options.length];
    if (next) onValueChange(next.value);
  }

  return (
    <div
      ref={root}
      className={`${s.custom} ${s[tone]} ${className}`}
      style={{ width }}
    >
      {name && <input type="hidden" name={name} value={value} />}
      <button
        type="button"
        className={s.trigger}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            open ? move(1) : setOpen(true);
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            open ? move(-1) : setOpen(true);
          }
        }}
        {...aria}
      >
        <span>{selected?.label ?? placeholder}</span>
        <i className={s.chevron} aria-hidden />
      </button>
      {open && (
        <div
          ref={menu}
          className={s.menu}
          role="listbox"
          style={{
            width: "var(--select-menu-width, max(100%, 220px))",
            maxWidth: "calc(100vw - 24px)",
            transform: `translateX(${menuOffset}px)`,
          }}
        >
          {options.map((option) => (
            <button
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={option.value === value ? s.selected : ""}
              key={option.value}
              onClick={() => choose(option.value)}
            >
              <span>
                <b>{option.label}</b>
                {option.description && <small>{option.description}</small>}
              </span>
              {option.value === value && <i>✓</i>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

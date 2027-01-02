'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import type { TransactionType } from '@/lib/types';
import calendarStyles from './BudgetCalendar.module.scss';
import s from './CreateMenu.module.scss';

const actions: Array<{ type: TransactionType; label: string; description: string; icon: string; tone: string }> = [
  { type: 'BALANCE', label: '예산', description: '현재 가진 금액 기록', icon: '₩', tone: 'balanceIcon' },
  { type: 'FIXED', label: '정기 지출', description: '매월 반복되는 지출', icon: '↻', tone: 'fixedIcon' },
  { type: 'VARIABLE', label: '일반 지출', description: '한 번 발생한 지출', icon: '⌁', tone: 'variableIcon' },
  { type: 'INCOME', label: '수입', description: '월급·용돈 등 들어온 돈', icon: '↗', tone: 'incomeIcon' },
];

export function CreateMenu({ onSelect, onChooseRecord }: {
  onSelect: (type: TransactionType) => void;
  onChooseRecord: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (event: MouseEvent) => !root.current?.contains(event.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  function select(type: TransactionType) { setOpen(false); onSelect(type); }
  return <div className={s.createMenu} ref={root}>
    <Button onClick={() => {
      if (window.matchMedia("(max-width: 600px)").matches) {
        setOpen(false);
        onChooseRecord();
      } else {
        setOpen(value => !value);
      }
    }}>＋ 내역 기록</Button>
    {open && <div className={s.dropdownPanel} role="menu">
      {actions.map(action => <button className={s.menuItem} role="menuitem" key={action.type} onClick={() => select(action.type)}>
        <i className={`${s.itemIcon} ${s[action.tone]}`}>{action.icon}</i>
        <span className={s.itemCopy}><b>{action.label}</b><small>{action.description}</small></span>
      </button>)}
    </div>}
  </div>;
}

export function RecordTypeSheet({ open, onClose, onSelect, onNote }: {
  open: boolean;
  onClose: () => void;
  onSelect: (type: TransactionType) => void;
  onNote: () => void;
}) {
  if (!open) return null;
  return (
    <Modal open compact title="기록 유형 선택" onClose={onClose}>
      <div className={calendarStyles.mobileCreateOptions}>
        {actions.map(({ type, label, description }) => (
          <Button type="button" variant="ghost" key={type} onClick={() => onSelect(type)}>
            <span><b>{label}</b><small>{description}</small></span>
          </Button>
        ))}
        <Button type="button" variant="ghost" onClick={onNote}>
          <span><b>메모/일기</b><small>그날의 소비 소회를 남겨요</small></span>
        </Button>
      </div>
    </Modal>
  );
}

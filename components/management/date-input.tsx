'use client';

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
} from 'react';
import { today } from '@/lib/management/domain';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  onChange?: (event: { target: { value: string } }) => void;
};
const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const label = (date: string) =>
  date ? date.split('-').reverse().join('/') : 'DD/MM/YYYY';

export function DateInput({
  value,
  defaultValue,
  onChange,
  name,
  min,
  max,
  required,
  disabled,
  id,
  ...props
}: Props) {
  const [internal, setInternal] = useState(String(defaultValue || ''));
  const selected = value === undefined ? internal : String(value);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState((selected || today()).slice(0, 7));
  const root = useRef<HTMLSpanElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const calendarId = useId();
  const [year, monthNumber] = month.split('-').map(Number);
  const first = new Date(0);
  first.setUTCFullYear(year, monthNumber - 1, 1);
  const last = new Date(0);
  last.setUTCFullYear(year, monthNumber, 0);
  const offset = (first.getUTCDay() + 6) % 7;
  const lower = Number(String(min || '1900').slice(0, 4));
  const upper = Number(String(max || '2100').slice(0, 4));
  const years = Array.from(
    { length: Math.max(upper, year) - Math.min(lower, year) + 1 },
    (_, i) => Math.min(lower, year) + i,
  );
  function close() {
    setOpen(false);
  }
  function choose(date: string) {
    setInternal(date);
    onChange?.({ target: { value: date } });
    close();
    trigger.current?.focus();
  }
  function move(amount: number) {
    const date = new Date(0);
    date.setUTCFullYear(year, monthNumber - 1 + amount, 1);
    const next = date.toISOString().slice(0, 7);
    if (Number(next.slice(0, 4)) >= lower && Number(next.slice(0, 4)) <= upper)
      setMonth(next);
  }
  useLayoutEffect(() => {
    if (!open || !popup.current) return;
    const panel = popup.current;
    panel.showPopover();
    const position = () => {
      const rect = trigger.current!.getBoundingClientRect();
      const width = Math.min(320, window.innerWidth - 16);
      const height = Math.min(panel.scrollHeight, window.innerHeight - 16);
      Object.assign(panel.style, {
        width: `${width}px`,
        left: `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`,
        top: `${Math.max(8, Math.min(rect.bottom + 5, window.innerHeight - height - 8))}px`,
      });
    };
    position();
    panel
      .querySelector<HTMLButtonElement>(
        'button[aria-pressed="true"], .calendar-days button:not(:disabled)',
      )
      ?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key, true);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      panel.hidePopover();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open]);
  return (
    <span
      className="calendar-field"
      ref={root}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) close();
      }}
    >
      <input
        type="date"
        className="calendar-validation"
        name={name}
        value={selected}
        min={min}
        max={max}
        required={required}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => choose(e.target.value)}
        onInvalid={() => {
          setMonth((selected || today()).slice(0, 7));
          setOpen(true);
        }}
      />
      <button
        type="button"
        id={id}
        ref={trigger}
        className="calendar-trigger"
        disabled={disabled}
        aria-label={props['aria-label'] || `Choose date: ${label(selected)}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={calendarId}
        onClick={() => {
          setMonth((selected || today()).slice(0, 7));
          setOpen(!open);
        }}
      >
        <span>{label(selected)}</span>
        <span aria-hidden="true">▦</span>
      </button>
      {open && (
        <div
          ref={popup}
          id={calendarId}
          popover="manual"
          role="dialog"
          aria-label="Choose date"
          className="calendar-popup"
        >
          <div className="calendar-navigation">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => move(-1)}
            >
              ‹
            </button>
            <select
              aria-label="Month"
              value={monthNumber}
              onChange={(e) =>
                setMonth(`${year}-${e.target.value.padStart(2, '0')}`)
              }
            >
              {months.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select
              aria-label="Year"
              value={year}
              onChange={(e) =>
                setMonth(
                  `${e.target.value}-${String(monthNumber).padStart(2, '0')}`,
                )
              }
            >
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => move(1)}
            >
              ›
            </button>
          </div>
          <div className="calendar-days">
            {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
              <span key={d}>{d}</span>
            ))}
            {Array.from({ length: offset }, (_, i) => (
              <span key={`blank-${i}`} />
            ))}
            {Array.from({ length: last.getUTCDate() }, (_, i) => {
              const date = `${month}-${String(i + 1).padStart(2, '0')}`;
              return (
                <button
                  type="button"
                  key={date}
                  aria-label={label(date)}
                  aria-pressed={selected === date}
                  disabled={
                    !!(
                      (min && date < String(min)) ||
                      (max && date > String(max))
                    )
                  }
                  onClick={() => choose(date)}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <div className="calendar-footer">
            {!required && (
              <button type="button" onClick={() => choose('')}>
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                close();
                trigger.current?.focus();
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </span>
  );
}

'use client';
import { DateInput } from './date-input';

import Link from 'next/link';
import { notify } from './notifications';
import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { today } from '@/lib/management/domain';
import type { PageResult } from '@/lib/management/types';

export class RequestError extends Error {
  constructor(
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = 'GET',
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const toastId =
    method !== 'GET' ? notify.loading('Saving changes…') : undefined;
  try {
    const response = await fetch(path, {
      method,
      cache: 'no-store',
      signal,
      headers:
        data !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: data !== undefined ? JSON.stringify(data) : undefined,
    });
    const result = await response.json().catch(() => ({
      error: 'The local server is unavailable. Restart npm run dev and retry.',
    }));
    if (!response.ok)
      throw new RequestError(result.error || 'Request failed.', result.details);
    if (method !== 'GET') {
      notify.success(
        path.startsWith('/api/volunteers')
          ? method === 'POST'
            ? 'A new volunteer has been registered successfully.'
            : 'Volunteer information has been updated successfully.'
          : path.startsWith('/api/events')
            ? method === 'POST'
              ? 'A new event has been created successfully.'
              : 'Event information has been updated successfully.'
            : path.startsWith('/api/attendance/classification')
              ? 'Attendance payment classifications have been updated successfully.'
              : path.startsWith('/api/attendance')
                ? method === 'DELETE'
                  ? 'Attendance has been removed successfully.'
                  : method === 'POST'
                    ? 'Attendance has been recorded successfully.'
                    : 'Attendance has been corrected successfully.'
                : 'The operation completed successfully.',
        { id: toastId },
      );
      window.dispatchEvent(new Event('voluntrack:changed'));
      try {
        localStorage.setItem('voluntrack:changed', String(Date.now()));
      } catch {}
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('voluntrack');
        channel.postMessage('changed');
        channel.close();
      }
    }
    return result as T;
  } catch (error) {
    if (toastId !== undefined) notify.dismiss(toastId);
    throw error;
  }
}
export function useResource<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout>;
    const listener = () => {
      clearTimeout(pending);
      pending = setTimeout(refresh, 30);
    };
    const storage = (event: StorageEvent) => {
      if (event.key === 'voluntrack:changed') listener();
    };
    window.addEventListener('storage', storage);
    const channel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel('voluntrack')
        : null;
    if (channel) channel.onmessage = listener;
    window.addEventListener('voluntrack:changed', listener);
    return () => {
      clearTimeout(pending);
      channel?.close();
      window.removeEventListener('storage', storage);
      window.removeEventListener('voluntrack:changed', listener);
    };
  }, [refresh]);
  useEffect(() => {
    if (!url) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api<T>(url, 'GET', undefined, controller.signal)
      .then((result) => {
        setData(result);
        setLoading(false);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [url, version]);
  return { data, error, loading, refresh };
}
export function useDebounce(value: string) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), 220);
    return () => clearTimeout(t);
  }, [value]);
  return v;
}
export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const links = [
    ['/', 'Dashboard', '◫'],
    ['/volunteers', 'Volunteers', '♧'],
    ['/events', 'Events', '▦'],
    ['/attendance', 'Attendance Entry', '＋'],
    ['/attendance/records', 'Attendance Records', '☷'],
    ['/leaderboard', 'Leaderboard', '♜'],
    ['/allocation', 'Duty Allocation', '⇄'],
  ];
  const active = (href: string) =>
    href === '/' || href === '/attendance'
      ? path === href
      : path.startsWith(href);
  return (
    <div className="management-shell">
      <aside className="management-sidebar">
        <Link className="management-brand" href="/">
          <span>V</span>VolunTrack<span className="brand-point">.</span>
        </Link>
        <div className="workspace-block">
          <strong>Management workspace</strong>
          <small>People · Events · Attendance</small>
        </div>
        <p className="nav-title">MANAGE YOUR COMMUNITY</p>
        <nav aria-label="Main navigation">
          {links.map(([href, label, symbol]) => (
            <Link
              key={href}
              href={href}
              className={active(href) ? 'selected' : ''}
              aria-current={active(href) ? 'page' : undefined}
            >
              <span aria-hidden="true">{symbol}</span>
              {label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-note">
          <strong>Every duty day matters.</strong>
          <p>Accurate records. Lasting impact.</p>
        </div>
        <div className="local-status">
          <i />
          Local development only
        </div>
      </aside>
      <div className="management-main">
        <header className="management-topbar">
          <span>
            Management <span className="muted">/</span>{' '}
            {links.find(([href]) => active(href))?.[1] || 'Profile'}
          </span>
          <span className="privacy-tag">Private management data</span>
        </header>
        <div className="development-banner">
          Local workspace · Access control is not implemented. Do not expose
          this server publicly.
        </div>
        <main className="management-content">{children}</main>
        <footer className="management-footer">
          VolunTrack · Attendance is the source of truth
          <span>Calendar dates: Asia/Dhaka · Weeks start Monday</span>
        </footer>
      </div>
    </div>
  );
}
export function Heading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <p className="eyebrow">VOLUNTRACK MANAGEMENT</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export function Alert({
  message,
  success = false,
  warning = false,
}: {
  message?: string;
  success?: boolean;
  warning?: boolean;
}) {
  useEffect(() => {
    if (message && !success) {
      (warning ? notify.warning : notify.error)(message, { id: message });
    }
  }, [message, success, warning]);
  return message ? (
    <div
      className={`message ${success ? 'success' : 'error'}`}
      role={success ? 'status' : 'alert'}
    >
      {message}
    </div>
  ) : null;
}
export function Loading({
  compact = false,
  label = 'Loading records…',
}: {
  compact?: boolean;
  label?: string;
}) {
  return (
    <div
      className={`data-loader${compact ? ' data-loader-compact' : ''}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="data-loader-symbol" aria-hidden="true">
        <span className="data-loader-ring" />
        <span className="data-loader-monogram">V</span>
      </span>
      <div className="data-loader-copy">
        <strong>{label}</strong>
        {!compact && <span>Bringing your workspace up to date</span>}
      </div>
      {!compact && (
        <span className="data-loader-track" aria-hidden="true">
          <span />
        </span>
      )}
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">▤</span>
      {children}
    </div>
  );
}
export function Panel({
  title,
  children,
  action,
}: {
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="panel">
      {title && (
        <div className="panel-heading">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function Table({
  headers,
  children,
}: {
  headers: string[];
  children: ReactNode;
}) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function Badge({ status }: { status: string }) {
  return (
    <span
      className={`badge ${['Active', 'Ongoing'].includes(status) ? 'green' : status === 'Completed' ? 'blue' : 'gray'}`}
    >
      {status}
    </span>
  );
}
export function Avatar({
  name,
  image,
  large = false,
}: {
  name: string;
  image?: string;
  large?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [image]);
  // Local raster data only; no third-party image requests carrying private data.
  return image && !broken ? (
    <img
      className={`avatar ${large ? 'large' : ''}`}
      src={image}
      alt={name}
      onError={() => setBroken(true)}
    />
  ) : (
    <span
      className={`avatar ${large ? 'large' : ''}`}
      aria-label={`${name} avatar`}
    >
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((n) => n[0])
        .join('')
        .toUpperCase()}
    </span>
  );
}
export function Person({
  person,
}: {
  person: {
    _id: string;
    fullName: string;
    misId: string | null;
    profileImage?: string;
  };
}) {
  return (
    <Link className="person" href={`/volunteers/${person._id}`}>
      <Avatar name={person.fullName} image={person.profileImage} />
      <span>
        <strong>{person.fullName}</strong>
        <small>{person.misId || 'MIS pending'}</small>
      </span>
    </Link>
  );
}
export function Pager({
  result,
  onPage,
}: {
  result: Pick<PageResult<unknown>, 'total' | 'page' | 'limit'>;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(result.total / result.limit));
  return (
    <div className="pagination">
      <span>
        {result.total} records · Page {result.page} of {pages}
      </span>
      <div>
        <button
          className="button secondary"
          disabled={result.page <= 1}
          onClick={() => onPage(result.page - 1)}
        >
          Previous
        </button>
        <button
          className="button secondary"
          disabled={result.page >= pages}
          onClick={() => onPage(result.page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
export function Modal({
  title,
  onClose,
  children,
  busy = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      className="modal"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="modal-heading">
        <h2>{title}</h2>
        <button
          type="button"
          aria-label="Close dialog"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Stats({ items }: { items: [string, number | string][] }) {
  return (
    <div className="stats-grid">
      {items.map(([label, value]) => (
        <div className="stat-card" key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function DateFilters({
  params,
  setParams,
  events,
}: {
  params: Record<string, string>;
  setParams: (params: Record<string, string>) => void;
  events?: { _id: string; name: string }[];
}) {
  const set = (key: string, value: string) =>
    setParams({ ...params, [key]: value, page: '1' });
  const period = params.period || 'all';
  return (
    <div className="date-filters">
      <Field label="Period">
        <select value={period} onChange={(e) => set('period', e.target.value)}>
          <option value="all">All time</option>
          <option value="month">Current month</option>
          <option value="week">Current week</option>
          <option value="specific">Month & year</option>
          <option value="year">Specific year</option>
          <option value="specificWeek">Specific week</option>
          <option value="custom">Custom range</option>
        </select>
      </Field>
      {period === 'specific' && (
        <Field label="Month">
          <input
            type="month"
            value={params.month || today().slice(0, 7)}
            onChange={(e) => set('month', e.target.value)}
          />
        </Field>
      )}
      {period === 'year' && (
        <Field label="Year">
          <input
            type="number"
            min="1900"
            max="9999"
            value={params.year || today().slice(0, 4)}
            onChange={(e) => set('year', e.target.value)}
          />
        </Field>
      )}
      {period === 'specificWeek' && (
        <Field label="A date in the week">
          <DateInput
            value={params.weekDate || today()}
            onChange={(e) => set('weekDate', e.target.value)}
          />
        </Field>
      )}
      {period === 'custom' && (
        <>
          <Field label="From">
            <DateInput
              value={params.from || ''}
              onChange={(e) => set('from', e.target.value)}
            />
          </Field>
          <Field label="Through">
            <DateInput
              value={params.to || ''}
              onChange={(e) => set('to', e.target.value)}
            />
          </Field>
        </>
      )}
      {events && (
        <Field label="Event">
          <select
            value={params.eventId || ''}
            onChange={(e) => set('eventId', e.target.value)}
          >
            <option value="">All events</option>
            {events.map((e) => (
              <option key={e._id} value={e._id}>
                {e.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <button
        className="button secondary filter-reset"
        onClick={() => setParams({ period: 'all', page: '1' })}
      >
        Reset filters
      </button>
    </div>
  );
}
export function queryString(params: Record<string, string>) {
  return new URLSearchParams(
    Object.entries(params).filter(([, value]) => value !== ''),
  ).toString();
}
export function displayDate(value?: string | null) {
  return value
    ? new Date(value.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : '—';
}

export function PaymentBadge({ value }: { value?: string | null }) {
  return (
    <span
      className={`badge ${value === 'paid' ? 'blue' : value === 'unpaid' ? 'green' : 'amber'}`}
    >
      {value === 'paid'
        ? 'Paid'
        : value === 'unpaid'
          ? 'Unpaid'
          : 'Unclassified'}
    </span>
  );
}
export function PaymentFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label="Filter by payment type"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">All events</option>
      <option value="paid">Paid events only</option>
      <option value="unpaid">Unpaid events only</option>
      <option value="unclassified">Unclassified only</option>
    </select>
  );
}
export function MonthControl({
  selected,
  current,
  onChange,
}: {
  selected: string;
  current?: string;
  onChange: (month: string) => void;
}) {
  return (
    <div className="month-control">
      <Field label="Month and year">
        <input
          type="month"
          value={selected || current || ''}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
      <button className="button secondary" onClick={() => onChange('')}>
        Current month
      </button>
      <span className="muted">
        {selected
          ? 'Historical / selected month'
          : 'Live current month · Asia/Dhaka'}
      </span>
    </div>
  );
}

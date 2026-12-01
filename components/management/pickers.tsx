'use client';
import { useEffect, useRef, useId, useState, type ReactNode } from 'react';
import type {
  PageResult,
  Volunteer,
  VolunteerEvent,
  AttendanceCandidate,
  EventLocation,
} from '@/lib/management/types';
import { Alert, Loading, useDebounce, useResource } from './ui';
function Picker<T extends { _id: string }>({
  label,
  endpoint,
  options,
  selected,
  title,
  subtitle,
  onSelect,
  onClear,
  extra,
  isDisabled,
  multiple = false,
}: {
  label: string;
  endpoint?: string;
  options?: T[];
  selected?: T | null;
  title: (item: T) => string;
  subtitle?: (item: T) => string;
  onSelect: (item: T) => void;
  onClear?: () => void;
  extra?: (item: T) => ReactNode;
  isDisabled?: (item: T) => boolean;
  multiple?: boolean;
}) {
  const [q, setQ] = useState(''),
    [open, setOpen] = useState(false),
    [page, setPage] = useState(1),
    [index, setIndex] = useState(0);
  const root = useRef<HTMLDivElement>(null),
    overlay = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || selected) return;
    const popup = overlay.current;
    if (!popup) return;
    popup.showPopover();
    const position = () => {
      const rect = root.current?.getBoundingClientRect();
      if (!rect) return;
      const below = innerHeight - rect.bottom - 8,
        above = rect.top - 8;
      const height = Math.min(260, Math.max(below, above));
      Object.assign(popup.style, {
        left: `${Math.max(8, Math.min(rect.left, innerWidth - rect.width - 8))}px`,
        width: `${Math.min(rect.width, innerWidth - 16)}px`,
        maxHeight: `${Math.max(0, height)}px`,
        top: below >= Math.min(260, above) ? `${rect.bottom + 4}px` : 'auto',
        bottom:
          below >= Math.min(260, above)
            ? 'auto'
            : `${innerHeight - rect.top + 4}px`,
      });
    };
    position();
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      popup.hidePopover();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, selected]);
  const query = useDebounce(q),
    listId = useId();
  const {
    data: remote,
    loading,
    error,
  } = useResource<PageResult<T>>(
    open && endpoint
      ? `${endpoint}${endpoint.includes('?') ? '&' : '?'}q=${encodeURIComponent(query)}&limit=20&page=${page}`
      : null,
  );
  const matching = options?.filter((item) =>
    title(item).toLowerCase().includes(q.trim().toLowerCase()),
  );
  const data = matching
    ? {
        items: matching.slice((page - 1) * 20, page * 20),
        total: matching.length,
      }
    : remote;
  function choose(item: T) {
    if (isDisabled?.(item)) return;
    onSelect(item);
    setQ('');
    setPage(1);
    setIndex(0);
    setOpen(multiple);
    if (multiple) root.current?.querySelector('input')?.focus();
  }
  if (selected)
    return (
      <div className="picker-selected">
        <span>
          <strong>{title(selected)}</strong>
          {subtitle && <small className="muted"> · {subtitle(selected)}</small>}
        </span>
        {onClear && (
          <button type="button" aria-label={`Clear ${label}`} onClick={onClear}>
            ×
          </button>
        )}
      </div>
    );
  return (
    <div className="search-picker" ref={root}>
      <input
        role="combobox"
        aria-label={label}
        aria-controls={listId}
        aria-expanded={open}
        aria-autocomplete="list"
        aria-activedescendant={
          open && data?.items[index] ? `${listId}-${index}` : undefined
        }
        placeholder={label}
        value={q}
        onClick={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(1);
          setIndex(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setIndex((i) =>
              Math.min(i + 1, Math.max(0, (data?.items.length || 1) - 1)),
            );
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setIndex((i) => Math.max(i - 1, 0));
          }
          if (e.key === 'Enter' && open && data?.items[index]) {
            e.preventDefault();
            choose(data.items[index]);
          }
        }}
      />
      {open && (
        <div className="search-results" ref={overlay} popover="manual">
          <Alert message={error} />
          <div role="listbox" id={listId} aria-label={label}>
            {endpoint && loading ? (
              <Loading compact label="Finding records…" />
            ) : data?.items.length ? (
              data.items.map((item, i) => (
                <button
                  type="button"
                  disabled={isDisabled?.(item)}
                  role="option"
                  id={`${listId}-${i}`}
                  aria-selected={i === index}
                  className={i === index ? 'focused-option' : ''}
                  key={item._id}
                  onClick={() => choose(item)}
                >
                  <span>
                    <strong>{title(item)}</strong>
                    {subtitle && <small>{subtitle(item)}</small>}
                    {extra?.(item)}
                  </span>
                  <span aria-hidden="true">＋</span>
                </button>
              ))
            ) : (
              <p className="note" style={{ padding: 12 }}>
                No matching records.
              </p>
            )}
          </div>
          {data && data.total > 20 && (
            <div className="picker-pagination">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => {
                  setPage((p) => p - 1);
                  setIndex(0);
                }}
              >
                Previous
              </button>
              <small>
                {page} / {Math.ceil(data.total / 20)}
              </small>
              <button
                type="button"
                disabled={page * 20 >= data.total}
                onClick={() => {
                  setPage((p) => p + 1);
                  setIndex(0);
                }}
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
export function LocationPicker({
  locations,
  selected,
  onSelect,
}: {
  locations: EventLocation[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const options = locations.map((location) => ({
    ...location,
    _id: location.id,
  }));
  return (
    <Picker
      label="Search and select a location…"
      options={options.filter((location) => !location.retiredOn)}
      selected={options.find((location) => location.id === selected)}
      title={(location) => location.name}
      subtitle={(location) => (location.retiredOn ? 'Retired' : 'Location')}
      onSelect={(location) => onSelect(location.id)}
      onClear={() => onSelect('')}
    />
  );
}
export function EventPicker({
  selected,
  onSelect,
  onClear,
  historical = false,
  all = false,
}: {
  selected?: VolunteerEvent | null;
  onSelect: (e: VolunteerEvent) => void;
  onClear?: () => void;
  historical?: boolean;
  all?: boolean;
}) {
  return (
    <Picker
      label="Search and select an event…"
      endpoint={
        all
          ? '/api/events'
          : historical
            ? '/api/events?attendance=historical'
            : '/api/events?status=Ongoing'
      }
      selected={selected}
      onSelect={onSelect}
      onClear={onClear}
      title={(e: VolunteerEvent) => e.name}
      subtitle={(e) =>
        `${e.status} · ${e.paymentType === 'paid' ? 'Paid Event' : e.paymentType === 'unpaid' ? 'Unpaid Event' : 'Unclassified'}${e.multipleLocations ? ' · Multiple locations' : e.location ? ' · ' + e.location : ''}`
      }
    />
  );
}
export function VolunteerPicker({
  onSelect,
  selected,
  onClear,
  attendanceDate,
  eventId,
  selectedIds,
}: {
  onSelect: (v: Volunteer) => void;
  selected?: Volunteer | null;
  onClear?: () => void;
  attendanceDate?: string;
  eventId?: string;
  selectedIds?: string[];
}) {
  const contextual = !!attendanceDate;
  const endpoint =
    '/api/volunteers?status=Active' +
    (contextual
      ? `&attendanceDate=${attendanceDate}&eventId=${eventId || ''}`
      : '');
  return (
    <Picker
      label="Search name, MIS ID, or contact number…"
      endpoint={endpoint}
      multiple={!!selectedIds}
      onSelect={onSelect}
      selected={selected}
      onClear={onClear}
      title={(v: Volunteer) => v.fullName}
      subtitle={(v) => `${v.misId || 'MIS pending'} · ${v.contactNumber}`}
      isDisabled={(v) =>
        !!selectedIds?.includes(v._id) ||
        (contextual && !!(v as AttendanceCandidate).alreadyAttended)
      }
      extra={(v) => {
        if (!contextual) return null;
        const c = v as AttendanceCandidate;
        return (
          <>
            <small className="candidate-stats">
              {attendanceDate?.slice(0, 7)}: {c.totalDutyDays} total ·{' '}
              {c.paidDutyDays} paid · {c.unpaidDutyDays} unpaid ·{' '}
              {c.totalDistinctEvents} events · {c.selectedEventDutyDays} days in
              selected event
            </small>
            {c.unclassifiedDutyDays > 0 && (
              <small className="classification-warning">
                {c.unclassifiedDutyDays} unclassified days — totals may be
                incomplete
              </small>
            )}
            <small
              className={c.alreadyAttended ? 'classification-warning' : ''}
            >
              {c.alreadyAttended
                ? `Already attended ${c.existingAttendance[0]?.eventName || 'an event'} on ${attendanceDate}`
                : `No attendance recorded on ${attendanceDate}`}
            </small>
          </>
        );
      }}
    />
  );
}

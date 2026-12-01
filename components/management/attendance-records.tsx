'use client';
import { DateInput } from './date-input';
import { confirmDestructive } from './notifications';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import type {
  AttendanceRecord,
  PageResult,
  Volunteer,
  VolunteerEvent,
} from '@/lib/management/types';
import { today } from '@/lib/management/domain';
import {
  Alert,
  api,
  DateFilters,
  displayDate,
  Empty,
  Field,
  Heading,
  Loading,
  Modal,
  Pager,
  Panel,
  Person,
  PaymentBadge,
  PaymentFilter,
  queryString,
  RequestError,
  Table,
  useDebounce,
  useResource,
} from './ui';
import { EventPicker, LocationPicker, VolunteerPicker } from './pickers';
import { ConflictMessage } from './attendance-entry';
function Correction({
  record,
  onClose,
}: {
  record: AttendanceRecord;
  onClose: () => void;
}) {
  const [event, setEvent] = useState<VolunteerEvent | null>(record.event),
    [locationId, setLocationId] = useState(record.locationId || ''),
    [volunteer, setVolunteer] = useState<Volunteer | null>(record.volunteer),
    [day, setDay] = useState(record.attendanceDate),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<RequestError | null>(null),
    [payment, setPayment] = useState(record.paymentType || ''),
    [confirmed, setConfirmed] = useState(false),
    [note, setNote] = useState('');
  const paymentChanged =
    payment !== (record.paymentType || '') ||
    (!!event && event._id !== record.eventId);
  const sameEvent = event?._id === record.eventId;
  const sameVolunteer = volunteer?._id === record.volunteerId;
  const canKeepUnassigned =
    sameEvent &&
    sameVolunteer &&
    day === record.attendanceDate &&
    !record.locationId;
  const needsLocation =
    event?.multipleLocations && !locationId && !canKeepUnassigned;
  async function save() {
    if (!event || !volunteer) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/attendance/${record._id}`, 'PATCH', {
        volunteerId: volunteer._id,
        eventId: event._id,
        attendanceDate: day,
        ...(event.multipleLocations && { locationId: locationId || null }),
        ...(paymentChanged
          ? {
              paymentType: payment,
              confirmPaymentType: confirmed,
              classificationNote: note,
            }
          : {}),
      });
      onClose();
    } catch (e) {
      setError(e as RequestError);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Correct attendance record" onClose={onClose} busy={busy}>
      <div className="form">
        <p className="form-note">
          Corrections must satisfy the same daily uniqueness and event date
          rules. Existing inactive profiles can retain their historical
          attendance.
        </p>
        <ConflictMessage error={error} />
        <Field label="Volunteer">
          <VolunteerPicker
            selected={volunteer}
            onSelect={setVolunteer}
            onClear={() => setVolunteer(null)}
          />
        </Field>
        <Field label="Event">
          <EventPicker
            historical
            selected={event}
            onSelect={(selected) => {
              setEvent(selected);
              setLocationId(
                selected._id === record.eventId ? record.locationId || '' : '',
              );
            }}
            onClear={() => {
              setEvent(null);
              setLocationId('');
            }}
          />
        </Field>
        {event?.multipleLocations ? (
          <div className="field">
            <span>{canKeepUnassigned ? 'Location' : 'Location *'}</span>
            <LocationPicker
              key={event._id}
              locations={event.locations ?? []}
              selected={locationId}
              onSelect={setLocationId}
            />
          </div>
        ) : sameEvent && record.locationName ? (
          <p className="note">Recorded location: {record.locationName}</p>
        ) : null}
        <Field label="Attendance date">
          <DateInput
            max={today()}
            required
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </Field>
        <Field
          label="Historical payment snapshot"
          hint="Changing the event or date does not silently change this classification. Confirm any classification change explicitly."
        >
          <select
            value={payment}
            onChange={(e) => {
              setPayment(e.target.value);
              setConfirmed(false);
            }}
          >
            <option value="">Unclassified</option>
            <option value="paid">Paid</option>
            <option value="unpaid">Unpaid</option>
          </select>
        </Field>
        {paymentChanged && (
          <>
            <Field label="Reason / evidence for historical classification *">
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                required
                maxLength={500}
              />
            </Field>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              I confirm this payment type applied to this duty.
            </label>
          </>
        )}
        {!!record.paymentHistory?.length && (
          <details className="note">
            <summary>Classification change history</summary>
            {record.paymentHistory.map((h, i) => (
              <p key={i}>
                {displayDate(h.changedAt)}: {h.from || 'Unclassified'} → {h.to}.{' '}
                {h.note}
              </p>
            ))}
          </details>
        )}
        <div className="form-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="button primary"
            disabled={
              busy ||
              !event ||
              !volunteer ||
              !day ||
              needsLocation ||
              (paymentChanged && (!payment || !confirmed || !note.trim()))
            }
            onClick={() => void save()}
          >
            {busy ? 'Saving…' : 'Save correction'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
export function AttendanceRecords() {
  const initial = useSearchParams();
  const [filters, setFilters] = useState<Record<string, string>>({
      period: 'all',
      page: '1',
      eventId: initial.get('eventId') || '',
      volunteerId: initial.get('volunteerId') || '',
      date: initial.get('date') || '',
    }),
    [q, setQ] = useState(''),
    [event, setEvent] = useState<VolunteerEvent | null>(null),
    [editing, setEditing] = useState<AttendanceRecord | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [selected, setSelected] = useState<AttendanceRecord[]>([]),
    [classifying, setClassifying] = useState(false);
  const query = useDebounce(q),
    {
      data,
      error: loadError,
      loading,
    } = useResource<PageResult<AttendanceRecord>>(
      `/api/attendance?${queryString({ ...filters, q: query })}`,
    );
  const linkedEvent = useResource<VolunteerEvent>(
    filters.eventId && !event ? `/api/events/${filters.eventId}` : null,
  );
  async function remove(deleting: AttendanceRecord) {
    if (
      busy ||
      !(await confirmDestructive(
        'Remove this attendance record?',
        `${deleting.volunteer.fullName} · ${deleting.event.name} · ${displayDate(deleting.attendanceDate)}. This removes one duty day and updates all contribution totals. The volunteer and event are preserved.`,
      ))
    )
      return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/attendance/${deleting._id}`, 'DELETE');
      setNotice(
        'Attendance removed. All contribution totals have been recalculated.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        title="Attendance Records"
        description="Review daily lists, correct mistakes, and preserve an accurate service history."
        action={
          <Link className="button primary" href="/attendance/records/add">
            ＋ Add missed attendance
          </Link>
        }
      />
      <Alert message={notice} success />
      <Alert message={loadError || error} />
      <DateFilters
        params={filters}
        setParams={(params) => setFilters({ ...params, date: '' })}
      />
      <div className="toolbar">
        <PaymentFilter
          value={filters.paymentType || ''}
          onChange={(value) => {
            setFilters((f) => ({ ...f, paymentType: value, page: '1' }));
            setSelected([]);
          }}
        />
        <input
          className="search"
          aria-label="Search attendance by volunteer"
          placeholder="Search volunteer name, MIS ID, or contact…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setFilters((f) => ({ ...f, page: '1' }));
          }}
        />
        <Field label="Exact attendance date">
          <DateInput
            max={today()}
            value={filters.date || ''}
            onChange={(e) =>
              setFilters((f) => ({ ...f, date: e.target.value, page: '1' }))
            }
          />
        </Field>
        <div style={{ minWidth: 260, flex: 1 }}>
          <EventPicker
            all
            selected={filters.eventId ? event || linkedEvent.data : null}
            onSelect={(e) => {
              setEvent(e);
              setFilters((f) => ({ ...f, eventId: e._id, page: '1' }));
            }}
            onClear={() => {
              setEvent(null);
              setFilters((f) => ({ ...f, eventId: '', page: '1' }));
            }}
          />
        </div>
      </div>
      {filters.volunteerId && (
        <p className="note">
          Showing one volunteer’s records.{' '}
          <button
            className="text-button"
            onClick={() =>
              setFilters((f) => ({ ...f, volunteerId: '', page: '1' }))
            }
          >
            Show all volunteers
          </button>
        </p>
      )}
      {filters.date && (
        <p className="note">
          Exact date takes precedence over the reporting period.
        </p>
      )}
      <div className="toolbar">
        <button
          className="button secondary"
          disabled={!selected.length}
          onClick={() => setClassifying(true)}
        >
          Classify {selected.length} selected historical records
        </button>
        {!!selected.length && (
          <button className="text-button" onClick={() => setSelected([])}>
            Clear selection
          </button>
        )}
        <span className="muted">
          Only unclassified attendance can be selected for bulk classification.
        </span>
      </div>
      <Panel
        title="Attendance register"
        action={<span className="muted">{data?.total || 0} duty records</span>}
      >
        {loading ? (
          <Loading />
        ) : data?.items.length ? (
          <>
            <Table
              headers={[
                'Select',
                'Date',
                'Volunteer',
                'Event',
                'Contact number',
                'Payment snapshot',
                'Actions',
              ]}
            >
              {data.items.map((record) => (
                <tr key={record._id}>
                  <td>
                    {!['paid', 'unpaid'].includes(record.paymentType || '') && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${record.volunteer.fullName} on ${record.attendanceDate}`}
                        checked={selected.some((r) => r._id === record._id)}
                        onChange={(e) =>
                          setSelected((rows) =>
                            e.target.checked
                              ? [
                                  ...rows.filter((r) => r._id !== record._id),
                                  record,
                                ]
                              : rows.filter((r) => r._id !== record._id),
                          )
                        }
                      />
                    )}
                  </td>
                  <td>{displayDate(record.attendanceDate)}</td>
                  <td>
                    <Person person={record.volunteer} />
                  </td>
                  <td>
                    <Link
                      className="record-link"
                      href={`/events/${record.eventId}`}
                    >
                      {record.event.name}
                    </Link>
                    {record.locationName && (
                      <div className="muted">{record.locationName}</div>
                    )}
                  </td>
                  <td>{record.volunteer.contactNumber}</td>
                  <td>
                    <PaymentBadge value={record.paymentType} />
                  </td>
                  <td>
                    <div className="inline-actions">
                      <button
                        className="text-button"
                        onClick={() => setEditing(record)}
                      >
                        Correct
                      </button>
                      <button
                        className="text-button"
                        style={{ color: '#b06c58' }}
                        disabled={busy}
                        onClick={() => void remove(record)}
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
            <Pager
              result={data}
              onPage={(page) =>
                setFilters((f) => ({ ...f, page: String(page) }))
              }
            />
          </>
        ) : (
          <Empty>No attendance records match these filters.</Empty>
        )}
      </Panel>
      {classifying && (
        <Classification
          records={selected}
          onClose={() => setClassifying(false)}
          onSaved={() => {
            setClassifying(false);
            setSelected([]);
            setNotice(
              'Historical payment snapshots classified. Monthly statistics have been recalculated.',
            );
          }}
        />
      )}{' '}
      {editing && (
        <Correction record={editing} onClose={() => setEditing(null)} />
      )}{' '}
    </>
  );
}

function Classification({
  records,
  onClose,
  onSaved,
}: {
  records: AttendanceRecord[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState(''),
    [note, setNote] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    try {
      await api('/api/attendance/classification', 'POST', {
        attendanceIds: records.map((r) => r._id),
        paymentType: type,
        classificationNote: note,
        confirmed,
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Confirm historical payment classification"
      onClose={onClose}
      busy={busy}
    >
      <div className="form">
        <Alert message={error} />
        <p className="form-note">
          Apply one verified payment type to these {records.length} unclassified
          records. All selected records change together. Already classified
          records are never overwritten by this workflow.
        </p>
        <div className="classification-review">
          {records.map((r) => (
            <p key={r._id}>
              {r.volunteer.fullName} · {r.attendanceDate} · {r.event.name}
            </p>
          ))}
        </div>
        <Field label="Applicable historical type *">
          <select
            required
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setConfirmed(false);
            }}
          >
            <option value="">Choose a classification</option>
            <option value="paid">Paid</option>
            <option value="unpaid">Unpaid</option>
          </select>
        </Field>
        <Field label="Reason / evidence *">
          <textarea
            required
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Explain how this historical classification was confirmed."
          />
        </Field>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          I reviewed these dates and confirm the selected classification.
        </label>
        <div className="form-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="button primary"
            disabled={busy || !type || !note.trim() || !confirmed}
            onClick={() => void save()}
          >
            {busy ? 'Applying…' : 'Classify selected records'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

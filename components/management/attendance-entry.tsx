'use client';
import { DateInput } from './date-input';
import { confirmDestructive, notify } from './notifications';
import Link from 'next/link';
import { useState } from 'react';
import type { Volunteer, VolunteerEvent } from '@/lib/management/types';
import { today } from '@/lib/management/domain';
import {
  Alert,
  api,
  Empty,
  Field,
  Heading,
  Panel,
  Person,
  RequestError,
  Table,
  PaymentBadge,
} from './ui';
import { EventPicker, LocationPicker, VolunteerPicker } from './pickers';
export type Conflict = {
  volunteerId: string;
  fullName: string;
  eventId: string;
  eventName: string;
  attendanceDate: string;
  locationName?: string;
};
export function ConflictMessage({ error }: { error: RequestError | null }) {
  const details = error?.details as
    | {
        conflicts?: Conflict[];
        inactive?: { volunteerId: string; fullName: string }[];
      }
    | undefined;
  return (
    <>
      {error && <Alert message={error.message} />}{' '}
      {!!details?.conflicts?.length && (
        <div className="conflict-list">
          <h3>Existing attendance — no changes saved</h3>
          <ul>
            {details.conflicts.map((c) => (
              <li key={c.volunteerId}>
                <strong>{c.fullName}</strong> · {c.attendanceDate} ·{' '}
                <Link className="record-link" href={`/events/${c.eventId}`}>
                  {c.eventName}
                </Link>
                {c.locationName && ` · ${c.locationName}`}
              </li>
            ))}
          </ul>
          <p className="note">
            Remove these volunteers from the batch or correct their existing
            records first.
          </p>
        </div>
      )}
      {!!details?.inactive?.length && (
        <div className="conflict-list">
          Inactive volunteers:{' '}
          {details.inactive.map((v) => v.fullName).join(', ')}
        </div>
      )}
    </>
  );
}
export function AttendanceEntry({
  historical = false,
}: {
  historical?: boolean;
}) {
  const [day, setDay] = useState(today),
    [event, setEvent] = useState<VolunteerEvent | null>(null),
    [locationId, setLocationId] = useState(''),
    [selected, setSelected] = useState<Volunteer[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<RequestError | null>(null),
    [notice, setNotice] = useState(''),
    [historicalPayment, setHistoricalPayment] = useState(''),
    [confirmPayment, setConfirmPayment] = useState(false);
  const conflicts =
    (error?.details as { conflicts?: Conflict[] })?.conflicts || [];
  async function submit() {
    if (
      !event ||
      !selected.length ||
      (event.multipleLocations && !locationId)
    ) {
      notify.warning(
        'Select an event, any required location, and at least one volunteer.',
      );
      return;
    }
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      const result = await api<{ saved: number }>('/api/attendance', 'POST', {
        eventId: event._id,
        attendanceDate: day,
        volunteerIds: selected.map((v) => v._id),
        historical,
        expectedPaymentType: event.paymentType,
        ...(event.multipleLocations && { locationId }),
        ...(historicalPayment
          ? {
              paymentType: historicalPayment,
              confirmPaymentType: confirmPayment,
            }
          : {}),
      });
      setNotice(
        `${result.saved} attendance records saved for ${event.name} on ${day}. All profiles and statistics have been updated.`,
      );
      setSelected([]);
    } catch (e) {
      setError(e as RequestError);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        title={historical ? 'Add missed attendance' : 'Attendance Entry'}
        description="Choose one event and date, prepare the full list, then submit everyone together."
        action={
          <Link className="button secondary" href="/attendance/records">
            View attendance records
          </Link>
        }
      />
      {historical && (
        <p className="note">
          Historical entry supports ongoing and completed events. Inactive
          volunteers still cannot receive new attendance.
        </p>
      )}
      <Alert message={notice} success />
      <ConflictMessage error={error} />
      <fieldset className="entry-fieldset" disabled={busy}>
        <Panel title="Prepare daily attendance">
          <div className="entry-top">
            <Field label="Attendance date *">
              <DateInput
                required
                max={today()}
                value={day}
                onChange={(e) => {
                  setDay(e.target.value);
                  setError(null);
                  setNotice('');
                  setHistoricalPayment('');
                  setConfirmPayment(false);
                }}
              />
            </Field>
            <div className="field">
              <span>{historical ? 'Event *' : 'Ongoing event *'}</span>
              <EventPicker
                historical={historical}
                selected={event}
                onSelect={(e) => {
                  setEvent(e);
                  setLocationId('');
                  setError(null);
                  setNotice('');
                  setHistoricalPayment('');
                  setConfirmPayment(false);
                }}
                onClear={() => {
                  setEvent(null);
                  setLocationId('');
                }}
              />
              {event && <PaymentBadge value={event.paymentType} />}
            </div>
          </div>
          {event?.multipleLocations && (
            <div className="entry-search field">
              <span>Location *</span>
              <LocationPicker
                key={event._id}
                locations={event.locations ?? []}
                selected={locationId}
                onSelect={(id) => {
                  setLocationId(id);
                  setError(null);
                  setNotice('');
                }}
              />
            </div>
          )}
          {event && !['paid', 'unpaid'].includes(event.paymentType || '') && (
            <div className="message warning">
              This event is unclassified.{' '}
              <Link className="record-link" href={`/events/${event._id}`}>
                Classify the event
              </Link>{' '}
              before submitting attendance.
            </div>
          )}
          {event && day < today() && (
            <div className="entry-search">
              <Field
                label="Historical payment classification"
                hint="By default, the current event type is snapshotted. Override only when you have confirmed a different type applied on this historical date."
              >
                <select
                  value={historicalPayment}
                  onChange={(e) => {
                    setHistoricalPayment(e.target.value);
                    setConfirmPayment(false);
                  }}
                >
                  <option value="">Use current event classification</option>
                  <option value="paid">Paid on this date</option>
                  <option value="unpaid">Unpaid on this date</option>
                </select>
              </Field>
              {historicalPayment && (
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={confirmPayment}
                    onChange={(e) => setConfirmPayment(e.target.checked)}
                  />
                  I confirm the classification applicable to this date.
                </label>
              )}
            </div>
          )}
          <div className="entry-search">
            <Field label="Add registered volunteers">
              <VolunteerPicker
                selectedIds={selected.map((v) => v._id)}
                attendanceDate={day || undefined}
                eventId={event?._id}
                onSelect={(v) => {
                  if (selected.some((s) => s._id === v._id)) {
                    setError(
                      new RequestError(
                        `${v.fullName} is already in this attendance list.`,
                      ),
                    );
                    return;
                  }
                  setSelected((s) => [...s, v]);
                  setError(null);
                  setNotice('');
                }}
              />
            </Field>
          </div>
          <div className="selection-header">
            <strong>{selected.length} volunteers selected</strong>
            <span className="muted">One duty day per volunteer</span>
          </div>
          {selected.length ? (
            <Table
              headers={['#', 'Volunteer', 'MIS ID', 'Contact number', 'Action']}
            >
              {selected.map((v, index) => (
                <tr
                  key={v._id}
                  className={
                    conflicts.some((c) => c.volunteerId === v._id)
                      ? 'conflict-row'
                      : ''
                  }
                >
                  <td>{index + 1}</td>
                  <td>
                    <Person person={v} />
                  </td>
                  <td>{v.misId || 'Pending'}</td>
                  <td>{v.contactNumber}</td>
                  <td>
                    <button
                      type="button"
                      className="text-button"
                      onClick={async () => {
                        if (
                          !(await confirmDestructive(
                            'Remove selected volunteer?',
                            `Remove ${v.fullName} from this pending attendance list? Saved attendance is unchanged.`,
                          ))
                        )
                          return;
                        setSelected((s) =>
                          s.filter((item) => item._id !== v._id),
                        );
                        setError(null);
                      }}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty>
              Search for a volunteer above and select them to build your
              attendance list.
            </Empty>
          )}
          <div className="selection-footer">
            <p>
              The entire batch succeeds or fails together.
              <br />
              Duplicate dates, inactive volunteers, and invalid dates are
              checked before saving.
            </p>
            <button
              type="button"
              className="button primary"
              disabled={
                busy ||
                !event ||
                (event.multipleLocations && !locationId) ||
                !['paid', 'unpaid'].includes(event.paymentType || '') ||
                !day ||
                !selected.length ||
                (!!historicalPayment && !confirmPayment)
              }
              onClick={() => void submit()}
            >
              {busy
                ? 'Submitting attendance…'
                : `Submit attendance${selected.length ? ` (${selected.length})` : ''}`}
            </button>
          </div>
        </Panel>
      </fieldset>
    </>
  );
}

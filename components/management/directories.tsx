'use client';
import Link from 'next/link';
import { useState } from 'react';
import type {
  PageResult,
  Volunteer,
  VolunteerEvent,
} from '@/lib/management/types';
import {
  Alert,
  Badge,
  Empty,
  Heading,
  Loading,
  Pager,
  Panel,
  Person,
  Table,
  PaymentBadge,
  PaymentFilter,
  displayDate,
  useDebounce,
  useResource,
} from './ui';
import { EventEditor, VolunteerEditor } from './editors';
export function Volunteers() {
  const [q, setQ] = useState(''),
    [status, setStatus] = useState(''),
    [unit, setUnit] = useState(''),
    [page, setPage] = useState(1),
    [editing, setEditing] = useState<Volunteer | 'new' | null>(null);
  const query = useDebounce(q);
  const { data, error, loading } = useResource<PageResult<Volunteer>>(
    `/api/volunteers?${new URLSearchParams({ q: query, status, unit, page: String(page) })}`,
  );
  return (
    <>
      <Heading
        title="Volunteers"
        description="Maintain your volunteer register and preserve every contribution."
        action={
          <button className="button primary" onClick={() => setEditing('new')}>
            ＋ Register volunteer
          </button>
        }
      />
      <div className="toolbar">
        <input
          className="search"
          aria-label="Search volunteers"
          placeholder="Search name, MIS ID, or contact number…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Volunteer status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option>Active</option>
          <option>Inactive</option>
        </select>
        <select
          aria-label="Volunteer unit"
          value={unit}
          onChange={(e) => {
            setUnit(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All units</option>
          {data?.units?.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
      <Alert message={error} />
      <Panel
        title="Volunteer register"
        action={<span className="muted">{data?.total || 0} registered</span>}
      >
        {loading ? (
          <Loading />
        ) : data?.items.length ? (
          <>
            <Table
              headers={[
                'Volunteer',
                'Contact number',
                'Unit',
                'Joining date',
                'Status',
                'Actions',
              ]}
            >
              {data.items.map((v) => (
                <tr key={v._id}>
                  <td>
                    <Person person={v} />
                  </td>
                  <td>{v.contactNumber}</td>
                  <td>{v.unit || '—'}</td>
                  <td>{displayDate(v.joiningDate)}</td>
                  <td>
                    <Badge status={v.status} />
                  </td>
                  <td>
                    <button
                      className="text-button"
                      onClick={() => setEditing(v)}
                    >
                      Edit record
                    </button>
                  </td>
                </tr>
              ))}
            </Table>
            <Pager result={data} onPage={setPage} />
          </>
        ) : (
          <Empty>
            No volunteers match these filters. Register a volunteer to begin.
          </Empty>
        )}
      </Panel>
      {editing && (
        <VolunteerEditor
          record={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
export function Events() {
  const [q, setQ] = useState(''),
    [payment, setPayment] = useState(''),
    [status, setStatus] = useState(''),
    [page, setPage] = useState(1),
    [editing, setEditing] = useState<VolunteerEvent | 'new' | null>(null);
  const query = useDebounce(q),
    { data, error, loading } = useResource<PageResult<VolunteerEvent>>(
      `/api/events?${new URLSearchParams({ q: query, status, paymentType: payment, page: String(page) })}`,
    );
  return (
    <>
      <Heading
        title="Events"
        description="Long-running initiatives, with every attendance date in one place."
        action={
          <button className="button primary" onClick={() => setEditing('new')}>
            ＋ Create event
          </button>
        }
      />
      <div className="toolbar">
        <input
          className="search"
          aria-label="Search events"
          placeholder="Search event name or location…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Event status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option>Ongoing</option>
          <option>Completed</option>
          <option>Inactive</option>
        </select>
        <PaymentFilter
          value={payment}
          onChange={(value) => {
            setPayment(value);
            setPage(1);
          }}
        />
      </div>
      <Alert message={error} />
      <Panel
        title="Event register"
        action={<span className="muted">{data?.total || 0} events</span>}
      >
        {loading ? (
          <Loading />
        ) : data?.items.length ? (
          <>
            <Table
              headers={[
                'Event',
                'Payment type',
                'Location',
                'Start date',
                'End date',
                'Status',
                'Actions',
              ]}
            >
              {data.items.map((e) => (
                <tr key={e._id}>
                  <td>
                    <Link className="record-link" href={`/events/${e._id}`}>
                      {e.name}
                    </Link>
                  </td>
                  <td>
                    <PaymentBadge value={e.paymentType} />
                  </td>
                  <td>
                    {e.multipleLocations
                      ? 'Multiple locations'
                      : e.location || '—'}
                  </td>
                  <td>{displayDate(e.startDate)}</td>
                  <td>{displayDate(e.endDate)}</td>
                  <td>
                    <Badge status={e.status} />
                  </td>
                  <td>
                    <button
                      className="text-button"
                      onClick={() => setEditing(e)}
                    >
                      Edit event
                    </button>
                  </td>
                </tr>
              ))}
            </Table>
            <Pager result={data} onPage={setPage} />
          </>
        ) : (
          <Empty>
            No events found. Create an ongoing event to start recording
            attendance.
          </Empty>
        )}
      </Panel>
      {editing && (
        <EventEditor
          record={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

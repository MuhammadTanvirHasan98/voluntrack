'use client';
import Link from 'next/link';
import { useState } from 'react';
import type {
  PageResult,
  RankedVolunteer,
  VolunteerEvent,
} from '@/lib/management/types';
import {
  Alert,
  displayDate,
  Empty,
  Heading,
  Loading,
  MonthControl,
  Pager,
  Panel,
  PaymentFilter,
  Person,
  queryString,
  Table,
  useDebounce,
  useResource,
} from './ui';
import { EventPicker } from './pickers';
const sorts = [
  ['totalDesc', 'Highest Total Duty Days'],
  ['totalAsc', 'Lowest Total Duty Days'],
  ['paidDesc', 'Highest Paid Duty Days'],
  ['paidAsc', 'Lowest Paid Duty Days'],
  ['unpaidDesc', 'Highest Unpaid Duty Days'],
  ['unpaidAsc', 'Lowest Unpaid Duty Days'],
  ['eventsDesc', 'Highest Event Participation'],
  ['eventsAsc', 'Lowest Event Participation'],
];
export function Leaderboard({ allocation = false }: { allocation?: boolean }) {
  const [filters, setFilters] = useState<Record<string, string>>({
      month: '',
      page: '1',
      sort: allocation ? 'paidPriority' : 'totalDesc',
    }),
    [q, setQ] = useState(''),
    [event, setEvent] = useState<VolunteerEvent | null>(null);
  const search = useDebounce(q),
    { data, error, loading } = useResource<PageResult<RankedVolunteer>>(
      `/api/${allocation ? 'allocation' : 'leaderboard'}?${queryString({ ...filters, q: search })}`,
    );
  const set = (key: string, value: string) =>
    setFilters((f) => ({ ...f, [key]: value, page: '1' }));
  const filtered = !allocation && !!(filters.paymentType || filters.eventId);
  const unclassified = data?.items.some(
    (v) => v.unclassifiedDutyDays > 0 || v.overallUnclassifiedDutyDays > 0,
  );
  return (
    <>
      <Heading
        title={
          allocation
            ? 'Duty Allocation Overview'
            : 'Monthly volunteer leaderboard'
        }
        description={
          allocation
            ? 'Review every active volunteer and make informed, management-led allocation decisions.'
            : 'Confirmed attendance only. Rankings update continuously throughout each calendar month.'
        }
      />
      <div className="dashboard-intro">
        <h2>
          {allocation
            ? 'Fair opportunities, informed by contribution.'
            : 'Every completed duty day counts.'}
        </h2>
        <p>
          {allocation
            ? 'Paid Duty Allocation Priority puts fewer paid days first, then greater unpaid contribution, then fewer total duty days. This is advisory; it never assigns or restricts anyone.'
            : 'At least one duty in the selected month is required. Default order: more duty days, fewer distinct events, then name. Equal duty and event counts share a rank.'}
        </p>
      </div>
      <MonthControl
        selected={filters.month}
        current={data?.month}
        onChange={(month) => set('month', month)}
      />
      <div className="toolbar">
        <input
          className="search"
          aria-label="Search volunteers"
          placeholder="Search volunteer name or MIS ID…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            set('page', '1');
          }}
        />
        <select
          aria-label="Filter by unit"
          value={filters.unit || ''}
          onChange={(e) => set('unit', e.target.value)}
        >
          <option value="">All units</option>
          {data?.units?.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
        <select
          aria-label="Sort duty statistics"
          value={filters.sort}
          onChange={(e) => set('sort', e.target.value)}
        >
          {allocation && (
            <option value="paidPriority">Paid Duty Allocation Priority</option>
          )}
          {sorts.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {allocation ? (
          <label className="checkbox-label" style={{ paddingTop: 0 }}>
            <input
              type="checkbox"
              checked={filters.zeroDuty === 'true'}
              onChange={(e) => set('zeroDuty', String(e.target.checked))}
            />
            Zero Duty only
          </label>
        ) : (
          <PaymentFilter
            value={filters.paymentType || ''}
            onChange={(value) => set('paymentType', value)}
          />
        )}
      </div>
      {!allocation && (
        <div className="toolbar">
          <div style={{ minWidth: 260, maxWidth: 440, flex: 1 }}>
            <EventPicker
              all
              selected={filters.eventId ? event : null}
              onSelect={(e) => {
                setEvent(e);
                set('eventId', e._id);
              }}
              onClear={() => set('eventId', '')}
            />
          </div>
          <button
            className="button secondary"
            onClick={() => {
              setFilters({
                month: filters.month,
                page: '1',
                sort: 'totalDesc',
              });
              setQ('');
              setEvent(null);
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      <Alert message={error} />
      {filtered && (
        <p className="note">
          Duty and event columns count matching attendance only. “Overall
          monthly” includes every event and payment type in the selected month.
          Payment filters use attendance snapshots, not the event’s current
          type.
        </p>
      )}
      {allocation && unclassified && (
        <div className="message warning">
          Some attendance is unclassified. Paid/unpaid totals and allocation
          priorities may be incomplete; review those records before deciding.
        </div>
      )}
      <Panel
        title={
          allocation
            ? 'Active volunteer opportunities'
            : 'Eligible monthly rankings'
        }
        action={
          <span className="muted">
            {data?.total || 0} volunteers · {data?.month || 'Loading month'}
          </span>
        }
      >
        {loading ? (
          <Loading />
        ) : data?.items.length ? (
          <>
            <Table
              headers={[
                ...(allocation ? [] : ['Rank']),
                'Volunteer',
                'MIS ID',
                'Distinct events',
                'Paid days',
                'Unpaid days',
                ...(unclassified ? ['Unclassified'] : []),
                filtered ? 'Matching duty days' : 'Total duty days',
                ...(filtered ? ['Overall monthly'] : []),
                ...(allocation ? ['Last duty date'] : []),
                'Profile',
              ]}
            >
              {data.items.map((v) => (
                <tr key={v._id}>
                  {!allocation && (
                    <td>
                      <span className={`rank ${v.rank <= 3 ? 'top' : ''}`}>
                        {v.rank}
                      </span>
                    </td>
                  )}
                  <td>
                    <Person person={v} />
                    {v.overallUnclassifiedDutyDays > 0 && (
                      <small className="classification-warning">
                        Incomplete classification
                      </small>
                    )}
                  </td>
                  <td>{v.misId || 'Pending'}</td>
                  <td>{v.totalDistinctEvents}</td>
                  <td>{v.paidDutyDays}</td>
                  <td>{v.unpaidDutyDays}</td>
                  {unclassified && <td>{v.unclassifiedDutyDays}</td>}
                  <td className="count-emphasis">{v.totalDutyDays}</td>
                  {filtered && <td>{v.overallMonthlyDutyDays}</td>}
                  {allocation && <td>{displayDate(v.lastDutyDate)}</td>}
                  <td>
                    <Link className="text-button" href={`/volunteers/${v._id}`}>
                      View profile
                    </Link>
                  </td>
                </tr>
              ))}
            </Table>
            <Pager result={data} onPage={(page) => set('page', String(page))} />
          </>
        ) : (
          <Empty>
            {allocation
              ? 'No active volunteers match these filters.'
              : 'No eligible attendance in this month. Volunteers appear after their first confirmed duty.'}
          </Empty>
        )}
      </Panel>
      <p className="note">
        {allocation
          ? 'All active registered volunteers are included, even with zero duty days. Names and IDs break remaining ties; no assignments are made automatically.'
          : 'Rank remains the default duty-day/event-count rank when you choose an alternate display sort. Search preserves the rank within the selected month, event, payment type, and unit.'}
      </p>
    </>
  );
}

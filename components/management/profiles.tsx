'use client';
import { DateInput } from './date-input';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { today } from '@/lib/management/domain';
import type {
  AttendanceRecord,
  EventStats,
  LocationAttendance,
  PageResult,
  Participant,
  Volunteer,
  VolunteerEvent,
  VolunteerStats,
  MonthHistory,
} from '@/lib/management/types';
import {
  Alert,
  Avatar,
  Badge,
  DateFilters,
  displayDate,
  Empty,
  Field,
  Heading,
  Loading,
  Pager,
  Panel,
  Person,
  PaymentBadge,
  queryString,
  Stats,
  Table,
  useDebounce,
  useResource,
} from './ui';
import { EventEditor, VolunteerEditor } from './editors';
import { EventPicker } from './pickers';

export function VolunteerProfile() {
  const { id } = useParams<{ id: string }>();
  const [editing, setEditing] = useState(false),
    [filters, setFilters] = useState<Record<string, string>>({
      period: 'month',
      page: '1',
    }),
    [event, setEvent] = useState<VolunteerEvent | null>(null);
  const {
    data: volunteer,
    error,
    loading,
  } = useResource<Volunteer>(`/api/volunteers/${id}`);
  const months = useResource<MonthHistory[]>(`/api/volunteers/${id}/months`);
  const stats = useResource<VolunteerStats>(
    `/api/volunteers/${id}/stats?${queryString(filters)}`,
  );
  const history = useResource<PageResult<AttendanceRecord>>(
    `/api/volunteers/${id}/attendance?${queryString(filters)}`,
  );
  if (loading && !volunteer) return <Loading />;
  if (!volunteer)
    return (
      <>
        <Alert message={error} />
        <Link className="button secondary" href="/volunteers">
          Back to volunteers
        </Link>
      </>
    );
  return (
    <>
      <Heading
        title="Volunteer profile"
        description="Administrative details and attendance-derived contribution history."
        action={
          <Link className="button secondary" href="/volunteers">
            ← All volunteers
          </Link>
        }
      />
      <Alert message={error || stats.error || history.error} />
      <section className="profile-hero">
        <Avatar
          name={volunteer.fullName}
          image={volunteer.profileImage}
          large
        />
        <div>
          <h1>{volunteer.fullName}</h1>
          <p className="muted">
            {volunteer.misId || 'MIS ID pending'} ·{' '}
            {volunteer.unit || 'No unit assigned'}
          </p>
          <div style={{ marginTop: 10 }}>
            <Badge status={volunteer.status} />
          </div>
        </div>
        <button
          className="button primary profile-actions"
          onClick={() => setEditing(true)}
        >
          Edit profile
        </button>
      </section>
      <Panel title="Volunteer information">
        <dl className="profile-meta">
          {[
            ['Contact number', volunteer.contactNumber],
            ['bKash number', volunteer.bkashNumber || '—'],
            ['Joining date', displayDate(volunteer.joiningDate)],
            ['Unit name', volunteer.unit || '—'],
            [
              'Created at',
              new Date(volunteer.createdAt).toLocaleString('en-GB', {
                timeZone: 'Asia/Dhaka',
              }),
            ],
            [
              'Updated at',
              new Date(volunteer.updatedAt).toLocaleString('en-GB', {
                timeZone: 'Asia/Dhaka',
              }),
            ],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="Month-wise permanent history">
        {months.data?.length ? (
          <Table
            headers={[
              'Month',
              'Total days',
              'Paid',
              'Unpaid',
              'Unclassified',
              'Distinct events',
              'Details',
            ]}
          >
            {months.data.map((m) => (
              <tr key={m._id}>
                <td>{m._id}</td>
                <td>{m.totalDutyDays}</td>
                <td>{m.paidDutyDays}</td>
                <td>{m.unpaidDutyDays}</td>
                <td>{m.unclassifiedDutyDays}</td>
                <td>{m.totalDistinctEvents}</td>
                <td>
                  <button
                    className="text-button"
                    onClick={() =>
                      setFilters({
                        period: 'specific',
                        month: m._id,
                        page: '1',
                      })
                    }
                  >
                    View event breakdown & dates
                  </button>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No historical attendance yet.</Empty>
        )}
      </Panel>
      <h2 className="subheading">Contribution history</h2>
      <DateFilters params={filters} setParams={setFilters} />
      <div className="toolbar">
        <div style={{ width: 400, maxWidth: '100%' }}>
          <EventPicker
            all
            selected={filters.eventId ? event : null}
            onSelect={(e) => {
              setEvent(e);
              setFilters((f) => ({ ...f, eventId: e._id, page: '1' }));
            }}
            onClear={() =>
              setFilters((f) => ({ ...f, eventId: '', page: '1' }))
            }
          />
        </div>
        <span className="muted">
          Summary and history respect the selected filters.
        </span>
      </div>
      {stats.loading ? (
        <Loading />
      ) : (
        stats.data && (
          <Stats
            items={[
              ['Total duty days', stats.data.totalDutyDays],
              ['Paid duty days', stats.data.paidDutyDays],
              ['Unpaid duty days', stats.data.unpaidDutyDays],
              ['Unclassified duty days', stats.data.unclassifiedDutyDays],
              ['Distinct paid events', stats.data.totalDistinctPaidEvents],
              ['Distinct unpaid events', stats.data.totalDistinctUnpaidEvents],
              ['Distinct events attended', stats.data.distinctEvents],
              ['Duty days this month', stats.data.monthDutyDays],
              ['Duty days this week', stats.data.weekDutyDays],
              ['Last duty date', displayDate(stats.data.lastDutyDate)],
            ]}
          />
        )
      )}
      <Panel title="Duty days by event">
        {stats.data?.events.length ? (
          <Table
            headers={[
              'Event',
              'Duty days',
              'Paid',
              'Unpaid',
              'Unclassified',
              'First attendance',
              'Last attendance',
              'Details',
            ]}
          >
            {stats.data.events.map((e) => (
              <tr key={e._id}>
                <td>
                  <Link className="record-link" href={`/events/${e._id}`}>
                    {e.event.name}
                  </Link>
                </td>
                <td className="count-emphasis">{e.dutyDays}</td>
                <td>{e.paidDutyDays}</td>
                <td>{e.unpaidDutyDays}</td>
                <td>{e.unclassifiedDutyDays}</td>
                <td>{displayDate(e.firstDate)}</td>
                <td>{displayDate(e.lastDate)}</td>
                <td>
                  <button
                    className="text-button"
                    onClick={() => {
                      setEvent(e.event);
                      setFilters((f) => ({ ...f, eventId: e._id, page: '1' }));
                      document
                        .getElementById('volunteer-history')
                        ?.scrollIntoView();
                    }}
                  >
                    View attendance dates
                  </button>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No attendance in this period.</Empty>
        )}
      </Panel>
      <div id="volunteer-history">
        <Panel title="Chronological attendance history">
          {history.loading ? (
            <Loading />
          ) : history.data?.items.length ? (
            <>
              <Table
                headers={[
                  'Attendance date',
                  'Event',
                  'Payment snapshot',
                  'Manage',
                ]}
              >
                {history.data.items.map((record) => (
                  <tr key={record._id}>
                    <td>{displayDate(record.attendanceDate)}</td>
                    <td>
                      <Link
                        className="record-link"
                        href={`/events/${record.eventId}`}
                      >
                        {record.event.name}
                      </Link>
                    </td>
                    <td>
                      <PaymentBadge value={record.paymentType} />
                    </td>
                    <td>
                      <Link
                        className="text-button"
                        href={`/attendance/records?volunteerId=${id}`}
                      >
                        Manage records
                      </Link>
                    </td>
                  </tr>
                ))}
              </Table>
              <Pager
                result={history.data}
                onPage={(page) =>
                  setFilters((f) => ({ ...f, page: String(page) }))
                }
              />
            </>
          ) : (
            <Empty>No attendance records match these filters.</Empty>
          )}
        </Panel>
      </div>
      {editing && (
        <VolunteerEditor record={volunteer} onClose={() => setEditing(false)} />
      )}
    </>
  );
}

export function EventProfile() {
  const { id } = useParams<{ id: string }>();
  const [editing, setEditing] = useState(false),
    [filters, setFilters] = useState<Record<string, string>>({
      period: 'all',
      page: '1',
    }),
    [q, setQ] = useState(''),
    [day, setDay] = useState(today),
    [locationDay, setLocationDay] = useState(today),
    [dailyPage, setDailyPage] = useState(1);
  const search = useDebounce(q);
  const params = { ...filters, q: search };
  const {
    data: event,
    error,
    loading,
  } = useResource<VolunteerEvent>(`/api/events/${id}`);
  const stats = useResource<EventStats>(
    `/api/events/${id}/stats?${queryString(params)}`,
  );
  const participants = useResource<PageResult<Participant>>(
    `/api/events/${id}/volunteers?${queryString(params)}`,
  );
  const daily = useResource<PageResult<AttendanceRecord>>(
    `/api/attendance?${queryString({ eventId: id, date: day, page: String(dailyPage) })}`,
  );
  const locationAttendance = useResource<LocationAttendance>(
    event?.multipleLocations || event?.locations?.length
      ? `/api/events/${id}/location-attendance?${queryString({ date: locationDay })}`
      : null,
  );
  const dayRoster =
    locationAttendance.loading || locationAttendance.error
      ? null
      : locationAttendance.data;
  const participatingLocations = dayRoster?.groups.filter(
    (group) => group.locationId && group.volunteers.length > 0,
  ).length;
  if (loading && !event) return <Loading />;
  if (!event)
    return (
      <>
        <Alert message={error} />
        <Link className="button secondary" href="/events">
          Back to events
        </Link>
      </>
    );
  return (
    <>
      <Heading
        title="Event details"
        description="One event, every day of service, and the people behind it."
        action={
          <Link className="button secondary" href="/events">
            ← All events
          </Link>
        }
      />
      <Alert
        message={error || stats.error || participants.error || daily.error}
      />
      <section className="profile-hero">
        <div>
          <h1>{event.name}</h1>
          <p className="muted">
            {event.multipleLocations
              ? `${event.locations?.filter((location) => !location.retiredOn).length ?? 0} active locations`
              : event.location || 'No location specified'}
          </p>
          <div style={{ marginTop: 10 }}>
            <Badge status={event.status} />{' '}
            <PaymentBadge value={event.paymentType} />
          </div>
        </div>
        <button
          className="button primary profile-actions"
          onClick={() => setEditing(true)}
        >
          Edit event
        </button>
      </section>
      <Panel title="Event information">
        <dl className="profile-meta">
          <div>
            <dt>Start date</dt>
            <dd>{displayDate(event.startDate)}</dd>
          </div>
          <div>
            <dt>End date</dt>
            <dd>{displayDate(event.endDate)}</dd>
          </div>
          <div>
            <dt>Created at</dt>
            <dd>{displayDate(event.createdAt)}</dd>
          </div>
          <div>
            <dt>Updated at</dt>
            <dd>{displayDate(event.updatedAt)}</dd>
          </div>
        </dl>
        {event.description && (
          <p className="description-text">{event.description}</p>
        )}
      </Panel>
      <section
        className="event-statistics"
        aria-label="Event participation summary"
      >
        <DateFilters params={filters} setParams={setFilters} />
        {stats.loading ? (
          <Loading />
        ) : (
          stats.data && (
            <Stats
              items={[
                ['Total Volunteers', stats.data.uniqueVolunteers],
                ["Today's Volunteers", stats.data.todayVolunteers],
                ['Current Month Duty Days', stats.data.monthDutyDays],
                ['Total Duty Days', stats.data.totalDutyDays],
                ['Active Duty Dates', stats.data.attendanceDates],
              ]}
            />
          )
        )}
        <p className="note">
          Unique volunteers count each person once. Volunteer duty days count
          every attended day. For example: 25 volunteers × 5 days = 125 duty
          days. Summary counts follow the filters above.
        </p>
      </section>
      <Panel title="Participating volunteers">
        <div className="toolbar event-participant-search">
          <input
            className="search"
            aria-label="Search event participants"
            placeholder="Search volunteer name or MIS ID…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setFilters((f) => ({ ...f, page: '1' }));
            }}
          />
        </div>

        {participants.loading ? (
          <Loading />
        ) : participants.data?.items.length ? (
          <>
            <Table
              headers={[
                '#',
                'Volunteer',
                'MIS ID',
                'Duty days',
                'Paid',
                'Unpaid',
                'Unclassified',
                'First attendance',
                'Last attendance',
              ]}
            >
              {participants.data.items.map((p, i) => (
                <tr key={p._id}>
                  <td>
                    {(participants.data!.page - 1) * participants.data!.limit +
                      i +
                      1}
                  </td>
                  <td>
                    <Person person={p.volunteer} />
                  </td>
                  <td>{p.volunteer.misId || 'Pending'}</td>
                  <td className="count-emphasis">{p.dutyDays}</td>
                  <td>{p.paidDutyDays}</td>
                  <td>{p.unpaidDutyDays}</td>
                  <td>{p.unclassifiedDutyDays}</td>
                  <td>{displayDate(p.firstDate)}</td>
                  <td>{displayDate(p.lastDate)}</td>
                </tr>
              ))}
            </Table>
            <Pager
              result={participants.data}
              onPage={(page) =>
                setFilters((f) => ({ ...f, page: String(page) }))
              }
            />
          </>
        ) : (
          <Empty>No participants match this period or search.</Empty>
        )}
      </Panel>
      {(event.multipleLocations ||
        (!!event.locations?.length && locationAttendance.data?.visible)) && (
        <section
          className="panel location-attendance"
          aria-labelledby="location-attendance-heading"
        >
          <div className="panel-heading location-attendance-header">
            <h2 id="location-attendance-heading">Location-wise Attendance</h2>
            <div className="location-attendance-controls">
              <Field label="Attendance date">
                <DateInput
                  max={today()}
                  value={locationDay}
                  onChange={(e) => setLocationDay(e.target.value || today())}
                />
              </Field>
              <dl className="location-attendance-totals" aria-live="polite">
                <div>
                  <dt>Participating locations</dt>
                  <dd>{participatingLocations ?? '—'}</dd>
                </div>
                <div>
                  <dt>Attending volunteers</dt>
                  <dd>{dayRoster?.total ?? '—'}</dd>
                </div>
              </dl>
            </div>
          </div>
          <div className="location-attendance-body">
            <Alert message={locationAttendance.error} />
            {locationAttendance.loading ? (
              <Loading compact />
            ) : dayRoster?.groups.length ? (
              dayRoster.groups.map((group) => (
                <details
                  className="location-attendance-card"
                  key={group.locationId ?? 'unassigned'}
                >
                  <summary>
                    <span
                      className="location-attendance-pin"
                      aria-hidden="true"
                    />
                    <span className="location-attendance-name">
                      <strong>{group.name}</strong>
                      {group.retired && <Badge status="Retired" />}
                    </span>
                    <span className="location-attendance-count">
                      {group.volunteers.length}{' '}
                      {group.volunteers.length === 1
                        ? 'volunteer'
                        : 'volunteers'}
                    </span>
                    <span
                      className="location-attendance-chevron"
                      aria-hidden="true"
                    />
                  </summary>
                  {group.volunteers.length ? (
                    <Table
                      headers={[
                        'Volunteer Name',
                        'MIS ID',
                        'Contact Number',
                        'bKash Number',
                        'Total Duty Days',
                      ]}
                    >
                      {group.volunteers.map((volunteer) => (
                        <tr key={volunteer._id}>
                          <td>
                            <Link
                              className="record-link"
                              href={`/volunteers/${volunteer._id}`}
                            >
                              {volunteer.fullName}
                            </Link>
                            {volunteer.locationName &&
                              volunteer.locationName !== group.name && (
                                <small className="muted block">
                                  Recorded as {volunteer.locationName}
                                </small>
                              )}
                          </td>
                          <td>{volunteer.misId || '—'}</td>
                          <td>{volunteer.contactNumber || '—'}</td>
                          <td>{volunteer.bkashNumber || '—'}</td>
                          <td>{volunteer.locationDutyDays ?? '—'}</td>
                        </tr>
                      ))}
                    </Table>
                  ) : (
                    <Empty>
                      No volunteers were recorded at this location for the
                      selected date.
                    </Empty>
                  )}
                </details>
              ))
            ) : !locationAttendance.error ? (
              <Empty>No attendance was recorded for the selected date.</Empty>
            ) : null}
          </div>
        </section>
      )}
      <h2 className="subheading">Daily event attendance</h2>
      <div className="toolbar">
        <Field label="Select a date">
          <DateInput
            max={today()}
            value={day}
            onChange={(e) => {
              setDay(e.target.value);
              setDailyPage(1);
            }}
          />
        </Field>
        <span className="muted">
          {daily.data?.total || 0} volunteers on this date · independent of the
          period filters above
        </span>
      </div>
      <Panel title={`Attendance · ${displayDate(day)}`}>
        {daily.loading ? (
          <Loading />
        ) : daily.data?.items.length ? (
          <>
            <Table
              headers={[
                'Volunteer',
                'MIS ID',
                'Contact number',
                'Payment snapshot',
                'Manage',
              ]}
            >
              {daily.data.items.map((r) => (
                <tr key={r._id}>
                  <td>
                    <Person person={r.volunteer} />
                    {r.locationName && (
                      <small className="muted">{r.locationName}</small>
                    )}
                  </td>
                  <td>{r.volunteer.misId || 'Pending'}</td>
                  <td>{r.volunteer.contactNumber}</td>
                  <td>
                    <PaymentBadge value={r.paymentType} />
                  </td>
                  <td>
                    <Link
                      className="text-button"
                      href={`/attendance/records?eventId=${id}&date=${day}`}
                    >
                      Manage attendance
                    </Link>
                  </td>
                </tr>
              ))}
            </Table>
            <Pager result={daily.data} onPage={setDailyPage} />
          </>
        ) : (
          <Empty>No attendance was recorded on this date.</Empty>
        )}
      </Panel>
      {editing && (
        <EventEditor record={event} onClose={() => setEditing(false)} />
      )}
    </>
  );
}

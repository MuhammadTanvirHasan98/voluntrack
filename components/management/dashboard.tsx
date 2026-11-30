'use client';
import Link from 'next/link';
import type { DashboardData } from '@/lib/management/types';
import {
  Alert,
  Badge,
  displayDate,
  Empty,
  Heading,
  Loading,
  Panel,
  Person,
  PaymentBadge,
  Stats,
  Table,
  useResource,
} from './ui';
export function Dashboard() {
  const { data, error, loading, refresh } =
    useResource<DashboardData>('/api/dashboard');
  return (
    <>
      <Heading
        title="Management dashboard"
        description="An accurate picture of your volunteers, events, and daily service."
        action={
          <Link className="button primary" href="/attendance">
            ＋ Record attendance
          </Link>
        }
      />
      <Alert message={error} />
      {error && (
        <button className="button secondary" onClick={refresh}>
          Retry connection
        </button>
      )}
      {loading && data && <Loading compact label="Updating dashboard…" />}
      {loading && !data ? (
        <Loading />
      ) : (
        data && (
          <>
            <div className="toolbar">
              <Link className="button secondary" href="/allocation">
                Review duty allocation priorities →
              </Link>
            </div>
            <Stats
              items={[
                ['Registered volunteers', data.registeredVolunteers],
                ['Active volunteers', data.activeVolunteers],
                ['Total events', data.totalEvents],
                ['Ongoing events', data.ongoingEvents],
                ['Completed events', data.completedEvents],
                ['Volunteer duty days', data.totalDutyDays],
                ["Today's attending volunteers", data.todayVolunteers],
                ['Duty days this month', data.monthDutyDays],
              ]}
            />
            {!data.registeredVolunteers && (
              <div className="dashboard-intro">
                <h2>Build your community register.</h2>
                <p>
                  Start by registering volunteers and creating an ongoing event.
                  Then submit daily attendance in one batch. Every profile,
                  event report, and ranking updates from those records.
                </p>
                <div className="inline-actions" style={{ marginTop: 17 }}>
                  <Link className="button primary" href="/volunteers">
                    Register volunteers
                  </Link>
                  <Link className="button secondary" href="/events">
                    Create an event
                  </Link>
                </div>
              </div>
            )}
            <div className="two-columns">
              <Panel
                title="Top volunteers this month"
                action={
                  <Link className="text-button" href="/leaderboard">
                    Full leaderboard →
                  </Link>
                }
              >
                {data.top.length ? (
                  <Table
                    headers={[
                      'Rank',
                      'Volunteer',
                      'Events',
                      'Paid',
                      'Unpaid',
                      'Duty days',
                    ]}
                  >
                    {data.top.map((v) => (
                      <tr key={v._id}>
                        <td>
                          <span
                            className={`rank ${v.rank <= 3 && v.totalDutyDays ? 'top' : ''}`}
                          >
                            {v.rank}
                          </span>
                        </td>
                        <td>
                          <Person person={v} />
                        </td>
                        <td>{v.distinctEvents}</td>
                        <td>{v.paidDutyDays}</td>
                        <td>{v.unpaidDutyDays}</td>
                        <td className="count-emphasis">{v.totalDutyDays}</td>
                      </tr>
                    ))}
                  </Table>
                ) : (
                  <Empty>No eligible attendance this month.</Empty>
                )}
              </Panel>
              <Panel title="Daily attendance this month">
                {data.daily.length ? (
                  <div
                    className="daily-bars"
                    aria-label="Daily attendance counts"
                  >
                    {data.daily.map((day) => (
                      <Link
                        href={`/attendance/records?date=${day._id}`}
                        key={day._id}
                        className="daily-row"
                      >
                        <span>{displayDate(day._id)}</span>
                        <div>
                          <i
                            style={{
                              width: `${(day.count / Math.max(...data.daily.map((d) => d.count))) * 100}%`,
                            }}
                          />
                        </div>
                        <strong>{day.count}</strong>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <Empty>No attendance recorded this month.</Empty>
                )}
              </Panel>
            </div>
            <Panel
              title="Event-wise participation summary"
              action={
                <Link className="text-button" href="/events">
                  All events →
                </Link>
              }
            >
              {data.events.length ? (
                <>
                  <Table
                    headers={[
                      'Event',
                      'Status',
                      'Current payment type',
                      'Unique volunteers',
                      'Volunteer duty days',
                      'Attendance dates',
                    ]}
                  >
                    {data.events.map((e) => (
                      <tr key={e._id}>
                        <td>
                          <Link
                            className="record-link"
                            href={`/events/${e._id}`}
                          >
                            {e.name}
                          </Link>
                        </td>
                        <td>
                          <Badge status={e.status} />
                        </td>
                        <td>
                          <PaymentBadge value={e.paymentType} />
                        </td>
                        <td>{e.uniqueVolunteers}</td>
                        <td className="count-emphasis">{e.totalDutyDays}</td>
                        <td>{e.attendanceDates}</td>
                      </tr>
                    ))}
                  </Table>
                  <p className="table-note">
                    Top 10 events by duty days. Unique volunteers count people;
                    duty days count their daily participation.
                  </p>
                </>
              ) : (
                <Empty>Create an event to begin tracking participation.</Empty>
              )}
            </Panel>
            <Panel
              title="Recent attendance submissions"
              action={
                <Link className="text-button" href="/attendance/records">
                  All records →
                </Link>
              }
            >
              {data.recent.length ? (
                <>
                  <Table
                    headers={[
                      'Volunteer',
                      'Event',
                      'Attendance date',
                      'Payment snapshot',
                      'Recorded on',
                    ]}
                  >
                    {data.recent.map((r) => (
                      <tr key={r._id}>
                        <td>
                          <Person person={r.volunteer} />
                        </td>
                        <td>
                          <Link
                            className="record-link"
                            href={`/events/${r.eventId}`}
                          >
                            {r.event.name}
                          </Link>
                        </td>
                        <td>{displayDate(r.attendanceDate)}</td>
                        <td>
                          <PaymentBadge value={r.paymentType} />
                        </td>
                        <td>
                          {new Date(r.createdAt).toLocaleString('en-GB', {
                            timeZone: 'Asia/Dhaka',
                          })}
                        </td>
                      </tr>
                    ))}
                  </Table>
                  <p className="table-note">
                    The 10 most recently created attendance records. A bulk
                    submission creates one record per volunteer.
                  </p>
                </>
              ) : (
                <Empty>No attendance has been submitted yet.</Empty>
              )}
            </Panel>
            <p className="note">
              All metrics are calculated from MongoDB records. This dashboard
              refreshes after changes, when you return to the window, and every
              30 seconds.
            </p>
          </>
        )
      )}
    </>
  );
}

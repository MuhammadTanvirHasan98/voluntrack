import { respond, body } from '@/lib/management/http';
import { AppError } from '@/lib/management/domain';
import {
  createVolunteer,
  updateVolunteer,
  createEvent,
  updateEvent,
  getRecord,
  listRecords,
} from '@/lib/management/records';
import {
  submitAttendance,
  correctAttendance,
  removeAttendance,
  classifyAttendance,
} from '@/lib/management/attendance';
import {
  listAttendance,
  volunteerStats,
  eventStats,
  eventVolunteers,
  eventLocationAttendance,
  leaderboard,
  dashboard,
  volunteerMonths,
} from '@/lib/management/reports';
import {
  attendanceCandidates,
  monthlyVolunteers,
} from '@/lib/management/monthly';
async function dispatch(request: Request) {
  const url = new URL(request.url);
  const [kind, recordId, sub] = url.pathname.slice(5).split('/');
  const method = request.method;
  if (
    kind === 'volunteers' &&
    !recordId &&
    method === 'GET' &&
    url.searchParams.has('attendanceDate')
  )
    return attendanceCandidates(url.searchParams);
  if (kind === 'allocation' && !recordId && method === 'GET')
    return monthlyVolunteers(url.searchParams, true);
  if (kind === 'volunteers' || kind === 'events') {
    if (
      kind === 'volunteers' &&
      recordId &&
      sub === 'months' &&
      method === 'GET'
    )
      return volunteerMonths(recordId);
    if (recordId && method === 'GET' && sub === 'stats')
      return kind === 'volunteers'
        ? volunteerStats(recordId, url.searchParams)
        : eventStats(recordId, url.searchParams);
    if (
      recordId &&
      kind === 'volunteers' &&
      method === 'GET' &&
      sub === 'attendance'
    ) {
      await getRecord('volunteers', recordId);
      url.searchParams.set('volunteerId', recordId);
      return listAttendance(url.searchParams);
    }
    if (
      recordId &&
      kind === 'events' &&
      method === 'GET' &&
      sub === 'volunteers'
    )
      return eventVolunteers(recordId, url.searchParams);
    if (
      kind === 'events' &&
      recordId &&
      sub === 'location-attendance' &&
      method === 'GET'
    )
      return eventLocationAttendance(recordId, url.searchParams);
    if (!recordId && method === 'GET')
      return listRecords(kind, url.searchParams);
    if (!recordId && method === 'POST')
      return kind === 'volunteers'
        ? createVolunteer(await body(request))
        : createEvent(await body(request));
    if (recordId && !sub && method === 'GET') return getRecord(kind, recordId);
    if (recordId && !sub && method === 'PATCH')
      return kind === 'volunteers'
        ? updateVolunteer(recordId, await body(request))
        : updateEvent(recordId, await body(request));
    if (method === 'DELETE')
      throw new AppError(
        405,
        'Use status changes to preserve historical records.',
      );
  }
  if (kind === 'leaderboard' && !recordId && method === 'GET')
    return leaderboard(url.searchParams);
  if (kind === 'dashboard' && !recordId && method === 'GET') return dashboard();
  if (kind === 'attendance') {
    if (recordId === 'classification' && method === 'POST')
      return classifyAttendance(await body(request));
    if (!recordId && method === 'GET') return listAttendance(url.searchParams);
    if (!recordId && method === 'POST')
      return submitAttendance(await body(request));
    if (recordId && !sub && method === 'PATCH')
      return correctAttendance(recordId, await body(request));
    if (recordId && !sub && method === 'DELETE')
      return removeAttendance(recordId);
  }
  throw new AppError(404, 'Endpoint not found.');
}
export const GET = (request: Request) =>
  respond(request, () => dispatch(request));
export const POST = (request: Request) =>
  respond(request, () => dispatch(request), 201);
export const PATCH = (request: Request) =>
  respond(request, () => dispatch(request));
export const DELETE = (request: Request) =>
  respond(request, () => dispatch(request));

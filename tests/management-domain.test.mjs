import test from 'node:test';
import assert from 'node:assert/strict';
import {
  volunteerInput,
  eventInput,
  attendanceDate,
  today,
  weekStart,
  dateRange,
  localAccess,
  pagination,
  monthWindow,
  paymentType,
} from '../lib/management/domain.ts';
const volunteer = {
  fullName: 'Test Volunteer',
  misId: 'mis-001',
  contactNumber: '01700000000',
  bkashNumber: '01800000000',
};
test('volunteer validation preserves phone zeros, normalizes MIS, and supports pending IDs', () => {
  const v = volunteerInput(volunteer);
  assert.equal(v.misId, 'MIS-001');
  assert.equal(v.contactNumber, '01700000000');
  assert.equal(v.bkashNumber, '01800000000');
  assert.equal(
    volunteerInput({ ...volunteer, misId: '', misPending: true }).misId,
    null,
  );
  assert.throws(() => volunteerInput({ ...volunteer, misId: '' }));
  assert.throws(() =>
    volunteerInput({ ...volunteer, contactNumber: 1700000000 }),
  );
});
test('Dhaka calendar date and Monday-based weeks cross month/year boundaries', () => {
  assert.equal(today(new Date('2026-11-28T19:00:00Z')), '2026-11-29');
  assert.equal(weekStart('2026-11-29'), '2026-11-23');
  assert.equal(weekStart('2027-01-01'), '2026-12-28');
  assert.deepEqual(
    dateRange(new URLSearchParams('period=specific&month=2024-02')),
    { from: '2024-02-01', to: '2024-02-29' },
  );
  assert.deepEqual(
    dateRange(new URLSearchParams('period=week'), '2026-11-29'),
    { from: '2026-11-23', to: '2026-11-29' },
  );
});
test('attendance dates enforce real dates, future exclusion, and optional event bounds', () => {
  assert.throws(() => attendanceDate('2026-02-30', {}, '2026-11-29'));
  assert.throws(() => attendanceDate('2026-11-30', {}, '2026-11-29'));
  assert.throws(() =>
    attendanceDate('2026-11-01', { startDate: '2026-11-02' }, '2026-11-29'),
  );
  assert.throws(() =>
    attendanceDate('2026-11-29', { endDate: '2026-11-28' }, '2026-11-29'),
  );
  assert.equal(attendanceDate('2026-11-01', {}, '2026-11-29'), '2026-11-01');
  assert.throws(() =>
    eventInput({
      name: 'Test',
      startDate: '2026-12-01',
      endDate: '2026-11-01',
    }),
  );
});
test('local gate blocks production, remote hosts, cross-site requests, and foreign origins', () => {
  localAccess(
    new Request('http://localhost:3000/api/volunteers'),
    'development',
  );
  for (const url of [
    'https://example.com/api/volunteers',
    'http://192.168.1.2/api/volunteers',
  ])
    assert.throws(() => localAccess(new Request(url), 'development'));
  assert.throws(() =>
    localAccess(new Request('http://localhost:3000'), 'production'),
  );
  assert.throws(() =>
    localAccess(
      new Request('http://localhost:3000', {
        headers: { 'sec-fetch-site': 'cross-site' },
      }),
      'development',
    ),
  );
  assert.throws(() =>
    localAccess(
      new Request('http://localhost:3000', {
        method: 'POST',
        headers: { origin: 'https://example.com' },
      }),
      'development',
    ),
  );
  localAccess(
    new Request('http://localhost:3000', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    }),
    'development',
  );
});
test('date range and pagination reject malformed queries', () => {
  assert.throws(() =>
    dateRange(new URLSearchParams('from=2026-12-01&to=2026-11-01')),
  );
  assert.throws(() => pagination(new URLSearchParams('limit=100000')));
});

test('payment type is explicit and calendar months handle December and leap years', () => {
  assert.throws(() => eventInput({ name: 'No classification' }));
  assert.equal(
    eventInput({ name: 'Paid event', paymentType: 'paid' }).paymentType,
    'paid',
  );
  assert.throws(() => paymentType('unknown'));
  assert.deepEqual(monthWindow('2025-12'), {
    month: '2025-12',
    from: '2025-12-01',
    to: '2025-12-31',
  });
  assert.deepEqual(monthWindow('2026-01'), {
    month: '2026-01',
    from: '2026-01-01',
    to: '2026-01-31',
  });
  assert.equal(monthWindow('2024-02').to, '2024-02-29');
  assert.throws(() => monthWindow('2026-13'));
});

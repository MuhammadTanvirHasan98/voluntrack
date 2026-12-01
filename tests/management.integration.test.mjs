import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { loadServer } from './helpers/server-loader.mjs';
const require = createRequire(import.meta.url);

test(
  'Atlas management integration (isolated disposable database)',
  { skip: process.env.VOLUNTRACK_INTEGRATION !== '1', timeout: 120000 },
  async (t) => {
    require('@next/env').loadEnvConfig(process.cwd(), true, {
      info() {},
      error() {},
    });
    const originalDb = process.env.MONGODB_DB;
    const name =
      'voluntrack_test_' + randomUUID().replaceAll('-', '').slice(0, 16);
    process.env.MONGODB_DB = name;
    const connection = loadServer('lib/mongodb.ts');
    let db, client;
    try {
      const { database, initializeDatabase } = loadServer(
        'lib/management/database.ts',
      );
      const records = loadServer('lib/management/records.ts');
      const attendance = loadServer('lib/management/attendance.ts');
      const { today, shiftDate } = loadServer('lib/management/domain.ts');
      client = await connection.getMongoClient();
      db = client.db(name);
      await database();
      const now = today(),
        yesterday = shiftDate(now, -1);
      let a, b, c, event, other;
      await t.test(
        'schema indexes, pending IDs, unique MIS, and profile updates',
        async () => {
          await initializeDatabase(db);
          const indexes = await db.collection('attendance').indexes();
          assert.ok(
            indexes.some(
              (i) =>
                i.unique &&
                i.key.volunteerId === 1 &&
                i.key.attendanceDate === 1,
            ),
          );
          a = await records.createVolunteer({
            fullName: 'Alpha Test',
            misId: 'test-001',
            contactNumber: '01700000000',
            unit: 'North',
          });
          b = await records.createVolunteer({
            fullName: 'Beta Test',
            misPending: true,
            contactNumber: '01800000000',
            unit: 'South',
          });
          c = await records.createVolunteer({
            fullName: 'Gamma Test',
            misPending: true,
            contactNumber: '01900000000',
            unit: 'North',
          });
          await assert.rejects(
            records.createVolunteer({
              fullName: 'Duplicate Test',
              misId: 'TEST-001',
              contactNumber: '01700000001',
            }),
            (e) => e.status === 409,
          );
          assert.equal(
            (
              await records.updateVolunteer(a._id.toString(), {
                bkashNumber: '01600000000',
              })
            ).bkashNumber,
            '01600000000',
          );
          assert.equal(
            (
              await records.listRecords(
                'volunteers',
                new URLSearchParams('q=01700000000'),
              )
            ).total,
            1,
          );
        },
      );
      await t.test(
        'long-running events can be created, edited, and filtered',
        async () => {
          event = await records.createEvent({
            name: 'Integration Event',
            paymentType: 'paid',
            startDate: shiftDate(now, -90),
            status: 'Ongoing',
          });
          other = await records.createEvent({
            name: 'Other Event',
            paymentType: 'unpaid',
            status: 'Ongoing',
          });
          await records.updateEvent(event._id.toString(), {
            description: 'Updated',
          });
          assert.equal(
            (
              await records.listRecords(
                'events',
                new URLSearchParams('status=Ongoing'),
              )
            ).total,
            2,
          );
        },
      );
      await t.test(
        'bulk attendance is atomic and conflicts identify existing events',
        async () => {
          const result = await attendance.submitAttendance({
            eventId: event._id.toString(),
            attendanceDate: yesterday,
            volunteerIds: [a, b].map((v) => v._id.toString()),
          });
          assert.equal(result.saved, 2);
          await assert.rejects(
            attendance.submitAttendance({
              eventId: other._id.toString(),
              attendanceDate: yesterday,
              volunteerIds: [a, c].map((v) => v._id.toString()),
            }),
            (e) =>
              e.status === 409 &&
              e.details.conflicts[0].eventName === 'Integration Event',
          );
          assert.equal(
            await db.collection('attendance').countDocuments({
              volunteerId: c._id,
              attendanceDate: yesterday,
            }),
            0,
          );
          await assert.rejects(
            attendance.submitAttendance({
              eventId: event._id.toString(),
              attendanceDate: now,
              volunteerIds: [a._id.toString(), a._id.toString()],
            }),
            (e) => e.status === 400,
          );
        },
      );
      await t.test(
        'concurrent submissions cannot record two events on one date',
        async () => {
          const results = await Promise.allSettled(
            [event, other].map((e) =>
              attendance.submitAttendance({
                eventId: e._id.toString(),
                attendanceDate: now,
                volunteerIds: [a._id.toString()],
              }),
            ),
          );
          assert.equal(
            results.filter((r) => r.status === 'fulfilled').length,
            1,
          );
          assert.equal(
            results.filter(
              (r) => r.status === 'rejected' && r.reason.status === 409,
            ).length,
            1,
          );
          assert.equal(
            await db
              .collection('attendance')
              .countDocuments({ volunteerId: a._id, attendanceDate: now }),
            1,
          );
        },
      );
      await t.test(
        'inactive volunteers, invalid event dates, and future attendance are rejected',
        async () => {
          await records.updateVolunteer(c._id.toString(), {
            status: 'Inactive',
          });
          await assert.rejects(
            attendance.submitAttendance({
              eventId: event._id.toString(),
              attendanceDate: now,
              volunteerIds: [c._id.toString()],
            }),
            (e) => e.status === 409,
          );
          await assert.rejects(
            attendance.submitAttendance({
              eventId: event._id.toString(),
              attendanceDate: shiftDate(now, 1),
              volunteerIds: [b._id.toString()],
            }),
            (e) => e.status === 400,
          );
          await assert.rejects(
            records.updateEvent(event._id.toString(), { startDate: now }),
            (e) => e.status === 409,
          );
          await records.updateVolunteer(c._id.toString(), { status: 'Active' });
        },
      );
      await t.test(
        'volunteer and event aggregates distinguish days, dates, and unique people',
        async () => {
          const reports = loadServer('lib/management/reports.ts');
          const oldDate = shiftDate(now, -40);
          await attendance.submitAttendance({
            eventId: event._id.toString(),
            attendanceDate: oldDate,
            volunteerIds: [a._id.toString()],
          });
          const stats = await reports.volunteerStats(
            a._id.toString(),
            new URLSearchParams('period=all'),
          );
          assert.equal(stats.totalDutyDays, 3);
          const currentRecord = await db
            .collection('attendance')
            .findOne({ volunteerId: a._id, attendanceDate: now });
          const currentInEvent = currentRecord.eventId.equals(event._id);
          assert.equal(stats.distinctEvents, currentInEvent ? 1 : 2);
          const { weekStart } = loadServer('lib/management/domain.ts');
          assert.equal(
            stats.weekDutyDays,
            [oldDate, yesterday, now].filter((d) => d >= weekStart(now)).length,
          );
          assert.equal(
            stats.monthDutyDays,
            [oldDate, yesterday, now].filter(
              (d) => d >= now.slice(0, 7) + '-01',
            ).length,
          );
          const filtered = await reports.volunteerStats(
            a._id.toString(),
            new URLSearchParams('period=month'),
          );
          assert.equal(filtered.totalDutyDays, stats.monthDutyDays);
          const eventStats = await reports.eventStats(
            event._id.toString(),
            new URLSearchParams(),
          );
          assert.equal(eventStats.uniqueVolunteers, 2);
          assert.equal(eventStats.totalDutyDays, currentInEvent ? 4 : 3);
          assert.equal(eventStats.attendanceDates, currentInEvent ? 3 : 2);
          const participants = await reports.eventVolunteers(
            event._id.toString(),
            new URLSearchParams(),
          );
          assert.equal(participants.total, 2);
          assert.equal(participants.items[0].volunteer.fullName, 'Alpha Test');
        },
      );
      await t.test(
        'corrections reject conflicts; deletions update all derived totals',
        async () => {
          const reports = loadServer('lib/management/reports.ts');
          const record = await db
            .collection('attendance')
            .findOne({ volunteerId: a._id, attendanceDate: yesterday });
          await assert.rejects(
            attendance.correctAttendance(record._id.toString(), {
              attendanceDate: now,
            }),
            (e) => e.status === 409,
          );
          assert.equal(
            (await db.collection('attendance').findOne({ _id: record._id }))
              .attendanceDate,
            yesterday,
          );
          await attendance.correctAttendance(record._id.toString(), {
            attendanceDate: shiftDate(now, -2),
          });
          assert.equal(
            (
              await reports.volunteerStats(
                a._id.toString(),
                new URLSearchParams('period=all'),
              )
            ).totalDutyDays,
            3,
          );
          await attendance.removeAttendance(record._id.toString());
          assert.equal(
            (
              await reports.volunteerStats(
                a._id.toString(),
                new URLSearchParams('period=all'),
              )
            ).totalDutyDays,
            2,
          );
          const board = await reports.leaderboard(new URLSearchParams());
          assert.equal(
            board.items.find((v) => v._id.equals(a._id)).totalDutyDays,
            1,
          );
          assert.equal(
            (
              await reports.listAttendance(
                new URLSearchParams('volunteerId=' + a._id.toString()),
              )
            ).total,
            2,
          );
        },
      );
      await t.test(
        'completed events and inactive profiles retain accessible history',
        async () => {
          const reports = loadServer('lib/management/reports.ts');
          await records.updateEvent(event._id.toString(), {
            status: 'Completed',
          });
          await records.updateVolunteer(b._id.toString(), {
            status: 'Inactive',
          });
          assert.equal(
            (
              await reports.volunteerStats(
                b._id.toString(),
                new URLSearchParams('period=all'),
              )
            ).totalDutyDays,
            1,
          );
          assert.ok(
            (
              await reports.eventStats(
                event._id.toString(),
                new URLSearchParams(),
              )
            ).totalDutyDays > 0,
          );
          await assert.rejects(
            attendance.submitAttendance({
              eventId: event._id.toString(),
              attendanceDate: shiftDate(now, -3),
              volunteerIds: [c._id.toString()],
            }),
            (e) => e.status === 400,
          );
          await attendance.submitAttendance({
            eventId: event._id.toString(),
            attendanceDate: shiftDate(now, -3),
            volunteerIds: [c._id.toString()],
            historical: true,
          });
          const entry = await db
            .collection('attendance')
            .findOne({ volunteerId: b._id });
          await attendance.correctAttendance(entry._id.toString(), {
            attendanceDate: shiftDate(now, -4),
          });
          assert.equal(
            (
              await reports.volunteerStats(
                b._id.toString(),
                new URLSearchParams('period=all'),
              )
            ).totalDutyDays,
            1,
          );
        },
      );
      await t.test(
        '50 volunteers submit together and unique index protects direct writes',
        async () => {
          const { volunteerInput } = loadServer('lib/management/domain.ts');
          const stamp = new Date();
          const result = await db.collection('volunteers').insertMany(
            Array.from({ length: 50 }, (_, i) => ({
              ...volunteerInput({
                fullName: 'Batch Test ' + i,
                misPending: true,
                contactNumber: '01700000000',
              }),
              createdAt: stamp,
              updatedAt: stamp,
            })),
          );
          const keys = Object.values(result.insertedIds);
          const saved = await attendance.submitAttendance({
            eventId: other._id.toString(),
            attendanceDate: now,
            volunteerIds: keys.map((v) => v.toString()),
          });
          assert.equal(saved.saved, 50);
          await assert.rejects(
            db.collection('attendance').insertOne({
              volunteerId: keys[0],
              eventId: event._id,
              attendanceDate: now,
              createdAt: stamp,
              updatedAt: stamp,
            }),
            (e) => e.code === 11000,
          );
          assert.equal(
            await db
              .collection('attendance')
              .countDocuments({ volunteerId: { $in: keys } }),
            50,
          );
        },
      );
      await t.test(
        'dashboard totals reconcile with stored attendance and cohort counts',
        async () => {
          const reports = loadServer('lib/management/reports.ts');
          const result = await reports.dashboard();
          assert.equal(result.registeredVolunteers, 53);
          assert.equal(result.activeVolunteers, 52);
          assert.equal(result.totalEvents, 2);
          assert.equal(result.completedEvents, 1);
          assert.equal(
            result.totalDutyDays,
            await db.collection('attendance').countDocuments(),
          );
          assert.equal(
            result.todayVolunteers,
            await db
              .collection('attendance')
              .countDocuments({ attendanceDate: now }),
          );
          assert.equal(
            result.monthDutyDays,
            await db.collection('attendance').countDocuments({
              attendanceDate: { $gte: now.slice(0, 7) + '-01', $lte: now },
            }),
          );
          assert.ok(
            result.events.every((e) => e.uniqueVolunteers <= e.totalDutyDays),
          );
          assert.equal(result.recent.length, 10);
          assert.equal(
            (await db.collection('volunteers').findOne({ _id: a._id }))
              .totalDutyDays,
            undefined,
          );
        },
      );
      await t.test(
        'location teams preserve daily uniqueness and event history',
        async () => {
          const reports = loadServer('lib/management/reports.ts');
          const eventInput = { name: 'Location Test', paymentType: 'paid' };
          const makeVolunteer = (fullName) =>
            records.createVolunteer({
              fullName,
              misPending: true,
              contactNumber: '01700000000',
            });
          const northVolunteer = await makeVolunteer('North Test Volunteer');
          const southVolunteer = await makeVolunteer('South Test Volunteer');
          const singleVolunteer = await makeVolunteer('Single Test Volunteer');
          const locationEvent = await records.createEvent({
            ...eventInput,
            location: 'Original venue',
          });
          const eventId = locationEvent._id.toHexString();
          const submit = (volunteer, options = {}) =>
            attendance.submitAttendance({
              eventId,
              attendanceDate: now,
              volunteerIds: [volunteer._id.toHexString()],
              ...options,
            });
          const roster = (date = now) =>
            reports.eventLocationAttendance(
              eventId,
              new URLSearchParams({ date }),
            );

          await submit(northVolunteer, { attendanceDate: yesterday });
          assert.equal((await roster(yesterday)).visible, false);
          await assert.rejects(
            records.updateEvent(eventId, {
              multipleLocations: true,
              locations: [{ name: 'North' }],
            }),
            /at least two active/,
          );
          await assert.rejects(
            records.updateEvent(eventId, {
              multipleLocations: true,
              locations: [{ name: 'North' }, { name: ' north ' }],
            }),
            /names must be unique/,
          );
          const { locations } = await records.updateEvent(eventId, {
            multipleLocations: true,
            locations: [{ name: 'North' }, { name: 'South' }, { name: 'East' }],
          });
          const [north, south] = locations;
          await assert.rejects(submit(northVolunteer), /Select a location/);
          await assert.rejects(
            submit(northVolunteer, { locationId: other._id.toHexString() }),
            /belonging to this event/,
          );
          await submit(northVolunteer, { locationId: north.id });
          await submit(southVolunteer, { locationId: south.id });
          await assert.rejects(
            submit(northVolunteer, { locationId: south.id }),
            (error) =>
              error.status === 409 && error.details.conflicts.length === 1,
          );
          const attendanceRecords = db.collection('attendance');
          const northDuty = await attendanceRecords.findOne({
            volunteerId: northVolunteer._id,
            attendanceDate: now,
          });
          const legacyDuty = await attendanceRecords.findOne({
            volunteerId: northVolunteer._id,
            attendanceDate: yesterday,
          });
          assert.equal(
            (
              await attendance.correctAttendance(
                legacyDuty._id.toHexString(),
                {},
              )
            ).locationId,
            undefined,
          );
          assert.equal(northDuty.locationName, 'North');
          const { _id, ...duplicate } = northDuty;
          await assert.rejects(
            attendanceRecords.insertOne({ ...duplicate, locationId: south.id }),
            { code: 11000 },
          );
          const grouped = await roster();
          assert.equal(grouped.total, 2);
          assert.deepEqual(
            grouped.groups.map((group) => group.volunteers.length),
            [1, 1, 0],
          );

          const renamed = await records.updateEvent(eventId, {
            locations: [{ id: north.id, name: 'North Annex' }],
          });
          assert.equal(renamed.locations.length, 3);
          const northRoster = (await roster()).groups.find(
            (group) => group.locationId === north.id,
          );
          assert.equal(northRoster.name, 'North Annex');
          assert.equal(northRoster.volunteers[0].locationName, 'North');
          await records.updateEvent(eventId, {
            locations: [{ id: north.id, name: 'North Annex', retire: true }],
          });
          await assert.rejects(
            submit(singleVolunteer, {
              locationId: north.id,
              attendanceDate: yesterday,
              historical: true,
            }),
            /unavailable/,
          );
          await records.updateEvent(eventId, { multipleLocations: false });
          const corrected = await attendance.correctAttendance(
            _id.toHexString(),
            {},
          );
          assert.equal(corrected.locationId, north.id);
          assert.equal(corrected.locationName, 'North');
          await assert.rejects(
            attendance.correctAttendance(_id.toHexString(), {
              locationId: null,
            }),
            /Select a location/,
          );
          await submit(singleVolunteer);
          const historical = await roster();
          assert.equal(historical.visible, true);
          assert.equal(historical.total, 3);
          assert.equal(
            historical.groups.find((group) => group.locationId === north.id)
              .retired,
            true,
          );
          assert.equal((await roster(yesterday)).groups[0].locationId, null);
          const stats = await reports.eventStats(
            eventId,
            new URLSearchParams(),
          );
          assert.equal(stats.uniqueVolunteers, 3);
          assert.equal(stats.totalDutyDays, 4);
          assert.equal(stats.paidDutyDays, 4);

          await records.updateEvent(eventId, { multipleLocations: true });
          await records.updateVolunteer(southVolunteer._id.toHexString(), {
            misPending: false,
            misId: 'roster-001',
            contactNumber: '01912345678',
            bkashNumber: '01712345678',
          });
          for (const attendanceDate of [
            '2024-01-31',
            '2024-02-10',
            '2024-02-29',
            '2024-03-01',
          ])
            await submit(southVolunteer, {
              attendanceDate,
              locationId: south.id,
            });
          await submit(southVolunteer, {
            attendanceDate: '2024-02-11',
            locationId: locations[2].id,
          });
          await submit(singleVolunteer, {
            attendanceDate: '2024-02-12',
            locationId: south.id,
          });
          const februaryRoster = await roster('2024-02-10');
          assert.equal(februaryRoster.total, 1);
          const southRoster = februaryRoster.groups.find(
            (group) => group.locationId === south.id,
          );
          assert.equal(southRoster.volunteers.length, 1);
          assert.deepEqual(southRoster.volunteers[0], {
            _id: southVolunteer._id.toHexString(),
            fullName: southVolunteer.fullName,
            misId: 'ROSTER-001',
            contactNumber: '01912345678',
            bkashNumber: '01712345678',
            locationName: 'South',
            locationDutyDays: 2,
          });
        },
      );
    } catch (error) {
      console.error(
        'Sanitized setup diagnostic:',
        error?.name,
        typeof error?.code === 'number' ? error.code : 'no-code',
        [
          'not authorized',
          'authentication',
          'not supported',
          'validation',
          'namespace',
          'too long',
          'bad auth',
        ].filter((term) => String(error?.message).toLowerCase().includes(term)),
      );
      // Keep driver diagnostics and connection details out of test output.
      throw new Error(
        `Integration setup failed (${error?.name || 'Error'}, code ${typeof error?.code === 'number' ? error.code : 'unavailable'}). Check Atlas connectivity and database permissions.`,
      );
    } finally {
      try {
        if (
          db &&
          db.databaseName === name &&
          name.startsWith('voluntrack_test_')
        )
          await db.dropDatabase();
      } catch {
        console.error('Temporary database cleanup could not complete.');
      } finally {
        if (client) await client.close();
      }
      if (originalDb === undefined) delete process.env.MONGODB_DB;
      else process.env.MONGODB_DB = originalDb;
    }
  },
);

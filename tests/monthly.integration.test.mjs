import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { loadServer } from './helpers/server-loader.mjs';
const require = createRequire(import.meta.url);
test(
  'monthly eligibility, payment history, and allocation (isolated Atlas database)',
  { skip: process.env.VOLUNTRACK_INTEGRATION !== '1', timeout: 180000 },
  async (t) => {
    require('@next/env').loadEnvConfig(process.cwd(), true, {
      info() {},
      error() {},
    });
    const originalDb = process.env.MONGODB_DB,
      name = 'voluntrack_test_' + randomUUID().replaceAll('-', '').slice(0, 16);
    process.env.MONGODB_DB = name;
    let db, client;
    try {
      const connection = loadServer('lib/mongodb.ts');
      client = await connection.getMongoClient();
      db = client.db(name);
      await loadServer('lib/management/database.ts').database();
      const records = loadServer('lib/management/records.ts'),
        attendance = loadServer('lib/management/attendance.ts'),
        monthly = loadServer('lib/management/monthly.ts'),
        reports = loadServer('lib/management/reports.ts');
      const { today, shiftDate } = loadServer('lib/management/domain.ts');
      const targetMonth = shiftDate(today().slice(0, 7) + '-01', -1).slice(
        0,
        7,
      );
      const day = (n) => `${targetMonth}-${String(n).padStart(2, '0')}`;
      const unit = 'Monthly QA';
      const q = (extra) =>
        new URLSearchParams({ month: targetMonth, unit, ...extra });
      const create = (fullName) =>
        records.createVolunteer({
          fullName,
          misPending: true,
          contactNumber: '01700000000',
          unit,
        });
      const [zara, amina, bina, zero, legacy, helper] = await Promise.all(
        [
          'Zara Concentrated',
          'Amina Diverse',
          'Bina Diverse',
          'Zero New',
          'Legacy Unknown',
          'Unpaid Helper',
        ].map(create),
      );
      const paid = await records.createEvent({
        name: 'Paid initiative',
        paymentType: 'paid',
      });
      const unpaid = await records.createEvent({
        name: 'Unpaid initiative',
        paymentType: 'unpaid',
      });
      const submit = (event, date, volunteers) =>
        attendance.submitAttendance({
          eventId: event._id.toString(),
          attendanceDate: date,
          volunteerIds: volunteers.map((v) => v._id.toString()),
        });
      await t.test(
        'registration adds no leaderboard rows but allocation includes all active zero-duty volunteers',
        async () => {
          assert.equal((await monthly.monthlyVolunteers(q())).total, 0);
          const allocation = await monthly.monthlyVolunteers(q(), true);
          assert.equal(allocation.total, 6);
          assert.ok(allocation.items.every((v) => v.totalDutyDays === 0));
          assert.equal(
            (await records.listRecords('volunteers', new URLSearchParams()))
              .total,
            6,
          );
        },
      );
      await t.test(
        'first attendance creates eligibility; daily uniqueness spans payment types',
        async () => {
          await submit(paid, day(1), [zara, amina, bina]);
          assert.equal((await monthly.monthlyVolunteers(q())).total, 3);
          await assert.rejects(
            submit(unpaid, day(1), [zara, zero]),
            (e) => e.status === 409,
          );
          assert.equal(
            await db
              .collection('attendance')
              .countDocuments({ volunteerId: zero._id }),
            0,
          );
          for (let i = 2; i <= 5; i++) {
            await submit(paid, day(i), i <= 3 ? [zara, amina, bina] : [zara]);
            if (i > 3) await submit(unpaid, day(i), [amina, bina]);
          }
          for (let i = 1; i <= 3; i++) await submit(unpaid, day(i), [helper]);
          const stamp = new Date();
          await db.collection('attendance').insertOne({
            volunteerId: legacy._id,
            eventId: paid._id,
            attendanceDate: day(1),
            createdAt: stamp,
            updatedAt: stamp,
          });
        },
      );
      await t.test(
        'month ranking uses days descending, event diversity ascending, names and IDs',
        async () => {
          const result = await monthly.monthlyVolunteers(q());
          assert.deepEqual(
            result.items
              .slice(0, 3)
              .map((v) => [
                v.fullName,
                v.totalDutyDays,
                v.totalDistinctEvents,
                v.rank,
              ]),
            [
              ['Zara Concentrated', 5, 1, 1],
              ['Amina Diverse', 5, 2, 2],
              ['Bina Diverse', 5, 2, 2],
            ],
          );
          assert.ok(!result.items.some((v) => v._id.equals(zero._id)));
          for (const v of result.items)
            assert.equal(
              v.totalDutyDays,
              v.paidDutyDays + v.unpaidDutyDays + v.unclassifiedDutyDays,
            );
          const diverse = result.items.find((v) => v._id.equals(amina._id));
          assert.equal(diverse.paidDutyDays, 3);
          assert.equal(diverse.unpaidDutyDays, 2);
          assert.equal(diverse.totalDistinctPaidEvents, 1);
          assert.equal(diverse.totalDistinctUnpaidEvents, 1);
          const first = await monthly.monthlyVolunteers(
            q({ sort: 'eventsDesc' }),
          );
          assert.equal(first.items[0].fullName, 'Amina Diverse');
        },
      );
      await t.test(
        'payment filters exclude nonmatching volunteers and retain an explicit overall monthly total',
        async () => {
          const result = await monthly.monthlyVolunteers(
            q({ paymentType: 'unpaid' }),
          );
          assert.equal(result.total, 3);
          const row = result.items.find((v) => v._id.equals(amina._id));
          assert.equal(row.totalDutyDays, 2);
          assert.equal(row.overallMonthlyDutyDays, 5);
          assert.equal(row.totalDistinctEvents, 1);
          assert.ok(!result.items.some((v) => v._id.equals(zara._id)));
        },
      );
      await t.test(
        'paid allocation priority is advisory and includes zero-duty and unclassified profiles',
        async () => {
          const result = await monthly.monthlyVolunteers(
            q({ sort: 'paidPriority' }),
            true,
          );
          assert.deepEqual(
            result.items.map((v) => v.fullName),
            [
              'Unpaid Helper',
              'Zero New',
              'Legacy Unknown',
              'Amina Diverse',
              'Bina Diverse',
              'Zara Concentrated',
            ],
          );
          assert.equal(result.items[2].unclassifiedDutyDays, 1);
          const zeros = await monthly.monthlyVolunteers(
            q({ zeroDuty: 'true' }),
            true,
          );
          assert.equal(zeros.total, 1);
          assert.equal(zeros.items[0].fullName, 'Zero New');
        },
      );
      await t.test(
        'candidate statistics follow the selected attendance month and show selected-event/date conflicts',
        async () => {
          const result = await monthly.attendanceCandidates(
            new URLSearchParams({
              q: 'Amina',
              attendanceDate: day(1),
              eventId: paid._id.toString(),
            }),
          );
          const row = result.items[0];
          assert.equal(result.month, targetMonth);
          assert.equal(row.totalDutyDays, 5);
          assert.equal(row.selectedEventDutyDays, 3);
          assert.equal(row.alreadyAttended, true);
          assert.equal(row.existingAttendance[0].eventName, 'Paid initiative');
        },
      );
      await t.test(
        'changing event classification never rewrites existing snapshots',
        async () => {
          await records.updateEvent(paid._id.toString(), {
            paymentType: 'unpaid',
          });
          const stats = await reports.volunteerStats(
            zara._id.toString(),
            new URLSearchParams({ period: 'specific', month: targetMonth }),
          );
          assert.equal(stats.paidDutyDays, 5);
          assert.equal(stats.unpaidDutyDays, 0);
          assert.equal(
            (
              await db
                .collection('attendance')
                .findOne({ volunteerId: legacy._id })
            ).paymentType,
            undefined,
          );
        },
      );
      await t.test(
        'legacy classification is explicit, atomic, auditable, and cannot overwrite already classified records',
        async () => {
          const unknown = await db
            .collection('attendance')
            .findOne({ volunteerId: legacy._id });
          const known = await db
            .collection('attendance')
            .findOne({ volunteerId: amina._id });
          await assert.rejects(
            attendance.classifyAttendance({
              attendanceIds: [unknown._id.toString()],
              paymentType: 'paid',
            }),
            (e) => e.status === 400,
          );
          const input = {
            paymentType: 'paid',
            confirmed: true,
            classificationNote: 'Verified historical roster',
            attendanceIds: [unknown._id.toString(), known._id.toString()],
          };
          await assert.rejects(
            attendance.classifyAttendance(input),
            (e) => e.status === 409,
          );
          assert.equal(
            (await db.collection('attendance').findOne({ _id: unknown._id }))
              .paymentType,
            undefined,
          );
          await attendance.classifyAttendance({
            ...input,
            attendanceIds: [unknown._id.toString()],
          });
          const updated = await db
            .collection('attendance')
            .findOne({ _id: unknown._id });
          assert.equal(updated.paymentType, 'paid');
          assert.equal(updated.paymentHistory[0].from, null);
          assert.equal(
            (await monthly.monthlyVolunteers(q({ q: 'Legacy' }))).items[0]
              .paidDutyDays,
            1,
          );
        },
      );
      await t.test(
        'corrections preserve snapshots unless explicitly changed; deletions remove eligibility',
        async () => {
          const record = await db
            .collection('attendance')
            .findOne({ volunteerId: amina._id, attendanceDate: day(1) });
          await attendance.correctAttendance(record._id.toString(), {
            attendanceDate: day(6),
          });
          assert.equal(
            (await db.collection('attendance').findOne({ _id: record._id }))
              .paymentType,
            'paid',
          );
          await attendance.correctAttendance(record._id.toString(), {
            paymentType: 'unpaid',
            confirmPaymentType: true,
            classificationNote: 'Corrected historical duty classification',
          });
          assert.equal(
            (await monthly.monthlyVolunteers(q({ q: 'Amina' }))).items[0]
              .unpaidDutyDays,
            3,
          );
          for (const row of await db
            .collection('attendance')
            .find({ volunteerId: zara._id })
            .toArray())
            await attendance.removeAttendance(row._id.toString());
          assert.equal(
            (await monthly.monthlyVolunteers(q({ q: 'Zara' }))).total,
            0,
          );
          assert.equal(
            (await monthly.monthlyVolunteers(q({ q: 'Zara' }), true)).items[0]
              .totalDutyDays,
            0,
          );
          assert.ok(await records.getRecord('volunteers', zara._id.toString()));
        },
      );
      await t.test(
        'identical names use internal IDs as a deterministic final display order',
        async () => {
          const input = {
            fullName: 'Identical Name',
            misPending: true,
            contactNumber: '01700000000',
            unit: 'Identical QA',
          };
          const people = [
            await records.createVolunteer(input),
            await records.createVolunteer(input),
          ];
          await submit(unpaid, day(10), people);
          const result = await monthly.monthlyVolunteers(
            new URLSearchParams({ month: targetMonth, unit: 'Identical QA' }),
          );
          assert.deepEqual(
            result.items.map((v) => v._id.toString()),
            people.map((v) => v._id.toString()).sort(),
          );
          assert.deepEqual(
            result.items.map((v) => v.rank),
            [1, 1],
          );
        },
      );
      await t.test(
        'December/January and new months recalculate without resetting history',
        async () => {
          const person = await records.createVolunteer({
            fullName: 'Calendar Test',
            misPending: true,
            contactNumber: '01700000000',
            unit: 'Calendar QA',
          });
          await submit(unpaid, '2025-12-31', [person]);
          await submit(unpaid, '2026-01-01', [person]);
          const select = (month) =>
            monthly.monthlyVolunteers(
              new URLSearchParams({ unit: 'Calendar QA', month }),
            );
          assert.equal((await select('2025-12')).items[0].totalDutyDays, 1);
          assert.equal((await select('2026-01')).items[0].totalDutyDays, 1);
          assert.equal((await select('2026-02')).total, 0);
          assert.equal(
            (await reports.volunteerMonths(person._id.toString())).length,
            2,
          );
          assert.equal(
            await db
              .collection('attendance')
              .countDocuments({ volunteerId: person._id }),
            2,
          );
          const current = await monthly.monthlyVolunteers(
            new URLSearchParams({ unit: 'Calendar QA' }),
          );
          assert.equal(current.month, today().slice(0, 7));
          assert.equal(current.total, 0);
          await submit(unpaid, today(), [person]);
          assert.equal(
            (
              await monthly.monthlyVolunteers(
                new URLSearchParams({ unit: 'Calendar QA' }),
              )
            ).total,
            1,
          );
        },
      );
    } catch (error) {
      throw new Error(
        `Monthly integration setup failed (${error?.name || 'Error'}). Check Atlas connectivity and permissions.`,
      );
    } finally {
      try {
        if (db?.databaseName === name && name.startsWith('voluntrack_test_'))
          await db.dropDatabase();
      } finally {
        if (client) await client.close();
      }
      if (originalDb === undefined) delete process.env.MONGODB_DB;
      else process.env.MONGODB_DB = originalDb;
    }
  },
);

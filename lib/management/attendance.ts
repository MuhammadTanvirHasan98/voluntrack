import 'server-only';
import { ObjectId, type ClientSession, type Db, type Document } from 'mongodb';
import { getMongoClient } from '../mongodb';
import { database, id } from './database';
import { AppError, attendanceDate, object, paymentType, text } from './domain';
import type { EventLocationConfig } from './types';

interface AttendanceDocument {
  _id?: ObjectId;
  volunteerId: ObjectId;
  eventId: ObjectId;
  attendanceDate: string;
  locationId?: string;
  locationName?: string;
  createdAt: Date;
  updatedAt: Date;
  paymentType?: 'paid' | 'unpaid' | null;
  paymentHistory?: Document[];
}

async function conflicts(
  db: Db,
  volunteerIds: ObjectId[],
  day: string,
  exclude?: ObjectId,
  session?: ClientSession,
) {
  return db
    .collection<AttendanceDocument>('attendance')
    .aggregate(
      [
        {
          $match: {
            volunteerId: { $in: volunteerIds },
            attendanceDate: day,
            ...(exclude ? { _id: { $ne: exclude } } : {}),
          },
        },
        {
          $lookup: {
            from: 'volunteers',
            localField: 'volunteerId',
            foreignField: '_id',
            as: 'person',
          },
        },
        {
          $lookup: {
            from: 'events',
            localField: 'eventId',
            foreignField: '_id',
            as: 'event',
          },
        },
        {
          $project: {
            _id: 0,
            attendanceId: '$_id',
            volunteerId: 1,
            eventId: 1,
            attendanceDate: 1,
            locationName: 1,
            fullName: { $arrayElemAt: ['$person.fullName', 0] },
            misId: { $arrayElemAt: ['$person.misId', 0] },
            eventName: { $arrayElemAt: ['$event.name', 0] },
          },
        },
      ],
      { session },
    )
    .toArray();
}
async function lockAndValidate(
  db: Db,
  session: ClientSession,
  eventId: ObjectId,
  volunteers: ObjectId[],
  day: unknown,
  historical: boolean,
  existing?: AttendanceDocument,
) {
  // Write locks serialize status/date edits with attendance, preventing a
  // transaction from validating stale volunteer or event state.
  const event = await db
    .collection<EventLocationConfig & Document>('events')
    .findOneAndUpdate(
      { _id: eventId },
      { $set: { _attendanceLock: new ObjectId() } },
      { session, returnDocument: 'after' },
    );
  if (!event) throw new AppError(404, 'The selected event no longer exists.');
  if (
    event.status !== 'Ongoing' &&
    !(historical && event.status === 'Completed') &&
    !existing?.eventId.equals(eventId)
  )
    throw new AppError(
      400,
      'Select an ongoing event. Historical entry can also use completed events.',
    );
  const selectedDate = attendanceDate(day, {
    startDate: event.startDate,
    endDate: event.endDate,
  });
  await db
    .collection('volunteers')
    .updateMany(
      { _id: { $in: volunteers } },
      { $set: { _attendanceLock: new ObjectId() } },
      { session },
    );
  const people = await db
    .collection('volunteers')
    .find(
      { _id: { $in: volunteers } },
      { session, projection: { fullName: 1, status: 1, misId: 1 } },
    )
    .toArray();
  if (people.length !== volunteers.length)
    throw new AppError(
      400,
      'One or more selected volunteers are not registered. No attendance was saved.',
    );
  const inactive = people.filter(
    (v) => v.status !== 'Active' && !existing?.volunteerId.equals(v._id),
  );
  if (inactive.length)
    throw new AppError(
      409,
      'Inactive volunteers cannot receive new attendance.',
      {
        inactive: inactive.map((v) => ({
          volunteerId: v._id,
          fullName: v.fullName,
        })),
      },
    );
  return { day: selectedDate, event };
}

function resolveLocation(
  event: EventLocationConfig,
  locationId: unknown,
  day: string,
  prior?: AttendanceDocument,
  sameVolunteer = false,
) {
  const selected = locationId === undefined ? prior?.locationId : locationId;
  if (selected == null) {
    if (
      prior?.locationId ||
      (event.multipleLocations &&
        !(prior && sameVolunteer && day === prior.attendanceDate))
    )
      throw new AppError(400, 'Select a location for this event.');
    return;
  }
  const location = event.locations?.find((l) => l.id === selected);
  if (!location)
    throw new AppError(400, 'Select a location belonging to this event.');
  const retaining = prior?.locationId === location.id;
  const historicalCorrection = retaining && sameVolunteer;
  if (
    (!event.multipleLocations && !historicalCorrection) ||
    (location.retiredOn && (!historicalCorrection || day > location.retiredOn))
  )
    throw new AppError(
      400,
      'This location is unavailable for this attendance.',
    );
  return {
    locationId: location.id,
    locationName: (retaining && prior.locationName) || location.name,
  };
}

export async function submitAttendance(input: unknown) {
  const b = object(input),
    eventId = id(b.eventId);
  if (
    !Array.isArray(b.volunteerIds) ||
    b.volunteerIds.length < 1 ||
    b.volunteerIds.length > 1000
  )
    throw new AppError(400, 'Select between 1 and 1,000 volunteers.');
  const ids = b.volunteerIds.map(id);
  if (new Set(ids.map((v) => v.toHexString())).size !== ids.length)
    throw new AppError(400, 'A volunteer is selected more than once.');
  const db = await database(),
    client = await getMongoClient();
  try {
    return await client.withSession((session) =>
      session.withTransaction(
        async () => {
          const { day, event } = await lockAndValidate(
            db,
            session,
            eventId,
            ids,
            b.attendanceDate,
            b.historical === true,
          );
          const location = resolveLocation(event, b.locationId, day);
          if (!['paid', 'unpaid'].includes(event.paymentType))
            throw new AppError(
              409,
              'Classify this event as Paid or Unpaid before recording attendance.',
            );
          if (
            b.expectedPaymentType !== undefined &&
            b.expectedPaymentType !== event.paymentType
          )
            throw new AppError(
              409,
              'The event payment type changed. Refresh the event selection and review before submitting.',
            );
          let snapshot = paymentType(event.paymentType);
          if (b.paymentType !== undefined) {
            if (b.confirmPaymentType !== true)
              throw new AppError(
                400,
                'Confirm the applicable payment classification.',
              );
            snapshot = paymentType(b.paymentType);
          }
          const existing = await conflicts(db, ids, day, undefined, session);
          if (existing.length)
            throw new AppError(
              409,
              'Attendance conflicts found. The entire batch was cancelled.',
              { conflicts: existing },
            );
          const now = new Date();
          await db.collection<AttendanceDocument>('attendance').insertMany(
            ids.map((volunteerId) => ({
              volunteerId,
              eventId,
              ...location,
              paymentType: snapshot,
              attendanceDate: day,
              createdAt: now,
              updatedAt: now,
            })),
            { session, ordered: true },
          );
          return {
            saved: ids.length,
            eventId,
            attendanceDate: day,
            ...(location && { locationId: location.locationId }),
          };
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
          maxCommitTimeMS: 10000,
        },
      ),
    );
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new AppError(
        409,
        'Another submission already recorded attendance for this date. The entire batch was cancelled.',
        { conflicts: await conflicts(db, ids, String(b.attendanceDate)) },
      );
    throw error;
  }
}
export async function correctAttendance(recordId: string, input: unknown) {
  const b = object(input),
    key = id(recordId),
    db = await database(),
    client = await getMongoClient();
  let volunteerId: ObjectId | undefined,
    day = '';
  try {
    return await client.withSession((session) =>
      session.withTransaction(
        async () => {
          const existing = await db
            .collection<AttendanceDocument>('attendance')
            .findOne({ _id: key }, { session });
          if (!existing)
            throw new AppError(404, 'Attendance record not found.');
          volunteerId =
            b.volunteerId === undefined
              ? existing.volunteerId
              : id(b.volunteerId);
          const eventId =
            b.eventId === undefined ? existing.eventId : id(b.eventId);
          const validated = await lockAndValidate(
            db,
            session,
            eventId,
            [volunteerId],
            b.attendanceDate ?? existing.attendanceDate,
            true,
            existing,
          );
          day = validated.day;
          const sameEvent = existing.eventId.equals(eventId);
          const location = resolveLocation(
            validated.event,
            b.locationId,
            day,
            sameEvent ? existing : undefined,
            existing.volunteerId.equals(volunteerId),
          );
          const changes: Document = {
            volunteerId,
            eventId,
            ...location,
            attendanceDate: day,
            updatedAt: new Date(),
          };
          let history: Document | undefined;
          if (!sameEvent && b.paymentType === undefined)
            throw new AppError(
              400,
              'When changing the event, explicitly confirm the payment classification for this duty.',
            );
          if (b.paymentType !== undefined) {
            if (b.confirmPaymentType !== true)
              throw new AppError(
                400,
                'Confirm the historical payment classification before changing it.',
              );
            changes.paymentType = paymentType(b.paymentType);
            history = {
              from: existing.paymentType ?? null,
              to: changes.paymentType,
              changedAt: new Date(),
              note: text(
                b.classificationNote,
                'Classification reason',
                true,
                500,
              ),
            };
          }
          const found = await conflicts(db, [volunteerId!], day, key, session);
          if (found.length)
            throw new AppError(
              409,
              'This volunteer already has attendance on that date.',
              { conflicts: found },
            );
          const result = await db
            .collection<AttendanceDocument>('attendance')
            .findOneAndUpdate(
              { _id: key },
              {
                $set: changes,
                ...(!location &&
                  existing.locationId && {
                    $unset: { locationId: '', locationName: '' },
                  }),
                ...(history ? { $push: { paymentHistory: history } } : {}),
              },
              { session, returnDocument: 'after' },
            );
          if (!result)
            throw new AppError(404, 'Attendance record no longer exists.');
          return result;
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
          maxCommitTimeMS: 10000,
        },
      ),
    );
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new AppError(
        409,
        'Another submission already recorded this volunteer on that date.',
        {
          conflicts: await conflicts(
            db,
            volunteerId ? [volunteerId] : [],
            day,
            key,
          ),
        },
      );
    throw error;
  }
}
export async function removeAttendance(recordId: string) {
  const result = await (
    await database()
  )
    .collection('attendance')
    .deleteOne({ _id: id(recordId) });
  if (!result.deletedCount)
    throw new AppError(404, 'Attendance record not found.');
  return { removed: true };
}

/** Explicit, atomic migration of selected legacy records. Never infer history
 * from the event's current classification and never overwrite classified rows. */
export async function classifyAttendance(input: unknown) {
  const b = object(input),
    type = paymentType(b.paymentType);
  if (b.confirmed !== true)
    throw new AppError(
      400,
      'Confirm the historical classification before applying it.',
    );
  const note = text(b.classificationNote, 'Classification reason', true, 500);
  if (
    !Array.isArray(b.attendanceIds) ||
    !b.attendanceIds.length ||
    b.attendanceIds.length > 1000
  )
    throw new AppError(400, 'Select 1–1,000 unclassified attendance records.');
  const ids = b.attendanceIds.map(id);
  if (new Set(ids.map((i) => i.toString())).size !== ids.length)
    throw new AppError(400, 'Duplicate attendance IDs.');
  const db = await database(),
    client = await getMongoClient();
  return client.withSession((session) =>
    session.withTransaction(
      async () => {
        const filter = {
          _id: { $in: ids },
          paymentType: { $nin: ['paid', 'unpaid'] as const },
        };
        const records = await db
          .collection<AttendanceDocument>('attendance')
          .find(filter, { session })
          .toArray();
        if (records.length !== ids.length)
          throw new AppError(
            409,
            'Some records were removed or already classified. Refresh and review the selection; nothing was changed.',
          );
        const now = new Date();
        const result = await db
          .collection<AttendanceDocument>('attendance')
          .updateMany(
            filter,
            {
              $set: { paymentType: type, updatedAt: now },
              $push: {
                paymentHistory: { from: null, to: type, changedAt: now, note },
              },
            },
            { session },
          );
        if (result.modifiedCount !== ids.length)
          throw new AppError(
            409,
            'The selected records changed. No classification was saved.',
          );
        return { classified: result.modifiedCount };
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary',
      },
    ),
  );
}

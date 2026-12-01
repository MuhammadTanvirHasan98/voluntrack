import 'server-only';
import { ObjectId, type Document } from 'mongodb';
import { database, id } from './database';
import {
  AppError,
  eventInput,
  object,
  pagination,
  text,
  today,
  volunteerInput,
  paymentType,
} from './domain';
import { getMongoClient } from '../mongodb';
import type { EventLocationConfig } from './types';

export function eventLocations(
  input: Record<string, unknown>,
  before: EventLocationConfig = {},
) {
  const mode = input.multipleLocations ?? before.multipleLocations;
  if (
    input.multipleLocations !== undefined &&
    typeof input.multipleLocations !== 'boolean'
  )
    throw new AppError(400, 'Multiple Locations must be on or off.');
  if (mode !== true) {
    if (input.locations !== undefined)
      throw new AppError(400, 'Enable Multiple Locations to edit locations.');
    return mode === undefined ? {} : { multipleLocations: false };
  }

  // Omitted IDs stay in the document. Retirement is explicit and permanent.
  const locations = new Map((before.locations ?? []).map((l) => [l.id, l]));
  if (input.locations !== undefined) {
    if (!Array.isArray(input.locations))
      throw new AppError(400, 'Locations must be a list.');
    const edited = new Set<string>();
    const retiredOn = today();
    for (const value of input.locations) {
      const row = object(value);
      const prior =
        typeof row.id === 'string' ? locations.get(row.id) : undefined;
      if (row.id !== undefined && (!prior || edited.has(prior.id)))
        throw new AppError(
          400,
          'An unknown or duplicate location ID was supplied.',
        );
      if (row.retire !== undefined && (row.retire !== true || !prior))
        throw new AppError(400, 'Only a saved location can be retired.');
      const name = text(row.name, 'Location name', true, 250);
      if (prior) edited.add(prior.id);
      if (prior?.retiredOn) {
        if (name !== prior.name)
          throw new AppError(409, 'A retired location cannot be renamed.');
        continue;
      }
      const locationId = prior?.id ?? new ObjectId().toHexString();
      locations.set(locationId, {
        id: locationId,
        name,
        ...(row.retire ? { retiredOn } : {}),
      });
    }
  }
  const all = [...locations.values()];
  if (all.filter((l) => !l.retiredOn).length < 2)
    throw new AppError(
      400,
      'Multiple Locations requires at least two active locations.',
    );
  if (new Set(all.map((l) => l.name.toLowerCase())).size !== all.length)
    throw new AppError(400, 'Location names must be unique.');
  return { multipleLocations: true, locations: all };
}

export const safeProjection = { _attendanceLock: 0 };
export function searchFilter(query: string | null, fields: string[]): Document {
  const q = text(query, 'Search', false, 120);
  if (!q) return {};
  const pattern = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    $or: fields.map((field) => ({
      [field]: { $regex: pattern, $options: 'i' },
    })),
  };
}
export async function listRecords(
  kind: 'volunteers' | 'events',
  params: URLSearchParams,
) {
  const db = await database(),
    { page, limit, skip } = pagination(params);
  const filter = searchFilter(
    params.get('q'),
    kind === 'volunteers'
      ? ['fullName', 'misId', 'contactNumber']
      : ['name', 'location', 'locations.name'],
  );
  if (params.get('status')) {
    const statuses =
      kind === 'volunteers'
        ? ['Active', 'Inactive']
        : ['Ongoing', 'Completed', 'Inactive'];
    if (!statuses.includes(params.get('status')!))
      throw new AppError(400, 'Invalid status filter.');
    filter.status = params.get('status');
  }
  if (kind === 'events' && params.get('paymentType'))
    filter.paymentType =
      params.get('paymentType') === 'unclassified'
        ? { $nin: ['paid', 'unpaid'] }
        : paymentType(params.get('paymentType'));
  if (kind === 'events' && params.get('attendance') === 'historical')
    filter.status = { $in: ['Ongoing', 'Completed'] };
  if (params.get('unit') && kind === 'volunteers')
    filter.unit = text(params.get('unit'), 'Unit', false, 100);
  const [items, total] = await Promise.all([
    db
      .collection(kind)
      .find(filter, { projection: safeProjection })
      .sort(
        kind === 'volunteers'
          ? { fullName: 1, _id: 1 }
          : { createdAt: -1, _id: 1 },
      )
      .skip(skip)
      .limit(limit)
      .toArray(),
    db.collection(kind).countDocuments(filter),
  ]);
  const units =
    kind === 'volunteers'
      ? (await db.collection('volunteers').distinct('unit'))
          .filter(Boolean)
          .sort()
      : undefined;
  return { items, total, page, limit, units };
}
export async function getRecord(
  kind: 'volunteers' | 'events',
  recordId: string,
) {
  const found = await (
    await database()
  )
    .collection(kind)
    .findOne({ _id: id(recordId) }, { projection: safeProjection });
  if (!found) throw new AppError(404, 'Record not found.');
  return found;
}
export async function createVolunteer(input: unknown) {
  const fields = volunteerInput(input),
    db = await database(),
    now = new Date();
  const doc = { ...fields, createdAt: now, updatedAt: now };
  try {
    const result = await db.collection('volunteers').insertOne(doc);
    return { ...doc, _id: result.insertedId };
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new AppError(
        409,
        'This MIS ID is already assigned to another volunteer.',
      );
    throw error;
  }
}
export async function updateVolunteer(recordId: string, input: unknown) {
  const b = object(input),
    before = await getRecord('volunteers', recordId);
  const fields = volunteerInput({
    ...before,
    ...b,
    misPending:
      b.misPending ?? (b.misId === undefined && before.misId === null),
  });
  try {
    return await (
      await database()
    )
      .collection('volunteers')
      .findOneAndUpdate(
        { _id: id(recordId) },
        { $set: { ...fields, updatedAt: new Date() } },
        { returnDocument: 'after', projection: safeProjection },
      );
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new AppError(
        409,
        'This MIS ID is already assigned to another volunteer.',
      );
    throw error;
  }
}
export async function createEvent(input: unknown) {
  const b = object(input),
    fields = { ...eventInput(b), ...eventLocations(b) },
    db = await database(),
    now = new Date();
  const doc = { ...fields, createdAt: now, updatedAt: now };
  const result = await db.collection('events').insertOne(doc);
  return { ...doc, _id: result.insertedId };
}
export async function updateEvent(recordId: string, input: unknown) {
  const db = await database(),
    client = await getMongoClient(),
    b = object(input),
    key = id(recordId);
  return client.withSession((session) =>
    session.withTransaction(
      async () => {
        const before = await db
          .collection<EventLocationConfig & Document>('events')
          .findOne({ _id: key }, { session });
        if (!before) throw new AppError(404, 'Event not found.');
        const fields = {
          ...eventInput({ ...before, ...b }),
          ...eventLocations(b, before),
        };
        const result = await db
          .collection('events')
          .findOneAndUpdate(
            { _id: key },
            { $set: { ...fields, updatedAt: new Date() } },
            { session, returnDocument: 'after', projection: safeProjection },
          );
        const outside: Document[] = [];
        if (fields.startDate)
          outside.push({ attendanceDate: { $lt: fields.startDate } });
        if (fields.endDate)
          outside.push({ attendanceDate: { $gt: fields.endDate } });
        if (
          outside.length &&
          (await db
            .collection('attendance')
            .findOne({ eventId: key, $or: outside }, { session }))
        )
          throw new AppError(
            409,
            'These dates would exclude existing attendance. Correct the attendance records first.',
          );
        return result;
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary',
      },
    ),
  );
}

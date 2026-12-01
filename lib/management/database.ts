import 'server-only';
import { ObjectId, type Db, type Document } from 'mongodb';
import { getMongoDb } from '../mongodb';
import { AppError } from './domain';

export const id = (value: unknown) => {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value))
    throw new AppError(400, 'Invalid record ID.');
  return new ObjectId(value);
};
export const schemas: Record<string, Document> = {
  volunteers: {
    bsonType: 'object',
    required: [
      'fullName',
      'misId',
      'contactNumber',
      'status',
      'createdAt',
      'updatedAt',
    ],
    properties: {
      _id: { bsonType: 'objectId' },
      fullName: { bsonType: 'string', minLength: 1, maxLength: 120 },
      misId: { bsonType: ['string', 'null'], minLength: 1 },
      contactNumber: { bsonType: 'string', minLength: 1 },
      bkashNumber: { bsonType: 'string' },
      joiningDate: { bsonType: ['string', 'null'] },
      profileImage: { bsonType: 'string', maxLength: 420000 },
      unit: { bsonType: 'string' },
      status: { enum: ['Active', 'Inactive'] },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    },
  },
  events: {
    bsonType: 'object',
    required: ['name', 'status', 'createdAt', 'updatedAt'],
    properties: {
      paymentType: { enum: ['paid', 'unpaid', null] },
      _id: { bsonType: 'objectId' },
      name: { bsonType: 'string', minLength: 1 },
      description: { bsonType: 'string' },
      location: { bsonType: 'string' },
      multipleLocations: { bsonType: 'bool' },
      locations: {
        bsonType: 'array',
        items: {
          bsonType: 'object',
          required: ['id', 'name'],
          properties: {
            id: { bsonType: 'string', pattern: '^[a-f0-9]{24}$' },
            name: { bsonType: 'string', minLength: 1, maxLength: 250 },
            retiredOn: {
              bsonType: 'string',
              pattern: '^\\d{4}-\\d{2}-\\d{2}$',
            },
          },
        },
      },
      startDate: { bsonType: ['string', 'null'] },
      endDate: { bsonType: ['string', 'null'] },
      status: { enum: ['Ongoing', 'Completed', 'Inactive'] },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    },
  },
  attendance: {
    bsonType: 'object',
    required: [
      'volunteerId',
      'eventId',
      'attendanceDate',
      'createdAt',
      'updatedAt',
    ],
    properties: {
      paymentType: { enum: ['paid', 'unpaid', null] },
      _id: { bsonType: 'objectId' },
      volunteerId: { bsonType: 'objectId' },
      eventId: { bsonType: 'objectId' },
      locationId: { bsonType: 'string', pattern: '^[a-f0-9]{24}$' },
      locationName: { bsonType: 'string', minLength: 1, maxLength: 250 },
      attendanceDate: { bsonType: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    },
  },
};
export async function initializeDatabase(db: Db) {
  for (const [name, schema] of Object.entries(schemas)) {
    try {
      await db.createCollection(name, {
        validator: { $jsonSchema: schema },
        validationLevel: 'strict',
      });
    } catch (error) {
      if ((error as { code?: number }).code !== 48) throw error;
      await db.command({
        collMod: name,
        validator: { $jsonSchema: schema },
        validationLevel: 'strict',
      });
    }
  }
  await db.collection('volunteers').createIndexes([
    {
      key: { misId: 1 },
      name: 'unique_assigned_mis',
      unique: true,
      partialFilterExpression: { misId: { $type: 'string' } },
    },
    { key: { status: 1, unit: 1, fullName: 1 }, name: 'volunteer_filters' },
    { key: { fullName: 1 }, name: 'volunteer_name' },
    { key: { contactNumber: 1 }, name: 'volunteer_contact' },
  ]);
  await db.collection('events').createIndexes([
    { key: { status: 1, name: 1 }, name: 'event_filters' },
    {
      key: { paymentType: 1, status: 1, name: 1 },
      name: 'event_payment_filters',
    },
  ]);
  await db.collection('attendance').createIndexes([
    {
      key: { volunteerId: 1, attendanceDate: 1 },
      unique: true,
      name: 'one_duty_per_volunteer_date',
    },
    {
      key: { eventId: 1, attendanceDate: 1, volunteerId: 1 },
      name: 'event_daily_attendance',
    },
    { key: { attendanceDate: -1, eventId: 1 }, name: 'attendance_calendar' },
    { key: { createdAt: -1 }, name: 'recent_submissions' },
    {
      key: { attendanceDate: 1, paymentType: 1, volunteerId: 1, eventId: 1 },
      name: 'monthly_payment_statistics',
    },
  ]);
}
const globals = globalThis as typeof globalThis & {
  __voluntrackSchema?: Map<string, Promise<void>>;
};
const initialized = (globals.__voluntrackSchema ??= new Map());
export async function database() {
  const db = await getMongoDb();
  const schemaKey = db.databaseName + ':locations-v1';
  if (!initialized.has(schemaKey)) {
    initialized.set(
      schemaKey,
      initializeDatabase(db).catch((error) => {
        initialized.delete(schemaKey);
        throw error;
      }),
    );
  }
  await initialized.get(schemaKey);
  return db;
}

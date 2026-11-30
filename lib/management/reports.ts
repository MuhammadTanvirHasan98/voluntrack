import 'server-only';
import type { Document } from 'mongodb';
import { database, id } from './database';
import { dateRange, pagination, today, weekStart, text } from './domain';
import {
  monthlyVolunteers,
  paymentMatch,
  paymentAccumulators,
} from './monthly';
import { getRecord, searchFilter } from './records';

export function attendanceMatch(params: URLSearchParams): Document {
  const { from, to } = dateRange(params),
    match: Document = {};
  if (from || to)
    match.attendanceDate = {
      ...(from ? { $gte: from } : {}),
      ...(to ? { $lte: to } : {}),
    };
  if (params.get('eventId')) match.eventId = id(params.get('eventId'));
  if (params.get('volunteerId'))
    match.volunteerId = id(params.get('volunteerId'));
  return { ...match, ...paymentMatch(params.get('paymentType')) };
}
const joins: Document[] = [
  {
    $lookup: {
      from: 'volunteers',
      localField: 'volunteerId',
      foreignField: '_id',
      as: 'volunteer',
    },
  },
  { $unwind: '$volunteer' },
  {
    $lookup: {
      from: 'events',
      localField: 'eventId',
      foreignField: '_id',
      as: 'event',
    },
  },
  { $unwind: '$event' },
  { $unset: ['volunteer._attendanceLock', 'event._attendanceLock'] },
];
function joinedMatch(params: URLSearchParams) {
  const match = searchFilter(params.get('q'), [
    'volunteer.fullName',
    'volunteer.misId',
    'volunteer.contactNumber',
  ]);
  if (params.get('unit'))
    match['volunteer.unit'] = text(params.get('unit'), 'Unit', false, 100);
  return match;
}
async function paginate(
  collection: string,
  pipeline: Document[],
  params: URLSearchParams,
) {
  const db = await database(),
    { page, limit, skip } = pagination(params);
  const [result] = await db
    .collection(collection)
    .aggregate([
      ...pipeline,
      {
        $facet: {
          items: [{ $skip: skip }, { $limit: limit }],
          total: [{ $count: 'value' }],
        },
      },
    ])
    .toArray();
  return {
    items: result?.items || [],
    total: result?.total[0]?.value || 0,
    page,
    limit,
  };
}
export async function listAttendance(params: URLSearchParams) {
  return paginate(
    'attendance',
    [
      { $match: attendanceMatch(params) },
      ...joins,
      { $match: joinedMatch(params) },
      { $sort: { attendanceDate: -1, 'volunteer.fullName': 1, _id: 1 } },
    ],
    params,
  );
}
export async function volunteerStats(
  volunteerId: string,
  params: URLSearchParams,
) {
  await getRecord('volunteers', volunteerId);
  const db = await database(),
    current = today(),
    week = weekStart(current),
    month = current.slice(0, 7) + '-01';
  const selected = new URLSearchParams(params);
  if (!selected.has('period')) selected.set('period', 'month');
  const [result] = await db
    .collection('attendance')
    .aggregate([
      {
        $match: { ...attendanceMatch(selected), volunteerId: id(volunteerId) },
      },
      {
        $facet: {
          summary: [
            {
              $group: {
                _id: null,
                ...paymentAccumulators,
                totalDutyDays: { $sum: 1 },
                events: { $addToSet: '$eventId' },
                monthDutyDays: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          { $gte: ['$attendanceDate', month] },
                          { $lte: ['$attendanceDate', current] },
                        ],
                      },
                      1,
                      0,
                    ],
                  },
                },
                weekDutyDays: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          { $gte: ['$attendanceDate', week] },
                          { $lte: ['$attendanceDate', current] },
                        ],
                      },
                      1,
                      0,
                    ],
                  },
                },
                lastDutyDate: { $max: '$attendanceDate' },
              },
            },
          ],
          events: [
            {
              $group: {
                _id: '$eventId',
                ...paymentAccumulators,
                dutyDays: { $sum: 1 },
                firstDate: { $min: '$attendanceDate' },
                lastDate: { $max: '$attendanceDate' },
              },
            },
            {
              $lookup: {
                from: 'events',
                localField: '_id',
                foreignField: '_id',
                as: 'event',
              },
            },
            { $unwind: '$event' },
            { $unset: 'event._attendanceLock' },
            { $sort: { dutyDays: -1, 'event.name': 1, _id: 1 } },
          ],
        },
      },
    ])
    .toArray();
  const summary = result?.summary[0];
  return {
    paidDutyDays: summary?.paidDutyDays || 0,
    unpaidDutyDays: summary?.unpaidDutyDays || 0,
    unclassifiedDutyDays: summary?.unclassifiedDutyDays || 0,
    totalDistinctPaidEvents: summary?.paidEventIds.filter(Boolean).length || 0,
    totalDistinctUnpaidEvents:
      summary?.unpaidEventIds.filter(Boolean).length || 0,
    totalDutyDays: summary?.totalDutyDays || 0,
    distinctEvents: summary?.events.length || 0,
    monthDutyDays: summary?.monthDutyDays || 0,
    weekDutyDays: summary?.weekDutyDays || 0,
    lastDutyDate: summary?.lastDutyDate || null,
    events: result?.events || [],
  };
}
export async function eventStats(eventId: string, params: URLSearchParams) {
  await getRecord('events', eventId);
  const db = await database(),
    current = today(),
    month = current.slice(0, 7) + '-01';
  const [summary] = await db
    .collection('attendance')
    .aggregate([
      { $match: { ...attendanceMatch(params), eventId: id(eventId) } },
      ...joins,
      { $match: joinedMatch(params) },
      {
        $group: {
          _id: null,
          ...paymentAccumulators,
          volunteers: { $addToSet: '$volunteerId' },
          totalDutyDays: { $sum: 1 },
          dates: { $addToSet: '$attendanceDate' },
          todayVolunteers: {
            $sum: { $cond: [{ $eq: ['$attendanceDate', current] }, 1, 0] },
          },
          monthDutyDays: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gte: ['$attendanceDate', month] },
                    { $lte: ['$attendanceDate', current] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ])
    .toArray();
  return {
    paidDutyDays: summary?.paidDutyDays || 0,
    unpaidDutyDays: summary?.unpaidDutyDays || 0,
    unclassifiedDutyDays: summary?.unclassifiedDutyDays || 0,
    uniqueVolunteers: summary?.volunteers.length || 0,
    totalDutyDays: summary?.totalDutyDays || 0,
    attendanceDates: summary?.dates.length || 0,
    todayVolunteers: summary?.todayVolunteers || 0,
    monthDutyDays: summary?.monthDutyDays || 0,
  };
}
export async function eventVolunteers(
  eventId: string,
  params: URLSearchParams,
) {
  await getRecord('events', eventId);
  return paginate(
    'attendance',
    [
      { $match: { ...attendanceMatch(params), eventId: id(eventId) } },
      {
        $group: {
          _id: '$volunteerId',
          ...paymentAccumulators,
          dutyDays: { $sum: 1 },
          firstDate: { $min: '$attendanceDate' },
          lastDate: { $max: '$attendanceDate' },
        },
      },
      {
        $lookup: {
          from: 'volunteers',
          localField: '_id',
          foreignField: '_id',
          as: 'volunteer',
        },
      },
      { $unwind: '$volunteer' },
      { $unset: 'volunteer._attendanceLock' },
      { $match: joinedMatch(params) },
      { $sort: { dutyDays: -1, 'volunteer.fullName': 1, _id: 1 } },
    ],
    params,
  );
}
export async function leaderboard(params: URLSearchParams) {
  return monthlyVolunteers(params);
}
export async function dashboard() {
  const db = await database(),
    current = today(),
    month = current.slice(0, 7) + '-01';
  const [
    registeredVolunteers,
    activeVolunteers,
    totalEvents,
    ongoingEvents,
    completedEvents,
    attendance,
    leaders,
    recent,
    eventSummary,
    daily,
  ] = await Promise.all([
    db.collection('volunteers').countDocuments(),
    db.collection('volunteers').countDocuments({ status: 'Active' }),
    db.collection('events').countDocuments(),
    db.collection('events').countDocuments({ status: 'Ongoing' }),
    db.collection('events').countDocuments({ status: 'Completed' }),
    db
      .collection('attendance')
      .aggregate([
        {
          $group: {
            _id: null,
            totalDutyDays: { $sum: 1 },
            todayVolunteers: {
              $sum: { $cond: [{ $eq: ['$attendanceDate', current] }, 1, 0] },
            },
            monthDutyDays: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $gte: ['$attendanceDate', month] },
                      { $lte: ['$attendanceDate', current] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ])
      .toArray(),
    leaderboard(new URLSearchParams('limit=5')),
    db
      .collection('attendance')
      .aggregate([
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: 10 },
        ...joins,
      ])
      .toArray(),
    db
      .collection('events')
      .aggregate([
        {
          $lookup: {
            from: 'attendance',
            localField: '_id',
            foreignField: 'eventId',
            pipeline: [
              {
                $group: {
                  _id: null,
                  people: { $addToSet: '$volunteerId' },
                  totalDutyDays: { $sum: 1 },
                  dates: { $addToSet: '$attendanceDate' },
                },
              },
            ],
            as: 'summary',
          },
        },
        {
          $project: {
            name: 1,
            status: 1,
            paymentType: 1,
            uniqueVolunteers: {
              $size: {
                $ifNull: [{ $arrayElemAt: ['$summary.people', 0] }, []],
              },
            },
            totalDutyDays: {
              $ifNull: [{ $arrayElemAt: ['$summary.totalDutyDays', 0] }, 0],
            },
            attendanceDates: {
              $size: { $ifNull: [{ $arrayElemAt: ['$summary.dates', 0] }, []] },
            },
          },
        },
        { $sort: { totalDutyDays: -1, name: 1 } },
        { $limit: 10 },
      ])
      .toArray(),
    db
      .collection('attendance')
      .aggregate([
        { $match: { attendanceDate: { $gte: month, $lte: current } } },
        { $group: { _id: '$attendanceDate', count: { $sum: 1 } } },
        { $sort: { _id: -1 } },
      ])
      .toArray(),
  ]);
  return {
    registeredVolunteers,
    activeVolunteers,
    totalEvents,
    ongoingEvents,
    completedEvents,
    totalDutyDays: attendance[0]?.totalDutyDays || 0,
    todayVolunteers: attendance[0]?.todayVolunteers || 0,
    monthDutyDays: attendance[0]?.monthDutyDays || 0,
    top: leaders.items,
    recent,
    events: eventSummary,
    daily,
  };
}

export async function volunteerMonths(volunteerId: string) {
  await getRecord('volunteers', volunteerId);
  return (await database())
    .collection('attendance')
    .aggregate([
      { $match: { volunteerId: id(volunteerId) } },
      {
        $group: {
          _id: { $substrBytes: ['$attendanceDate', 0, 7] },
          totalDutyDays: { $sum: 1 },
          events: { $addToSet: '$eventId' },
          ...paymentAccumulators,
        },
      },
      {
        $project: {
          totalDutyDays: 1,
          paidDutyDays: 1,
          unpaidDutyDays: 1,
          unclassifiedDutyDays: 1,
          totalDistinctEvents: { $size: '$events' },
        },
      },
      { $sort: { _id: -1 } },
    ])
    .toArray();
}

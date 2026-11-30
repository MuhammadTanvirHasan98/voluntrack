import 'server-only';
import type { Document } from 'mongodb';
import { database, id } from './database';
import {
  AppError,
  date,
  monthWindow,
  pagination,
  paymentType,
  today,
  text,
} from './domain';
import { searchFilter } from './records';

export function paymentMatch(value: string | null): Document {
  if (!value || value === 'all') return {};
  return {
    paymentType:
      value === 'unclassified'
        ? { $nin: ['paid', 'unpaid'] }
        : paymentType(value),
  };
}
export const paymentAccumulators = {
  paidDutyDays: { $sum: { $cond: [{ $eq: ['$paymentType', 'paid'] }, 1, 0] } },
  unpaidDutyDays: {
    $sum: { $cond: [{ $eq: ['$paymentType', 'unpaid'] }, 1, 0] },
  },
  unclassifiedDutyDays: {
    $sum: {
      $cond: [
        { $in: [{ $ifNull: ['$paymentType', null] }, ['paid', 'unpaid']] },
        0,
        1,
      ],
    },
  },
  paidEventIds: {
    $addToSet: { $cond: [{ $eq: ['$paymentType', 'paid'] }, '$eventId', null] },
  },
  unpaidEventIds: {
    $addToSet: {
      $cond: [{ $eq: ['$paymentType', 'unpaid'] }, '$eventId', null],
    },
  },
};
export const summaryPipeline: Document[] = [
  {
    $group: {
      _id: null,
      totalDutyDays: { $sum: 1 },
      eventIds: { $addToSet: '$eventId' },
      lastDutyDate: { $max: '$attendanceDate' },
      ...paymentAccumulators,
    },
  },
  {
    $project: {
      _id: 0,
      totalDutyDays: 1,
      paidDutyDays: 1,
      unpaidDutyDays: 1,
      unclassifiedDutyDays: 1,
      lastDutyDate: 1,
      totalDistinctEvents: { $size: '$eventIds' },
      totalDistinctPaidEvents: {
        $size: { $setDifference: ['$paidEventIds', [null]] },
      },
      totalDistinctUnpaidEvents: {
        $size: { $setDifference: ['$unpaidEventIds', [null]] },
      },
    },
  },
];
const metricNames = [
  'totalDutyDays',
  'paidDutyDays',
  'unpaidDutyDays',
  'unclassifiedDutyDays',
  'totalDistinctEvents',
  'totalDistinctPaidEvents',
  'totalDistinctUnpaidEvents',
];
export function monthlyVolunteerPipeline(
  month: string,
  filter: Document = {},
): Document[] {
  const { from, to } = monthWindow(month);
  return [
    {
      $lookup: {
        from: 'attendance',
        localField: '_id',
        foreignField: 'volunteerId',
        pipeline: [
          { $match: { attendanceDate: { $gte: from, $lte: to } } },
          {
            $facet: {
              overall: summaryPipeline,
              matching: [{ $match: filter }, ...summaryPipeline],
            },
          },
        ],
        as: '_monthly',
      },
    },
    { $set: { _monthly: { $arrayElemAt: ['$_monthly', 0] } } },
    {
      $set: {
        ...Object.fromEntries(
          metricNames.map((name) => [
            name,
            {
              $ifNull: [{ $arrayElemAt: [`$_monthly.matching.${name}`, 0] }, 0],
            },
          ]),
        ),
        overallMonthlyDutyDays: {
          $ifNull: [
            { $arrayElemAt: ['$_monthly.overall.totalDutyDays', 0] },
            0,
          ],
        },
        overallUnclassifiedDutyDays: {
          $ifNull: [
            { $arrayElemAt: ['$_monthly.overall.unclassifiedDutyDays', 0] },
            0,
          ],
        },
        lastDutyDate: {
          $ifNull: [
            { $arrayElemAt: ['$_monthly.matching.lastDutyDate', 0] },
            null,
          ],
        },
        volunteerId: '$_id',
      },
    },
    { $set: { distinctEvents: '$totalDistinctEvents' } },
    { $unset: ['_monthly', '_attendanceLock'] },
  ];
}
export const monthlySorts: Record<string, Document> = {
  totalDesc: {
    totalDutyDays: -1,
    totalDistinctEvents: 1,
    fullName: 1,
    volunteerId: 1,
  },
  totalAsc: {
    totalDutyDays: 1,
    totalDistinctEvents: 1,
    fullName: 1,
    volunteerId: 1,
  },
  paidDesc: {
    paidDutyDays: -1,
    totalDutyDays: -1,
    fullName: 1,
    volunteerId: 1,
  },
  paidAsc: { paidDutyDays: 1, unpaidDutyDays: -1, fullName: 1, volunteerId: 1 },
  unpaidDesc: {
    unpaidDutyDays: -1,
    totalDutyDays: -1,
    fullName: 1,
    volunteerId: 1,
  },
  unpaidAsc: {
    unpaidDutyDays: 1,
    totalDutyDays: -1,
    fullName: 1,
    volunteerId: 1,
  },
  eventsDesc: {
    totalDistinctEvents: -1,
    totalDutyDays: -1,
    fullName: 1,
    volunteerId: 1,
  },
  eventsAsc: {
    totalDistinctEvents: 1,
    totalDutyDays: -1,
    fullName: 1,
    volunteerId: 1,
  },
  paidPriority: {
    paidDutyDays: 1,
    unpaidDutyDays: -1,
    totalDutyDays: 1,
    fullName: 1,
    volunteerId: 1,
  },
};
export async function monthlyVolunteers(
  params: URLSearchParams,
  allocation = false,
) {
  const db = await database(),
    window = monthWindow(params.get('month') || today().slice(0, 7));
  const { page, limit, skip } = pagination(params);
  const root: Document = allocation ? { status: 'Active' } : {};
  if (params.get('unit'))
    root.unit = text(params.get('unit'), 'Unit', false, 100);
  const filter = allocation ? {} : paymentMatch(params.get('paymentType'));
  if (!allocation && params.get('eventId'))
    filter.eventId = id(params.get('eventId'));
  const order =
    params.get('sort') || (allocation ? 'paidPriority' : 'totalDesc');
  if (!monthlySorts[order] || (!allocation && order === 'paidPriority'))
    throw new AppError(400, 'Invalid sorting option.');
  const pipeline: Document[] = [
    { $match: root },
    ...monthlyVolunteerPipeline(window.month, filter),
    // Eligibility is enforced in MongoDB, before ranking and pagination.
    ...(!allocation
      ? [{ $match: { totalDutyDays: { $gt: 0 } } }]
      : params.get('zeroDuty') === 'true'
        ? [{ $match: { totalDutyDays: 0 } }]
        : []),
  ];
  if (!allocation)
    pipeline.push(
      // At most 31 attendance dates/events exist per volunteer in a month. This
      // scalar preserves (days DESC, events ASC) for MongoDB's one-key $rank.
      {
        $set: {
          _rankKey: {
            $subtract: [
              { $multiply: ['$totalDutyDays', 32] },
              '$totalDistinctEvents',
            ],
          },
        },
      },
      {
        $setWindowFields: {
          sortBy: { _rankKey: -1 },
          output: { rank: { $rank: {} } },
        },
      },
      { $unset: '_rankKey' },
    );
  pipeline.push(
    { $match: searchFilter(params.get('q'), ['fullName', 'misId']) },
    { $sort: monthlySorts[order] },
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: limit }],
        total: [{ $count: 'value' }],
      },
    },
  );
  const [result] = await db
    .collection('volunteers')
    .aggregate(pipeline)
    .toArray();
  return {
    items: result?.items || [],
    total: result?.total[0]?.value || 0,
    page,
    limit,
    month: window.month,
    units: (await db.collection('volunteers').distinct('unit'))
      .filter(Boolean)
      .sort(),
  };
}
export async function attendanceCandidates(params: URLSearchParams) {
  const day = date(params.get('attendanceDate'), 'Attendance date'),
    selectedEvent = params.get('eventId') ? id(params.get('eventId')) : null;
  const db = await database(),
    { page, limit, skip } = pagination(params);
  const root = {
    status: 'Active',
    ...searchFilter(params.get('q'), ['fullName', 'misId', 'contactNumber']),
  };
  const [items, total] = await Promise.all([
    db
      .collection('volunteers')
      .aggregate([
        { $match: root },
        { $sort: { fullName: 1, _id: 1 } },
        { $skip: skip },
        { $limit: limit },
        ...monthlyVolunteerPipeline(day.slice(0, 7)),
        {
          $lookup: {
            from: 'attendance',
            localField: '_id',
            foreignField: 'volunteerId',
            pipeline: [
              { $match: { attendanceDate: day } },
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
                  eventId: 1,
                  attendanceDate: 1,
                  eventName: { $arrayElemAt: ['$event.name', 0] },
                },
              },
            ],
            as: 'existingAttendance',
          },
        },
        {
          $lookup: {
            from: 'attendance',
            localField: '_id',
            foreignField: 'volunteerId',
            pipeline: [
              {
                $match: {
                  eventId: selectedEvent,
                  attendanceDate: {
                    $gte: day.slice(0, 7) + '-01',
                    $lte: monthWindow(day.slice(0, 7)).to,
                  },
                },
              },
              { $count: 'count' },
            ],
            as: '_eventDuty',
          },
        },
        {
          $set: {
            selectedEventDutyDays: {
              $ifNull: [{ $arrayElemAt: ['$_eventDuty.count', 0] }, 0],
            },
            alreadyAttended: { $gt: [{ $size: '$existingAttendance' }, 0] },
          },
        },
        { $unset: '_eventDuty' },
      ])
      .toArray(),
    db.collection('volunteers').countDocuments(root),
  ]);
  return { items, total, page, limit, month: day.slice(0, 7) };
}

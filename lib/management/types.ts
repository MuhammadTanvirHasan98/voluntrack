export interface Volunteer {
  _id: string;
  fullName: string;
  misId: string | null;
  contactNumber: string;
  bkashNumber: string;
  joiningDate: string | null;
  profileImage: string;
  unit: string;
  status: 'Active' | 'Inactive';
  createdAt: string;
  updatedAt: string;
}
export interface EventLocation {
  id: string;
  name: string;
  retiredOn?: string;
}
export interface EventLocationConfig {
  multipleLocations?: boolean;
  locations?: EventLocation[];
}
export interface VolunteerEvent extends EventLocationConfig {
  _id: string;
  name: string;
  description: string;
  location: string;
  startDate: string | null;
  endDate: string | null;
  paymentType?: 'paid' | 'unpaid' | null;
  status: 'Ongoing' | 'Completed' | 'Inactive';
  createdAt: string;
  updatedAt: string;
}
export interface AttendanceRecord {
  _id: string;
  volunteerId: string;
  eventId: string;
  attendanceDate: string;
  locationId?: string;
  locationName?: string;
  createdAt: string;
  updatedAt: string;
  paymentType?: 'paid' | 'unpaid' | null;
  paymentHistory?: {
    from: string | null;
    to: string;
    changedAt: string;
    note: string;
  }[];
  volunteer: Volunteer;
  event: VolunteerEvent;
}
export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  units?: string[];
  month?: string;
}
export interface DutyMetrics {
  totalDutyDays: number;
  paidDutyDays: number;
  unpaidDutyDays: number;
  unclassifiedDutyDays: number;
  totalDistinctEvents: number;
  totalDistinctPaidEvents: number;
  totalDistinctUnpaidEvents: number;
}
export interface RankedVolunteer extends Volunteer, DutyMetrics {
  distinctEvents: number;
  rank: number;
  overallMonthlyDutyDays: number;
  overallUnclassifiedDutyDays: number;
  lastDutyDate: string | null;
}
export interface AttendanceCandidate extends Volunteer, DutyMetrics {
  selectedEventDutyDays: number;
  alreadyAttended: boolean;
  existingAttendance: { eventName: string; attendanceDate: string }[];
}
export interface EventContribution {
  _id: string;
  event: VolunteerEvent;
  paidDutyDays: number;
  unpaidDutyDays: number;
  unclassifiedDutyDays: number;
  dutyDays: number;
  firstDate: string;
  lastDate: string;
}
export interface VolunteerStats {
  paidDutyDays: number;
  unpaidDutyDays: number;
  unclassifiedDutyDays: number;
  totalDistinctPaidEvents: number;
  totalDistinctUnpaidEvents: number;
  totalDutyDays: number;
  distinctEvents: number;
  monthDutyDays: number;
  weekDutyDays: number;
  lastDutyDate: string | null;
  events: EventContribution[];
}
export interface EventStats {
  paidDutyDays: number;
  unpaidDutyDays: number;
  unclassifiedDutyDays: number;
  uniqueVolunteers: number;
  totalDutyDays: number;
  attendanceDates: number;
  todayVolunteers: number;
  monthDutyDays: number;
}
export interface LocationAttendance {
  visible: boolean;
  total: number;
  groups: {
    locationId: string | null;
    name: string;
    retired: boolean;
    volunteers: {
      _id: string;
      fullName: string;
      misId?: string | null;
      locationName?: string;
      contactNumber?: string;
      bkashNumber?: string;
      locationDutyDays: number | null;
    }[];
  }[];
}
export interface Participant {
  paidDutyDays: number;
  unpaidDutyDays: number;
  unclassifiedDutyDays: number;
  _id: string;
  volunteer: Volunteer;
  dutyDays: number;
  firstDate: string;
  lastDate: string;
}
export interface DashboardData {
  registeredVolunteers: number;
  activeVolunteers: number;
  totalEvents: number;
  ongoingEvents: number;
  completedEvents: number;
  totalDutyDays: number;
  todayVolunteers: number;
  monthDutyDays: number;
  top: RankedVolunteer[];
  recent: AttendanceRecord[];
  events: (EventStats & {
    _id: string;
    name: string;
    status: string;
    paymentType?: 'paid' | 'unpaid' | null;
  })[];
  daily: { _id: string; count: number }[];
}

export interface MonthHistory {
  _id: string;
  totalDutyDays: number;
  paidDutyDays: number;
  unpaidDutyDays: number;
  unclassifiedDutyDays: number;
  totalDistinctEvents: number;
}

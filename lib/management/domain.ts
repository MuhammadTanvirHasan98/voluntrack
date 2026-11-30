export class AppError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.details = details;
  }
}
export function today(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
export function date(value: unknown, label = 'Date'): string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new AppError(400, `${label} must be a valid YYYY-MM-DD date.`);
  return value;
}
export function shiftDate(value: string, days: number) {
  const d = new Date(`${date(value)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function weekStart(value = today()) {
  const day = new Date(`${date(value)}T12:00:00Z`).getUTCDay();
  return shiftDate(value, -((day + 6) % 7));
}
export function text(
  value: unknown,
  label: string,
  required = false,
  max = 150,
): string {
  if (value === undefined || value === null) value = '';
  if (
    typeof value !== 'string' ||
    value.trim().length > max ||
    (required && !value.trim())
  )
    throw new AppError(
      400,
      `${label} ${required ? 'is required and ' : ''}must be text of at most ${max} characters.`,
    );
  return value.trim();
}
function optionalDate(value: unknown, label: string) {
  return value === '' || value == null ? null : date(value, label);
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new AppError(400, 'A JSON object is required.');
  return value as Record<string, unknown>;
}
export function volunteerInput(value: unknown) {
  const b = object(value);
  const misId =
    b.misPending === true
      ? null
      : text(b.misId, 'MIS ID', true, 60).toUpperCase();
  const contactNumber = text(b.contactNumber, 'Contact number', true, 30);
  const bkashNumber = text(b.bkashNumber, 'bKash number', false, 30);
  if (
    !/^\+?[0-9][0-9 ()-]{5,28}$/.test(contactNumber) ||
    (bkashNumber && !/^\+?[0-9][0-9 ()-]{5,28}$/.test(bkashNumber))
  )
    throw new AppError(400, 'Enter valid contact and bKash numbers as text.');
  const status = b.status ?? 'Active';
  if (status !== 'Active' && status !== 'Inactive')
    throw new AppError(400, 'Volunteer status must be Active or Inactive.');
  const joiningDate = optionalDate(b.joiningDate, 'Joining date');
  if (joiningDate && joiningDate > today())
    throw new AppError(400, 'Joining date cannot be in the future.');
  const profileImage = text(b.profileImage, 'Profile picture', false, 420000);
  if (profileImage) {
    const match =
      /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
        profileImage,
      );
    if (!match)
      throw new AppError(
        400,
        'Use a PNG, JPEG, or WebP profile picture under 300 KB.',
      );
    let raw: string;
    try {
      raw = atob(match[2]);
    } catch {
      throw new AppError(400, 'Invalid profile picture.');
    }
    if (
      raw.length > 300 * 1024 ||
      !(match[1] === 'png'
        ? raw.startsWith('\x89PNG\r\n\x1a\n')
        : match[1] === 'jpeg'
          ? raw.startsWith('\xff\xd8\xff')
          : raw.startsWith('RIFF') && raw.slice(8, 12) === 'WEBP')
    )
      throw new AppError(
        400,
        'Invalid profile picture or picture exceeds 300 KB.',
      );
  }
  return {
    fullName: text(b.fullName, 'Full name', true, 120),
    misId,
    contactNumber,
    bkashNumber,
    joiningDate,
    profileImage,
    unit: text(b.unit, 'Unit', false, 100),
    status,
  };
}
export function eventInput(value: unknown) {
  const b = object(value),
    startDate = optionalDate(b.startDate, 'Start date'),
    endDate = optionalDate(b.endDate, 'End date');
  if (startDate && endDate && startDate > endDate)
    throw new AppError(400, 'End date must be on or after start date.');
  const status = b.status ?? 'Ongoing';
  if (!['Ongoing', 'Completed', 'Inactive'].includes(String(status)))
    throw new AppError(
      400,
      'Event status must be Ongoing, Completed, or Inactive.',
    );
  return {
    paymentType: paymentType(b.paymentType),
    name: text(b.name, 'Event name', true, 160),
    description: text(b.description, 'Description', false, 3000),
    location: text(b.location, 'Location', false, 250),
    startDate,
    endDate,
    status: status as 'Ongoing' | 'Completed' | 'Inactive',
  };
}
export function attendanceDate(
  value: unknown,
  event: { startDate?: string | null; endDate?: string | null },
  current = today(),
) {
  const d = date(value, 'Attendance date');
  if (d > current) throw new AppError(400, 'Future attendance is not allowed.');
  if (event.startDate && d < event.startDate)
    throw new AppError(400, 'Attendance date is before the event start date.');
  if (event.endDate && d > event.endDate)
    throw new AppError(400, 'Attendance date is after the event end date.');
  return d;
}
export function dateRange(params: URLSearchParams, current = today()) {
  let from = params.get('from') || '',
    to = params.get('to') || '';
  const period = params.get('period') || 'all';
  if (period === 'month') {
    from = current.slice(0, 7) + '-01';
    to = current;
  } else if (period === 'week') {
    from = weekStart(current);
    to = current;
  } else if (period === 'specific') {
    const month = params.get('month') || current.slice(0, 7);
    from = date(`${month}-01`);
    const d = new Date(`${from}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1);
    d.setUTCDate(0);
    to = d.toISOString().slice(0, 10);
  } else if (period === 'year') {
    const year = params.get('year') || current.slice(0, 4);
    from = date(`${year}-01-01`);
    to = date(`${year}-12-31`);
  } else if (period === 'specificWeek') {
    from = weekStart(date(params.get('weekDate') || current));
    to = shiftDate(from, 6);
  } else if (!['all', 'custom'].includes(period))
    throw new AppError(400, 'Invalid reporting period.');
  if (params.get('date')) from = to = date(params.get('date'));
  if (from) date(from);
  if (to) date(to);
  if (from && to && from > to)
    throw new AppError(400, 'The date range is reversed.');
  return { from, to };
}
export function pagination(params: URLSearchParams) {
  const page = Number(params.get('page') || 1),
    limit = Number(params.get('limit') || 25);
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    page > 100000 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  )
    throw new AppError(
      400,
      'Use a valid page and a page size between 1 and 100.',
    );
  return { page, limit, skip: (page - 1) * limit };
}
export function localAccess(
  request: Request,
  environment = process.env.NODE_ENV,
) {
  const url = new URL(request.url);
  const local = (host: string) =>
    ['localhost', '127.0.0.1', '[::1]'].includes(host);
  if (environment !== 'development' || !local(url.hostname))
    throw new AppError(404, 'Not found.');
  const host = request.headers.get('host');
  if (host && host !== url.host)
    throw new AppError(403, 'Local development requests only.');
  if (request.headers.get('sec-fetch-site') === 'cross-site')
    throw new AppError(403, 'Cross-site requests are not allowed.');
  const forwarded = request.headers.get('x-forwarded-host');
  if (forwarded && forwarded !== url.host)
    throw new AppError(403, 'Forwarded requests are not allowed.');
  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
    request.headers.get('origin') !== url.origin
  )
    throw new AppError(403, 'A matching local Origin header is required.');
}

export function paymentType(value: unknown): 'paid' | 'unpaid' {
  if (value !== 'paid' && value !== 'unpaid')
    throw new AppError(400, 'Select Paid Event or Unpaid Event.');
  return value;
}
export function monthWindow(value = today().slice(0, 7)) {
  if (!/^\d{4}-\d{2}$/.test(value))
    throw new AppError(400, 'Select a valid month and year.');
  const from = date(`${value}-01`);
  const next = new Date(`${from}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  next.setUTCDate(0);
  return { month: value, from, to: next.toISOString().slice(0, 10) };
}

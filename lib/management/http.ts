import 'server-only';
import { AppError, localAccess } from './domain';
import { MongoConfigurationError } from '../mongodb';
export async function respond(
  request: Request,
  action: () => Promise<unknown>,
  status = 200,
) {
  const headers = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  try {
    // Replace this central boundary with verified admin authorization in phase 2.
    localAccess(request);
    return Response.json(await action(), { status, headers });
  } catch (error) {
    if (error instanceof AppError)
      return Response.json(
        { error: error.message, details: error.details },
        { status: error.status, headers },
      );
    if ((error as { code?: number }).code === 11000)
      return Response.json(
        {
          error:
            'This MIS ID or daily attendance record already exists. Refresh and try again.',
        },
        { status: 409, headers },
      );
    if (error instanceof MongoConfigurationError)
      return Response.json(
        { error: 'MongoDB server configuration is incomplete.' },
        { status: 503, headers },
      );
    return Response.json(
      {
        error:
          'The database operation could not be completed. Check the local server and Atlas connection, then retry.',
      },
      { status: 503, headers },
    );
  }
}
export async function body(request: Request) {
  if (!request.headers.get('content-type')?.includes('application/json'))
    throw new AppError(415, 'Send application/json.');
  const raw = await request.text();
  if (raw.length > 500000)
    throw new AppError(413, 'Request exceeds the 500 KB limit.');
  try {
    return JSON.parse(raw);
  } catch {
    throw new AppError(400, 'Invalid JSON.');
  }
}

import { connection } from 'next/server';
import { getMongoDb, MongoConfigurationError } from '@/lib/mongodb';

// cacheComponents uses Node.js and rejects explicit route runtime exports.

const headers = { 'Cache-Control': 'no-store' };

// Temporary diagnostic endpoint. Remove this file after verification.
export async function GET() {
  // Check before reading configuration or opening a database connection.
  if (process.env.NODE_ENV !== 'development') {
    return Response.json({ error: 'Not found.' }, { status: 404, headers });
  }

  // Compatible with this project's cacheComponents setting: ping per request.
  await connection();

  try {
    const db = await getMongoDb();
    await db.command({ ping: 1 }, { timeoutMS: 5_000 });
    return Response.json(
      { ok: true, message: 'MongoDB ping succeeded.' },
      { headers },
    );
  } catch (error) {
    if (error instanceof MongoConfigurationError) {
      return Response.json(
        {
          ok: false,
          code: 'MONGODB_NOT_CONFIGURED',
          error: 'Set MONGODB_URI and MONGODB_DB in the server environment.',
        },
        { status: 500, headers },
      );
    }

    // Never return or log raw driver errors, URIs, hostnames, or credentials.
    return Response.json(
      {
        ok: false,
        code: 'MONGODB_UNAVAILABLE',
        error:
          'MongoDB ping failed. Check your server configuration and Atlas connectivity.',
      },
      { status: 503, headers },
    );
  }
}

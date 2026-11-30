import 'server-only';

import { MongoClient, type Db } from 'mongodb';

export class MongoConfigurationError extends Error {
  constructor() {
    super('Set MONGODB_URI and MONGODB_DB in the server environment.');
    this.name = 'MongoConfigurationError';
  }
}

export class MongoConnectionError extends Error {
  constructor() {
    // Do not attach the driver's error/cause: it can contain connection details.
    super('Unable to connect to MongoDB.');
    this.name = 'MongoConnectionError';
  }
}

type MongoCache = { promise?: Promise<MongoClient> };
const mongoGlobal = globalThis as typeof globalThis & {
  __voluntrackMongo?: MongoCache;
};

// One pool per Node.js process, retained when Next.js reloads server modules.
// Different server instances still have their own pools.
const cache = (mongoGlobal.__voluntrackMongo ??= {});

function configuration() {
  const uri = process.env.MONGODB_URI?.trim();
  const database = process.env.MONGODB_DB?.trim();

  if (!uri || !database) throw new MongoConfigurationError();
  return { uri, database };
}

async function connect(uri: string): Promise<MongoClient> {
  let client: MongoClient | undefined;

  try {
    client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5_000,
      connectTimeoutMS: 5_000,
      waitQueueTimeoutMS: 5_000,
    });
    return await client.connect();
  } catch {
    // Dispose of partially initialized clients without leaking cleanup errors.
    await client?.close().catch(() => undefined);
    throw new MongoConnectionError();
  }
}

/** Server-only shared client. Do not close it after individual requests. */
export async function getMongoClient(): Promise<MongoClient> {
  // Validate lazily: importing this module must not connect during next build.
  const { uri } = configuration();

  if (!cache.promise) {
    cache.promise = connect(uri).catch(() => {
      // A rejected promise must not poison all subsequent requests.
      cache.promise = undefined;
      throw new MongoConnectionError();
    });
  }

  return cache.promise;
}

/** Database selected exclusively by the server's MONGODB_DB setting. */
export async function getMongoDb(): Promise<Db> {
  const { database } = configuration();
  const client = await getMongoClient();

  try {
    return client.db(database);
  } catch {
    throw new MongoConfigurationError();
  }
}

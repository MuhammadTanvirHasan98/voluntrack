import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise the actual modules with a fake driver. Never load .env.local or use
// Atlas credentials in unit tests; the development route is the live check.
function load(sourcePath, imports, context) {
  const source = readFileSync(new URL(sourcePath, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const exports = {};
  const require = (name) => {
    assert.ok(Object.hasOwn(imports, name), `Unexpected test import: ${name}`);
    return imports[name];
  };
  vm.runInContext(`(function(require, exports) { ${outputText}\n})`, context)(
    require,
    exports,
  );
  return exports;
}

function setup(environment = {}) {
  const env = {
    NODE_ENV: 'development',
    MONGODB_URI: 'mongodb://unit-test.invalid',
    MONGODB_DB: 'test-db',
    ...environment,
  };
  const state = {
    created: 0,
    connected: 0,
    closed: 0,
    fail: false,
    malformed: false,
    options: undefined,
  };
  class FakeClient {
    constructor(_uri, options) {
      state.created++;
      if (state.malformed) throw new Error('sensitive-driver-error');
      state.options = options;
    }
    async connect() {
      state.connected++;
      if (state.fail) throw new Error('sensitive-driver-error');
      return this;
    }
    async close() {
      state.closed++;
    }
    db(name) {
      return { databaseName: name };
    }
  }
  const context = vm.createContext({ process: { env } });
  const reload = () =>
    load(
      '../lib/mongodb.ts',
      { 'server-only': {}, mongodb: { MongoClient: FakeClient } },
      context,
    );
  return { env, state, reload, utility: reload() };
}

test('imports are lazy and missing settings fail without constructing a client', async () => {
  for (const missing of ['MONGODB_URI', 'MONGODB_DB']) {
    const { utility, state } = setup({ [missing]: ' ' });
    assert.equal(state.created, 0);
    await assert.rejects(utility.getMongoDb(), utility.MongoConfigurationError);
    assert.equal(state.created, 0);
  }
});

test('concurrent calls and development reloads reuse one connected client', async () => {
  const { utility, reload, state } = setup();
  const [a, b] = await Promise.all([
    utility.getMongoClient(),
    utility.getMongoClient(),
  ]);
  assert.equal(a, b);
  assert.equal(await reload().getMongoClient(), a);
  assert.equal((await utility.getMongoDb()).databaseName, 'test-db');
  assert.equal(state.created, 1);
  assert.equal(state.connected, 1);
  assert.equal(state.closed, 0);
  assert.equal(state.options.maxPoolSize, 10);
  assert.equal(state.options.serverSelectionTimeoutMS, 5000);
});

test('production requests also reuse the process connection pool', async () => {
  const { utility, state } = setup({ NODE_ENV: 'production' });
  assert.equal(await utility.getMongoClient(), await utility.getMongoClient());
  assert.equal(state.created, 1);
});

test('failed connections close the client, redact driver details, and allow retry', async () => {
  const { utility, state } = setup();
  state.fail = true;
  const failures = await Promise.allSettled([
    utility.getMongoClient(),
    utility.getMongoClient(),
  ]);
  for (const result of failures) {
    assert.equal(result.status, 'rejected');
    assert.equal(result.reason.message, 'Unable to connect to MongoDB.');
    assert.equal(result.reason.cause, undefined);
  }
  assert.equal(state.closed, 1);
  state.fail = false;
  await utility.getMongoClient();
  assert.equal(state.created, 2);
  assert.equal(state.connected, 2);
});

test('constructor failures are sanitized and do not poison the cache', async () => {
  const { utility, state } = setup();
  state.malformed = true;
  await assert.rejects(utility.getMongoClient(), {
    message: 'Unable to connect to MongoDB.',
  });
  state.malformed = false;
  await utility.getMongoClient();
  assert.equal(state.created, 2);
});

function route(environment, getMongoDb) {
  class MongoConfigurationError extends Error {}
  const context = vm.createContext({
    process: { env: { NODE_ENV: environment } },
    Response,
  });
  let connections = 0;
  const exports = load(
    '../app/api/dev/mongodb/route.ts',
    {
      'next/server': {
        connection: async () => {
          connections++;
        },
      },
      '@/lib/mongodb': {
        getMongoDb: () => getMongoDb(MongoConfigurationError),
        MongoConfigurationError,
      },
    },
    context,
  );
  return { ...exports, connections: () => connections };
}

test('diagnostic route returns 404 outside development without touching MongoDB', async () => {
  for (const environment of ['production', 'test', undefined]) {
    const handler = route(environment, () => {
      assert.fail('Must not touch MongoDB');
    });
    const response = await handler.GET();
    assert.equal(response.status, 404);
    assert.equal(handler.connections(), 0);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
});

test('development route sends a bounded ping and returns only a safe success result', async () => {
  let commands = 0;
  const handler = route('development', async () => ({
    command: async (command, options) => {
      assert.equal(command.ping, 1);
      assert.equal(options.timeoutMS, 5000);
      commands++;
      return { ok: 1, sensitiveServerMetadata: 'must-not-return' };
    },
  }));
  const response = await handler.GET();
  assert.equal(response.status, 200);
  assert.equal(handler.connections(), 1);
  assert.equal(commands, 1);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), {
    ok: true,
    message: 'MongoDB ping succeeded.',
  });
});

test('diagnostic route redacts configuration and connection errors', async () => {
  for (const configurationError of [true, false]) {
    const handler = route('development', async (ConfigurationError) => {
      if (configurationError) throw new ConfigurationError('sensitive-details');
      throw new Error('sensitive-details');
    });
    const response = await handler.GET();
    assert.equal(response.status, configurationError ? 500 : 503);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.ok(!(await response.text()).includes('sensitive-details'));
  }
});

test('ping failures are sanitized even after the connection succeeds', async () => {
  const handler = route('development', async () => ({
    command: async () => {
      throw new Error('sensitive-details');
    },
  }));
  const response = await handler.GET();
  assert.equal(response.status, 503);
  assert.ok(!(await response.text()).includes('sensitive-details'));
});

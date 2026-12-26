// Run before pulling or migrating. Only environment file paths are read.
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import assert from 'node:assert/strict';

function requireCheck(value, message) {
  assert(Boolean(value), message);
}
const runtime = parseEnv(readFileSync('runtime.env', 'utf8'));
const migration = parseEnv(readFileSync('migration.env', 'utf8'));
const {
  STAGING_PROJECT_REF: ref,
  PUBLIC_ORIGIN: origin,
  PRODUCTION_PROJECT_REF: production,
} = process.env;
requireCheck(
  /^[a-z0-9]{20}$/.test(ref ?? '') &&
    /^[a-z0-9]{20}$/.test(production ?? '') &&
    ref !== production,
  'Use separate staging and production project references',
);
requireCheck(
  origin &&
    URL.canParse(origin) &&
    new URL(origin).origin === origin &&
    origin.startsWith('https://') &&
    runtime.CLERK_AUTHORIZED_PARTIES === origin,
  'Pin one HTTPS staging origin',
);
requireCheck(
  runtime.CLERK_SECRET_KEY?.startsWith('sk_test_') &&
    !runtime.DIRECT_URL &&
    !migration.CLERK_SECRET_KEY,
  'Separate test sign-in and migration credentials',
);
function validate(raw) {
  requireCheck(URL.canParse(raw), 'Invalid database connection');
  const url = new URL(raw);
  requireCheck(
    ['postgresql:', 'postgres:'].includes(url.protocol) &&
      (url.hostname === 'db.' + ref + '.supabase.co' ||
        (url.hostname.endsWith('.pooler.supabase.com') &&
          url.username.endsWith('.' + ref))) &&
      ['require', 'verify-ca', 'verify-full'].includes(
        url.searchParams.get('sslmode'),
      ),
    'Expected staging Supabase connection with TLS',
  );
  return url.username.split('.')[0];
}
requireCheck(
  validate(runtime.DATABASE_URL) !== validate(migration.DIRECT_URL),
  'Use distinct runtime and migration roles',
);

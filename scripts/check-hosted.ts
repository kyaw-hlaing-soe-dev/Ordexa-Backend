import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { clerk } from '../src/modules/auth/clerk-identity.js';
import { validateRuntime } from '../src/config/env.validation.js';

async function check(label: string, run: () => Promise<void>) {
  try {
    await run();
    console.log('PASS', label);
  } catch {
    console.error('BLOCKED', label);
    process.exitCode = 1;
  }
}
function database(variable: 'DATABASE_URL' | 'DIRECT_URL') {
  const project = new URL(process.env.SUPABASE_URL ?? '');
  const ref = project.hostname.split('.')[0];
  const url = new URL(process.env[variable] ?? '');
  const direct = url.hostname === 'db.' + ref + '.supabase.co';
  const pool =
    url.hostname.endsWith('.pooler.supabase.com') &&
    decodeURIComponent(url.username).endsWith('.' + ref);
  if (
    !ref ||
    project.hostname !== ref + '.supabase.co' ||
    (!direct && !pool) ||
    url.searchParams.get('sslmode') !== 'verify-full' ||
    !['postgresql:', 'postgres:'].includes(url.protocol)
  )
    throw Error();
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: url.href,
      connectionTimeoutMillis: 8000,
    }),
  });
}
async function inspect(
  variable: 'DATABASE_URL' | 'DIRECT_URL',
  read: (db: PrismaClient) => Promise<void>,
) {
  const db = database(variable);
  try {
    await read(db);
  } finally {
    await db.$disconnect();
  }
}
if (process.env.APP_ENV !== 'development')
  throw Error('Hosted checks require APP_ENV=development');
await check(
  'Clerk development session configuration and database URL',
  async () => validateRuntime(),
);
await check('Clerk development API access', async () => {
  if (!process.env.CLERK_SECRET_KEY?.startsWith('sk_test_')) throw Error();
  await clerk().users.getCount();
});
await check('Supabase development migration history and checksums', () =>
  inspect('DIRECT_URL', async (db) => {
    const migrations = new URL('../prisma/migrations/', import.meta.url);
    const expected = readdirSync(migrations, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
    const rows = await db.$queryRaw<
      { migration_name: string; checksum: string; done: boolean }[]
    >`SELECT migration_name,checksum,finished_at IS NOT NULL AS done FROM public._prisma_migrations WHERE rolled_back_at IS NULL`;
    if (rows.length !== expected.length) throw Error();
    for (const name of expected) {
      const checksum = createHash('sha256')
        .update(readFileSync(new URL(name + '/migration.sql', migrations)))
        .digest('hex');
      if (
        !rows.some(
          (r) => r.done && r.migration_name === name && r.checksum === checksum,
        )
      )
        throw Error();
    }
  }),
);
await check('Supabase runtime access and protected tables', () =>
  inspect('DATABASE_URL', async (db) => {
    const [result] = await db.$queryRaw<{ safe: boolean }[]>`
 SELECT NOT has_schema_privilege('public','CREATE')
 AND NOT has_database_privilege(current_database(),'CREATE')
 AND NOT has_table_privilege('public._prisma_migrations','SELECT,INSERT,UPDATE,DELETE')
 AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb))
 AND bool_and(c.relrowsecurity AND NOT row_security_active(c.oid)
 AND NOT has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 AND NOT has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 AND has_table_privilege(c.oid,'SELECT') AND NOT has_table_privilege(c.oid,'TRUNCATE')
 AND NOT has_table_privilege(c.oid,'TRIGGER') AND c.relowner<>(SELECT oid FROM pg_roles WHERE rolname=current_user)) AS safe
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind='r' AND c.relname<>'_prisma_migrations'`;
    if (!result?.safe) throw Error();
    await db.business.findFirst({ select: { id: true } });
  }),
);

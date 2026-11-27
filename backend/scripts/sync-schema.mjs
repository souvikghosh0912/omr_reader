#!/usr/bin/env node
/**
 * Generates `prisma/schema.dev.prisma` (SQLite) from the canonical
 * `prisma/schema.prisma` (PostgreSQL) so the two never drift.
 *
 * The canonical schema is written in a provider-portable subset (no native
 * enums, no Json columns) precisely so this rewrite is a pure datasource
 * substitution.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const canonicalPath = resolve(here, '../prisma/schema.prisma');
const devPath = resolve(here, '../prisma/schema.dev.prisma');

const canonical = readFileSync(canonicalPath, 'utf8');

const dev = canonical.replace(
  /datasource db \{\s*provider = "postgresql"\s*url\s*=\s*env\("DATABASE_URL"\)\s*\}/,
  [
    'datasource db {',
    '  // GENERATED FILE - do not edit.',
    '  // Produced by scripts/sync-schema.mjs from schema.prisma.',
    '  provider = "sqlite"',
    '  url      = env("DATABASE_URL")',
    '}',
  ].join('\n'),
);

if (dev === canonical) {
  console.error(
    'ERROR: could not locate the PostgreSQL datasource block in schema.prisma.\n' +
      'The datasource block must match the expected shape for this script to work.',
  );
  process.exit(1);
}

writeFileSync(devPath, dev, 'utf8');
console.log(`Wrote ${devPath}`);

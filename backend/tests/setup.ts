import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The test environment.
 *
 * Each test run gets its own SQLite database so that the suite never
 * touches the development data.
 */
const directory = mkdtempSync(join(tmpdir(), 'omr-test-'));
const databasePath = join(directory, 'test.db');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = `file:${databasePath}`;
process.env.JWT_SECRET = 'test-secret-value-that-is-long-enough-to-pass-validation';
process.env.SECRET_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.STORAGE_DRIVER = 'local';
process.env.STORAGE_PATH = join(directory, 'storage');
process.env.CORS_ORIGINS = '*';
process.env.RATE_LIMIT_PER_MINUTE = '100000';
process.env.LOG_LEVEL = 'silent';

try {
  execSync('npx prisma db push --schema prisma/schema.dev.prisma --skip-generate', {
    env: { ...process.env },
    stdio: 'ignore',
  });
} catch (error) {
  // The schema may already be in place; a failure here is not fatal.
  console.warn('Could not prepare the test database:', (error as Error).message);
}

process.on('exit', () => {
  try {
    rmSync(directory, { recursive: true, force: true });
  } catch {
    // Nothing to clean up.
  }
});

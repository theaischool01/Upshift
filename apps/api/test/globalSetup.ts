import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Runs once before all tests: make sure the test database has the current schema.
export default function setup() {
  const db = process.env.DB_NAME ?? '';
  if (!db.endsWith('_test')) {
    throw new Error(`Refusing to run tests: DB_NAME is "${db}". The test database name must end with "_test".`);
  }
  execFileSync(process.execPath, ['--import', 'tsx', 'src/migrate.ts'], { cwd: apiDir, env: process.env, stdio: 'pipe' });
}

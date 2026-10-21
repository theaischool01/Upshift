import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../.env') });

// Tests NEVER use the development database. They use <something>_test, which must already exist
// and be reachable with the same DB user (see README "Running the tests").
process.env.DB_NAME = process.env.TEST_DB_NAME ?? 'upshift_gigs_test';
process.env.NODE_ENV = 'test';
process.env.HTTP_TIMEOUT_MS = '5000';
process.env.LLM_API_KEY = ''; // tests are deterministic: rules only, no AI calls
process.env.WEBSITE_REVALIDATE_URL = '';
process.env.NOTIFY_LEARNER_WEBHOOK_URL = '';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-0123456789';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['./test/globalSetup.ts'],
    fileParallelism: false, // every file shares one test database
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});

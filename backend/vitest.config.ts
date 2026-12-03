import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { defineConfig } from 'vitest/config'

// TEST_DATABASE_URL (shell or backend/.env) enables tests/sessions.integration.test.ts.
// It must point at a throwaway database whose name ends in "_test": the test rebuilds its schema.
const fileEnv = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {}
const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? fileEnv.TEST_DATABASE_URL

export default defineConfig({
  test: {
    env: {
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      JWT_SECRET: 'test-secret-test-secret-test-secret-123',
      CORS_ORIGIN: 'http://localhost:3000',
      ...(testDatabaseUrl ? { TEST_DATABASE_URL: testDatabaseUrl } : {}),
    },
  },
})

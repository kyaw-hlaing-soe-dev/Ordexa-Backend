import { afterEach, expect, it, vi } from 'vitest';
import { authorizedParties, validateRuntime } from './env.validation.js';
afterEach(() => vi.unstubAllEnvs());
it.each([
  '',
  'https://*.example.org',
  'https://shop.example.org/path',
  'http://shop.example.org',
  'null',
])('rejects unsafe origins %s', (input) => {
  expect(() => authorizedParties(input)).toThrow('CLERK_AUTHORIZED_PARTIES');
});
it('supports both local frontend hosts', () => {
  expect(
    authorizedParties('http://localhost:5173, http://127.0.0.1:5173'),
  ).toEqual(['http://localhost:5173', 'http://127.0.0.1:5173']);
});
it('separates development and production credentials', () => {
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
  vi.stubEnv('APP_ENV', 'development');
  vi.stubEnv('CLERK_AUTHORIZED_PARTIES', 'https://shop.example.org');
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_fixture');
  expect(validateRuntime).not.toThrow();
  vi.stubEnv('APP_ENV', 'production');
  expect(validateRuntime).toThrow('environment');
});

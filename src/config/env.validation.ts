import { runtimeUrl } from './database.config.js';

export function authorizedParties(raw = process.env.CLERK_AUTHORIZED_PARTIES) {
  const origins =
    raw
      ?.split(',')
      .map((value) => value.trim())
      .filter(Boolean) ?? [];
  if (!origins.length)
    throw Error('Set CLERK_AUTHORIZED_PARTIES to the frontend origin');
  for (const origin of origins) {
    const url = URL.parse(origin);
    if (
      !url ||
      url.origin !== origin ||
      url.hostname.includes('*') ||
      !(
        url.protocol === 'https:' ||
        (url.protocol === 'http:' &&
          ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
      )
    ) {
      throw Error(
        'CLERK_AUTHORIZED_PARTIES requires exact HTTPS or loopback origins without paths',
      );
    }
  }
  return origins;
}

export function validateRuntime() {
  runtimeUrl();
  const key = process.env.CLERK_SECRET_KEY?.trim();
  if (!key) throw Error('Set CLERK_SECRET_KEY on the API server');
  const production =
    (process.env.APP_ENV ?? process.env.NODE_ENV) === 'production';
  if (!key.startsWith(production ? 'sk_live_' : 'sk_test_'))
    throw Error('CLERK_SECRET_KEY does not match the deployment environment');
  authorizedParties();
}

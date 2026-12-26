import { z } from 'zod';

// Restrict the pilot to a pre-provisioned shop. Session and membership guards
// still authorize every request within this surface.
export function pilotPolicy(raw?: string, orders = false) {
  if (raw === undefined) return () => true;
  const shop = z.uuid().parse(raw);
  const prefix = '/api/v1/businesses/' + shop + '/';
  return (method: string, path: string) => {
    if (method === 'OPTIONS') return true;
    if (
      method === 'GET' &&
      [
        '/health/live',
        '/health/ready',
        '/api/v1/auth/me',
        '/api/v1/businesses',
      ].includes(path)
    )
      return true;
    if (method === 'POST' && path === '/api/v1/auth/sync') return true;
    return (
      path.startsWith(prefix) &&
      ((orders &&
        method === 'GET' &&
        /^sales-overview(\/export)?$/.test(path.slice(prefix.length))) ||
        (orders &&
          /^(orders|customers)(\/|$)/.test(path.slice(prefix.length))) ||
        /^(products|inventory|warehouses|dashboard)(\/|$)/.test(
          path.slice(prefix.length),
        ))
    );
  };
}

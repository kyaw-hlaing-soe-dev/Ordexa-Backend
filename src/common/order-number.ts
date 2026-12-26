import { randomUUID } from 'node:crypto';

export function orderNumber(prefix: unknown = 'ORD') {
  const normalized =
    typeof prefix === 'string' && /^[A-Z0-9]{1,8}$/.test(prefix)
      ? prefix
      : 'ORD';
  return `${normalized}-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
}

export function configuredOrderPrefix(details: unknown) {
  if (!details || typeof details !== 'object' || Array.isArray(details))
    return 'ORD';
  const settings = (details as Record<string, unknown>).settings;
  if (!settings || typeof settings !== 'object' || Array.isArray(settings))
    return 'ORD';
  const prefix = (settings as Record<string, unknown>).orderPrefix;
  return typeof prefix === 'string' && /^[A-Z0-9]{1,8}$/.test(prefix)
    ? prefix
    : 'ORD';
}

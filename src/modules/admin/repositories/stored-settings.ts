import {
  defaultPlatformSettings as defaultSettings,
  platformSettingsSchema,
} from '../dto/admin.dto.js';
export function details(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

// Retired fields can still occur in versioned settings and historical audits.
export function storedSettings(raw: unknown) {
  const value = { ...details(raw) };
  const defaults = { ...details(value.defaults) };
  for (const key of ['analyst', 'planner']) {
    delete value[key];
    delete defaults[key];
  }
  return platformSettingsSchema.parse({
    ...defaultSettings,
    ...value,
    defaults: { ...defaultSettings.defaults, ...defaults },
  });
}

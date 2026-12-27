import { expect, it } from 'vitest';
import { telegramWebhookSecretMatches } from '../telegram-config.service.js';

it('compares webhook secrets without accepting missing or differently sized values', () => {
  expect(telegramWebhookSecretMatches(undefined, 'secret')).toBe(false);
  expect(telegramWebhookSecretMatches('secret', undefined)).toBe(false);
  expect(telegramWebhookSecretMatches('secret', 'short')).toBe(false);
  expect(telegramWebhookSecretMatches('secret', 'secret')).toBe(true);
});

import { expect, it } from 'vitest';
import { phoneKey } from './checkout.js';
it('recognizes formatted local, international and Myanmar digits', () => {
  for (const number of ['09 123-456-789', '+95 9 123 456 789', '၀၉၁၂၃၄၅၆၇၈၉'])
    expect(phoneKey(number)).toBe('09123456789');
});
it('keeps uncertain numbers distinct', () => {
  for (const number of [
    '9591234567',
    '+95 1 123456',
    '09-12',
    '09 12345 ext 77',
  ])
    expect(phoneKey(number)).toBe(number);
});

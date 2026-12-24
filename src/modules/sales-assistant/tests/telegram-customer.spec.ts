import { describe, expect, it } from 'vitest';
import {
  parsePastedCustomer,
  telegramPasteKey,
} from '../services/telegram-customer.service.js';

const paste = 'Name: Test Customer\nPhone: 09123456789\nAddress: Yangon';

describe('seller customer paste', () => {
  it('parses English labels and multiline addresses', () => {
    expect(parsePastedCustomer(`${paste}\nBuilding 2`)).toEqual({
      customerName: 'Test Customer',
      phone: '09123456789',
      deliveryAddress: 'Yangon\nBuilding 2',
    });
  });
  it('parses Burmese labels, digits and international phone prefixes', () => {
    expect(
      parsePastedCustomer('အမည်: မောင်မောင်\nဖုန်းနံပါတ်: +၉၅၉၁၂၃၄၅၆၇၈၉\nလိပ်စာ: ရန်ကုန်'),
    ).toEqual({
      customerName: 'မောင်မောင်',
      phone: '09123456789',
      deliveryAddress: 'ရန်ကုန်',
    });
  });
  it('uses an unlabelled Myanmar phone without guessing missing names or addresses', () => {
    expect(
      parsePastedCustomer('Name: Test\n09 123 456 789\nAddress: Yangon')?.phone,
    ).toBe('09123456789');
    expect(parsePastedCustomer('Test\n09123456789\nYangon')).toBeNull();
  });
  it('rejects ambiguous, invalid and oversized input', () => {
    expect(parsePastedCustomer(`${paste}\nPhone: 09987654321`)).toBeNull();
    expect(parsePastedCustomer(paste.replace('09123456789', '123'))).toBeNull();
    expect(
      parsePastedCustomer(
        'Name: Test\n09123456789\n09987654321\nAddress: Yangon',
      ),
    ).toBeNull();
    expect(parsePastedCustomer('x'.repeat(4097))).toBeNull();
  });
});

describe('paste idempotency identity', () => {
  it('reuses the same key for double-pastes and whitespace differences', () => {
    expect(telegramPasteKey('shop-a', '123', paste)).toBe(
      telegramPasteKey(
        'shop-a',
        '123',
        `  ${paste.replaceAll('\n', '\r\n')}\n`,
      ),
    );
    expect(telegramPasteKey('shop-a', '123', paste)).toMatch(/^[a-f0-9]{64}$/);
  });
  it('separates shops, senders and changed order messages', () => {
    const key = telegramPasteKey('shop-a', '123', paste);
    expect(telegramPasteKey('shop-b', '123', paste)).not.toBe(key);
    expect(telegramPasteKey('shop-a', '456', paste)).not.toBe(key);
    expect(
      telegramPasteKey('shop-a', '123', `${paste}\nItems: shirt`),
    ).not.toBe(key);
  });
  it('rejects absent scope and empty messages', () => {
    expect(() => telegramPasteKey('', '123', paste)).toThrow();
    expect(() => telegramPasteKey('shop-a', 'sender', paste)).toThrow();
    expect(() => telegramPasteKey('shop-a', '123', ' ')).toThrow();
  });
});

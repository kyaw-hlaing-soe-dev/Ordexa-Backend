import { createHash } from 'node:crypto';

export interface PastedCustomer {
  customerName: string;
  phone: string;
  deliveryAddress: string;
}

const labels =
  /^(customer\s*name|name|အမည်|နာမည်|အမည်အပြည့်အစုံ|phone(?:\s*(?:number|no\.?))?|ဖုန်း(?:နံပါတ်)?|delivery\s*address|address|လိပ်စာ|ပို့ဆောင်ရန်လိပ်စာ)\s*[:：-]\s*(.*)$/iu;
const orderLine =
  /(?:^|\s)(?:variantId|sku|qty)\s*[:=]|^(?:\/confirm|confirm(?:ed)?|ยืนยัน(?:ออเดอร์)?)$/iu;

function normalize(text: string) {
  return text
    .normalize('NFC')
    .replace(/[၀-၉]/gu, (digit) => String(digit.charCodeAt(0) - 0x1040))
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim().replace(/[\t ]+/g, ' '))
    .filter(Boolean)
    .join('\n');
}

function phoneNumber(value: string): string | null {
  const compact = value.replace(/[\s()-]/g, '');
  const local = compact.replace(/^(?:\+95|0095|95)9/, '09');
  return /^09\d{7,9}$/.test(local) ? local : null;
}

/** Deterministic parsing only. Incomplete or ambiguous input needs owner correction. */
export function parsePastedCustomer(text: string): PastedCustomer | null {
  if (!text || text.length > 4096) return null;
  const fields: Partial<PastedCustomer> = {};
  let addressContinuation = false;
  const source = normalize(text);
  for (const line of source.split('\n')) {
    const match = labels.exec(line);
    if (!match) {
      if (addressContinuation && !orderLine.test(line))
        fields.deliveryAddress += `\n${line}`;
      continue;
    }
    const label = match[1].toLowerCase();
    const field = /phone|ဖုန်း/u.test(label)
      ? 'phone'
      : /address|လိပ်စာ/u.test(label)
        ? 'deliveryAddress'
        : 'customerName';
    const value = field === 'phone' ? phoneNumber(match[2]) : match[2];
    if (!value || (fields[field] && fields[field] !== value)) return null;
    fields[field] = value;
    addressContinuation = field === 'deliveryAddress';
  }
  if (!fields.phone) {
    const candidates =
      source.match(/(?<![\d+])(?:09|\+959|00959|959)[\d ()-]{7,18}(?!\d)/g) ??
      [];
    const phones = [...new Set(candidates.map(phoneNumber).filter(Boolean))];
    if (phones.length === 1) fields.phone = phones[0]!;
  }
  if (!fields.customerName || !fields.phone || !fields.deliveryAddress)
    return null;
  return fields as PastedCustomer;
}

/** Bind the entire paste to the authorized shop and sender, never to update_id.
 * Persist this key with the eventual Orders command; hashing alone is not deduplication.
 * An intentional identical repeat order will need an explicit new-order action.
 */
export function telegramPasteKey(
  businessId: string,
  senderId: string,
  text: string,
) {
  if (
    !businessId ||
    !/^\d+$/.test(senderId) ||
    !text.trim() ||
    text.length > 4096
  ) {
    throw new Error('Invalid Telegram intake identity or text');
  }
  return createHash('sha256')
    .update(
      JSON.stringify([
        'telegram-intake-v1',
        businessId,
        senderId,
        normalize(text),
      ]),
    )
    .digest('hex');
}

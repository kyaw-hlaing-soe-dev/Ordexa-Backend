import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
import { mainMenu, type SessionReply } from './telegram-session.js';

const schema = z.object({
  kind: z.literal('forward'),
  id: z.uuid(),
  expires: z.number(),
  messages: z.array(z.string()),
  files: z.array(z.string()),
});
type Group = z.infer<typeof schema>;
function prompt(
  group: Group,
  notice = 'Forward messages for one order. ပြီးလျှင် Done နှိပ်ပါ။',
): SessionReply {
  return {
    text:
      notice +
      '\n' +
      group.messages.length +
      ' texts · ' +
      group.files.length +
      ' photos',
    markup: {
      inline_keyboard: [
        [
          { text: 'Done', callback_data: 'done:' + group.id },
          { text: 'Cancel', callback_data: 'cancel:' + group.id },
        ],
      ],
    },
  };
}
export async function forwardedOrder(
  tx: Prisma.TransactionClient,
  scope: { businessId: string; memberId: string },
  stored: string[],
  text: string,
  forwarded: boolean,
  callback?: string,
  photo?: string,
): Promise<SessionReply | undefined> {
  const save = async (group?: Group) =>
    tx.telegramSeller.update({
      where: { businessId_memberId: scope },
      data: { messages: group ? [JSON.stringify(group)] : [] },
    });
  let group: Group | undefined;
  try {
    group = schema.safeParse(JSON.parse(stored[0] ?? 'null')).data;
  } catch {
    /* old text draft */
  }
  const guided = stored.length && !group;
  if (group && group.expires <= Date.now()) {
    await save();
    group = undefined;
  }
  if (callback === 'menu:forward:' + scope.businessId) {
    if (group) return prompt(group);
    if (guided)
      return { text: 'Finish the current action or send /cancel first.' };
    group = {
      kind: 'forward',
      id: randomUUID(),
      expires: Date.now() + 86400000,
      messages: [],
      files: [],
    };
    await save(group);
    return prompt(group);
  }
  if (!group) {
    if (
      callback?.startsWith('done:') ||
      callback?.startsWith('cancel:') ||
      forwarded
    )
      return {
        ...mainMenu,
        text: 'Select Start order before forwarding messages.',
      };
    return undefined;
  }
  if (callback === 'cancel:' + group.id || (!forwarded && text === '/cancel')) {
    await save();
    return { ...mainMenu, text: 'Order cancelled.' };
  }
  if (callback === 'done:' + group.id) {
    if (!group.messages.length && !group.files.length)
      return prompt(group, 'Forward a message or photo first.');
    await tx.telegramDraft.create({
      data: {
        ...scope,
        messages: group.messages,
        images: { create: group.files.map((fileId) => ({ fileId })) },
      },
    });
    await save();
    return {
      ...mainMenu,
      processed: true,
      text: 'Draft saved. Review in Orders → Telegram. အော်ဒါမူကြမ်းကို စစ်ဆေးပါ။',
    };
  }
  if (callback || !forwarded) return prompt(group);
  if (
    group.messages.length >= 30 ||
    group.messages.join('').length + text.length > 16000 ||
    (photo && group.files.length >= 6)
  )
    return prompt(
      group,
      'Message not added. Limit: 30 texts, 16,000 characters and 6 photos.',
    );
  if (!text && !photo)
    return prompt(group, 'Please forward text or a Telegram photo.');
  if (text) group.messages.push(text);
  if (photo) group.files.push(photo);
  await save(group);
  return prompt(group);
}

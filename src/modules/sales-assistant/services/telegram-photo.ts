import { ServiceUnavailableException } from '@nestjs/common';
import jpeg from 'jpeg-js';
import { z } from 'zod';

async function bounded(response: Response, max: number) {
  if (!response.ok || !response.body) throw new Error();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Error();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
export async function downloadPhoto(token: string | undefined, fileId: string) {
  try {
    if (!token) throw new Error();
    const options = {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    } as const;
    const host = 'https://api.telegram.org/';
    const info = await fetch(host + 'bot' + token + '/getFile', {
      ...options,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_id: fileId }),
    });
    const { result } = z
      .object({
        ok: z.literal(true),
        result: z.object({
          file_path: z.string().regex(/^photos\/[\w-]+\.jpg$/),
        }),
      })
      .parse(JSON.parse((await bounded(info, 16384)).toString()));
    const bytes = await bounded(
      await fetch(host + 'file/bot' + token + '/' + result.file_path, options),
      3000000,
    );
    const decoded = jpeg.decode(bytes, {
      maxResolutionInMP: 2,
      maxMemoryUsageInMB: 64,
      tolerantDecoding: false,
    });
    return new Uint8Array(jpeg.encode(decoded, 85).data);
  } catch {
    throw new ServiceUnavailableException('Photo unavailable');
  }
}

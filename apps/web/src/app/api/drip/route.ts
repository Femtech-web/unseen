import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { callerOf, liveChain, topUp, type DripRequest } from '../../../server/drip';

/** In development the key comes from .secrets/, as the Vite dev server did; production sets DRIP_KEY. */
function dripKey(): string | undefined {
  if (process.env.DRIP_KEY) return process.env.DRIP_KEY;
  const file = resolve(process.cwd(), '../../.secrets/drip.key');
  return process.env.NODE_ENV === 'development' && existsSync(file) ? readFileSync(file, 'utf8').trim() : undefined;
}

export async function POST(request: Request): Promise<Response> {
  const text = await request.text().catch(() => '');
  let body: DripRequest = {};
  try {
    const parsed: unknown = text.length <= 2_000 ? JSON.parse(text) : null;
    if (parsed && typeof parsed === 'object') body = parsed as DripRequest;
  } catch {
    // Refused below as invalid.
  }
  try {
    const key = dripKey();
    const result = await topUp(body, callerOf(request.headers), key ? liveChain(key) : null);
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    console.error('drip failed', error);
    return Response.json({ refusal: 'failed' }, { status: 502 });
  }
}

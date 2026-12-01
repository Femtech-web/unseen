import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { topUp } from '../../../server/drip';

/** In development the key comes from .secrets/, as the Vite dev server did; production sets DRIP_KEY. */
function dripKey(): string | undefined {
  if (process.env.DRIP_KEY) return process.env.DRIP_KEY;
  const file = resolve(process.cwd(), '../../.secrets/drip.key');
  return process.env.NODE_ENV === 'development' && existsSync(file) ? readFileSync(file, 'utf8').trim() : undefined;
}

export async function POST(request: Request): Promise<Response> {
  const caller = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  try {
    const body = (await request.json().catch(() => ({}))) as { address?: unknown };
    const result = await topUp(body.address, caller, dripKey());
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    console.error('drip failed', error);
    return Response.json({ error: 'The gas drip could not send right now.' }, { status: 502 });
  }
}

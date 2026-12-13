import type { RecipeExtraction } from '@/schemas/extraction';
import type { PageImage } from '@/vision/RecipeVisionProvider';
import type { HttpResponseLike } from '@/vision/httpProvider';

export function sampleExtraction(): RecipeExtraction {
  return {
    title: 'Aunt June’s Biscuits',
    source_attribution: 'June, 1958',
    servings: '12 biscuits',
    prep_time_minutes: 15,
    cook_time_minutes: 12,
    ingredients: [
      { quantity: '2', unit: 'c', item: 'flour', notes: null, confidence: 'high' },
      { quantity: '½', unit: 'tsp', item: 'salt', notes: 'scant', confidence: 'medium' },
    ],
    steps: [
      { order: 1, instruction: 'Cut in the lard.', confidence: 'high' },
      { order: 2, instruction: 'Bake in a hot oven.', confidence: 'low' },
    ],
    margin_notes: ['doubled for Easter'],
    uncertain_spans: [{ field: 'steps[1].instruction', raw_guess: 'hot oven', reason: 'faded ink' }],
  };
}

export function samplePages(n = 2, base64 = 'QUJD'): PageImage[] {
  return Array.from({ length: n }, (_, pageIndex) => ({
    pageIndex,
    mimeType: 'image/jpeg' as const,
    base64,
    width: 1200,
    height: 1600,
  }));
}

export function response(status: number, body: unknown, headers: Record<string, string> = {}): HttpResponseLike {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    text: typeof body === 'string' ? body : JSON.stringify(body),
    header: (n) => lower[n.toLowerCase()] ?? null,
  };
}

export interface RecordedFetch {
  fetch: typeof fetch;
  calls: { url: string; init: RequestInit }[];
}

/** A fetch stub answering every call with the given status/body. */
export function stubFetch(status: number, body: unknown, headers: Record<string, string> = {}): RecordedFetch {
  const calls: RecordedFetch['calls'] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
  }) as unknown as typeof fetch;
  return { fetch: f, calls };
}

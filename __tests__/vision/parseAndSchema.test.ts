import { RecipeExtractionJsonSchema } from '@/schemas/extraction';
import { describeVisionError } from '@/vision/errors';
import { parseExtractionText } from '@/vision/parseResponse';
import { PROVIDER_EXTRACTION_SCHEMA, toProviderSchema } from '@/vision/providerSchema';
import type { VisionError } from '@/vision/RecipeVisionProvider';
import { sampleExtraction } from '../support/fixtures';

function walk(node: unknown, visit: (obj: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) node.forEach((n) => walk(n, visit));
  else if (node && typeof node === 'object') {
    visit(node as Record<string, unknown>);
    Object.values(node).forEach((n) => walk(n, visit));
  }
}

describe('toProviderSchema', () => {
  const banned = ['$schema', 'pattern', 'minimum', 'maximum', 'minLength', 'maxLength', 'exclusiveMinimum', 'multipleOf'];

  it('removes keywords structured-output modes reject', () => {
    walk(PROVIDER_EXTRACTION_SCHEMA, (obj) => {
      for (const k of banned) expect(obj).not.toHaveProperty(k);
    });
  });

  it('keeps every object closed and every property required', () => {
    let objects = 0;
    walk(PROVIDER_EXTRACTION_SCHEMA, (obj) => {
      if (obj.type === 'object') {
        objects++;
        expect(obj.additionalProperties).toBe(false);
        expect([...(obj.required as string[])].sort()).toEqual(Object.keys(obj.properties as object).sort());
      }
    });
    expect(objects).toBe(4); // recipe, ingredient, step, uncertain span
  });

  it('stays within the Claude API union-type limit', () => {
    let unions = 0;
    walk(PROVIDER_EXTRACTION_SCHEMA, (obj) => {
      if (Array.isArray(obj.anyOf) || Array.isArray(obj.type)) unions++;
    });
    expect(unions).toBeGreaterThan(0);
    expect(unions).toBeLessThanOrEqual(16);
  });

  it('does not mutate the source schema', () => {
    const before = JSON.stringify(RecipeExtractionJsonSchema);
    toProviderSchema(RecipeExtractionJsonSchema);
    expect(JSON.stringify(RecipeExtractionJsonSchema)).toBe(before);
    expect(before).toContain('pattern');
  });

  it('drops minItems above 1 but keeps 0 and 1', () => {
    expect(toProviderSchema({ type: 'array', minItems: 2 })).toEqual({ type: 'array' });
    expect(toProviderSchema({ type: 'array', minItems: 1 })).toEqual({ type: 'array', minItems: 1 });
  });
});

describe('parseExtractionText', () => {
  it('accepts valid JSON exactly as returned', () => {
    const x = sampleExtraction();
    const r = parseExtractionText(JSON.stringify(x));
    expect(r).toEqual({ ok: true, data: x });
  });

  it('unwraps a single json code fence without altering the content', () => {
    const x = sampleExtraction();
    const r = parseExtractionText('```json\n' + JSON.stringify(x, null, 2) + '\n```\n');
    expect(r).toEqual({ ok: true, data: x });
  });

  it('reports invalid JSON', () => {
    const r = parseExtractionText('{"title": "Cake",');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe('invalid_json');
  });

  it('reports an empty response as invalid JSON', () => {
    const r = parseExtractionText('   ');
    expect(!r.ok && r.error.kind).toBe('invalid_json');
  });

  it('rejects an extra key instead of stripping it', () => {
    const r = parseExtractionText(JSON.stringify({ ...sampleExtraction(), calories: 300 }));
    expect(r.ok).toBe(false);
    if (!r.ok && r.error.kind === 'schema_mismatch') {
      expect(r.error.issues.some((i) => i.code === 'unrecognized_keys')).toBe(true);
    } else throw new Error('expected schema_mismatch');
  });

  it('rejects a missing key instead of defaulting it', () => {
    const { servings: _drop, ...rest } = sampleExtraction();
    const r = parseExtractionText(JSON.stringify(rest));
    expect(!r.ok && r.error.kind).toBe('schema_mismatch');
  });

  it('rejects a numeric string instead of coercing it', () => {
    const r = parseExtractionText(JSON.stringify({ ...sampleExtraction(), prep_time_minutes: '15' }));
    expect(!r.ok && r.error.kind).toBe('schema_mismatch');
  });

  it('enforces constraints that were removed from the provider schema', () => {
    const r = parseExtractionText(JSON.stringify({ ...sampleExtraction(), title: '   ', cook_time_minutes: -5 }));
    expect(r.ok).toBe(false);
    if (!r.ok && r.error.kind === 'schema_mismatch') {
      const paths = r.error.issues.map((i) => i.path.join('.'));
      expect(paths).toEqual(expect.arrayContaining(['title', 'cook_time_minutes']));
    } else throw new Error('expected schema_mismatch');
  });
});

describe('describeVisionError', () => {
  const all: VisionError[] = [
    { kind: 'not_configured', message: 'No key' },
    { kind: 'image_prep', message: 'bad file' },
    { kind: 'payload_too_large', bytes: 25_000_000, limitBytes: 18_000_000 },
    { kind: 'network', message: 'offline' },
    { kind: 'timeout', timeoutMs: 180_000 },
    { kind: 'aborted' },
    { kind: 'http', status: 401, message: 'invalid x-api-key', retryable: false },
    { kind: 'http', status: 529, message: 'overloaded', retryable: true },
    { kind: 'refusal', message: 'declined' },
    { kind: 'truncated', message: 'limit' },
    { kind: 'invalid_json', message: 'Unexpected end' },
    { kind: 'schema_mismatch', issues: [] },
  ];

  it.each(all.map((e) => [e.kind, e] as const))('describes %s', (_k, e) => {
    const d = describeVisionError(e);
    expect(d.title).toMatch(/\S/);
    expect(typeof d.retryable).toBe('boolean');
  });

  it('names an authentication failure as a key problem', () => {
    expect(describeVisionError({ kind: 'http', status: 401, message: 'x', retryable: false }).title).toMatch(/API key/);
  });

  it('formats sizes and timeouts', () => {
    expect(describeVisionError({ kind: 'payload_too_large', bytes: 25_000_000, limitBytes: 18_000_000 }).detail).toContain(
      '25.0 MB',
    );
    expect(describeVisionError({ kind: 'timeout', timeoutMs: 180_000 }).detail).toContain('180 seconds');
  });

  it('lists schema issues with their paths', () => {
    const r = parseExtractionText(JSON.stringify({ ...sampleExtraction(), title: ' ' }));
    if (r.ok || r.error.kind !== 'schema_mismatch') throw new Error('expected mismatch');
    expect(describeVisionError(r.error).detail).toContain('title:');
  });
});

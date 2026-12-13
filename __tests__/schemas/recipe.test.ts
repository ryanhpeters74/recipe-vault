import { CropRectSchema, ImageInputSchema } from '@/schemas/recipe';

describe('CropRectSchema (fractions of the rotated image)', () => {
  it.each([
    { x: 0, y: 0, width: 1, height: 1 },
    { x: 0.25, y: 0.5, width: 0.75, height: 0.5 },
  ])('accepts %j', (r) => {
    expect(CropRectSchema.safeParse(r).success).toBe(true);
  });

  it.each([
    ['outside on the right', { x: 0.5, y: 0, width: 0.6, height: 1 }],
    ['outside at the bottom', { x: 0, y: 0.9, width: 1, height: 0.2 }],
    ['negative origin', { x: -0.1, y: 0, width: 0.5, height: 0.5 }],
    ['zero size', { x: 0, y: 0, width: 0, height: 0.5 }],
    ['pixel units', { x: 10, y: 20, width: 300, height: 400 }],
    ['legacy pixel keys', { originX: 0, originY: 0, width: 1, height: 1 }],
  ])('rejects %s', (_label, r) => {
    expect(CropRectSchema.safeParse(r).success).toBe(false);
  });
});

describe('ImageInputSchema', () => {
  const base = {
    originalPath: 'scans/d/p-original.jpg',
    processedPath: 'scans/d/p-processed-1.jpg',
    width: 1200,
    height: 1600,
    rotation: 90,
    crop: null,
  };

  it('accepts a relative, rotated page', () => {
    expect(ImageInputSchema.safeParse(base).success).toBe(true);
  });

  it('rejects rotations that are not quarter turns', () => {
    expect(ImageInputSchema.safeParse({ ...base, rotation: 45 }).success).toBe(false);
  });
});

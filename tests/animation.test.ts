import { expect, it } from 'vitest';
import { motionActions, motionPrompt, motionSchema } from '../shared/animation';
import { modelingSchema } from '../src/modules/modeling/definition';
const request = {
  assetId: '01707554-df36-4a51-8234-771127d10813',
  projectId: '129728e5-2495-4efa-913f-205f1ae37c5a',
  action: 'Walk',
  prompt: 'A person walks forward.',
  bodyType: 'mixamo',
  gpu: 0,
  seed: 42,
  guidance: 3,
  inPlace: true,
  loop: true,
};
it('has editable action presets for humanoids and animals', () => {
  expect(motionActions).toContain('Run');
  expect(motionActions).toContain('Jump');
  expect(motionActions.length).toBeGreaterThan(10);
  expect(motionPrompt('Run', 'mixamo')).toContain('person runs');
  expect(motionPrompt('Walk', 'truebones')).toContain('quadruped');
  const values = modelingSchema.parse({
    motionAction: 'Run',
    motionPrompt: 'A custom sprint',
    motionSeed: 73,
    motionLoop: false,
  });
  expect(values.motionPrompt).toBe('A custom sprint');
  expect(values.motionSeed).toBe(73);
  expect(values.motionLoop).toBe(false);
});
it('bounds local generation and accepts only managed IDs / known body profiles', () => {
  expect(motionSchema.safeParse(request).success).toBe(true);
  expect(motionSchema.parse(request).reconstruction).toBe('human-ik');
  expect(motionSchema.parse({ ...request, reconstruction: 'fk' }).reconstruction).toBe('fk');
  expect(motionSchema.parse({ ...request, reconstruction: 'ik' }).reconstruction).toBe('ik');
  expect(motionSchema.parse(request).autoAnatomy).toBe(true);
  expect(motionSchema.parse(request).smoothSkinWeights).toBe(false);
  expect(motionSchema.parse({ ...request, smoothSkinWeights: true }).smoothSkinWeights).toBe(true);
  for (const invalid of [
    { assetId: '../source.glb' },
    { gpu: -1 },
    { gpu: 16 },
    { seed: -1 },
    { guidance: 99 },
    { bodyType: 'shell' },
    { reconstruction: 'shell' },
    { prompt: '' },
    { prompt: 'x'.repeat(1001) },
  ]) {
    expect(motionSchema.safeParse({ ...request, ...invalid }).success).toBe(false);
  }
});

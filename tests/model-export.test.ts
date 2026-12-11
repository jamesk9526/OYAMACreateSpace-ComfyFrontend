import { expect, it } from 'vitest';
import {
  modelFbxExportSchema,
  ue5ExportOptionsSchema,
  ue5OptionsFromDraft,
  UE5_MANNEQUIN_HEIGHT_CM,
  migrateUe5Height,
  exportCompatibilityErrors,
} from '../shared/model-export';
import { modelingDefaults, modelingSchema } from '../src/modules/modeling/definition';

it('defaults both native and project exports to measured UE5 mannequin height', () => {
  expect(ue5OptionsFromDraft({})).toEqual({
    profile: 'ue5',
    meshType: 'auto',
    bakeFps: 30,
    textureMode: 'embedded',
    exportTangents: false,
    heightCm: UE5_MANNEQUIN_HEIGHT_CM,
    keepPercent: 100,
    triangulate: true,
    recalculateNormals: false,
    includeAnimations: true,
  });
  expect(ue5ExportOptionsSchema.parse({}).heightCm).toBe(180.544);
  expect(modelingDefaults.ue5HeightCm).toBe(180.544);
  const draft = modelingSchema.parse({
    ...modelingDefaults,
    ue5HeightCm: 180,
    ue5KeepPercent: 50,
    ue5IncludeAnimations: false,
  });
  expect(ue5OptionsFromDraft(draft)).toMatchObject({
    heightCm: 180,
    keepPercent: 50,
    includeAnimations: false,
  });
});
it('guards mesh, UV and morph-target compatibility while allowing static conversion', () => {
  const source = { skeletal: true, joints: 52, clips: 1, missingUv: false, morphTargets: false };
  const defaults = ue5ExportOptionsSchema.parse({});
  expect(exportCompatibilityErrors(source, defaults)).toEqual([]);
  expect(exportCompatibilityErrors(source, { ...defaults, keepPercent: 50 })).toHaveLength(1);
  expect(
    exportCompatibilityErrors(source, { ...defaults, meshType: 'static', keepPercent: 50 }),
  ).toEqual([]);
  expect(
    exportCompatibilityErrors(
      { ...source, skeletal: false },
      { ...defaults, meshType: 'skeletal' },
    ),
  ).toHaveLength(1);
  expect(
    exportCompatibilityErrors(
      { ...source, missingUv: true },
      { ...defaults, exportTangents: true },
    ),
  ).toHaveLength(1);
  expect(exportCompatibilityErrors({ ...source, morphTargets: true }, defaults)).toHaveLength(1);
  expect(
    exportCompatibilityErrors(
      { ...source, morphTargets: true },
      { ...defaults, triangulate: false },
    ),
  ).toEqual([]);
  expect(
    ue5OptionsFromDraft({
      fbxProfile: 'unity',
      fbxBakeFps: 60,
      fbxTextureMode: 'external',
      ue5HeightCm: 207.5,
    }),
  ).toMatchObject({ profile: 'unity', bakeFps: 60, textureMode: 'external', heightCm: 207.5 });
});
it('updates the former source-scale default once and retains explicit scale choices', () => {
  expect(migrateUe5Height({ ue5HeightCm: 0 }).ue5HeightCm).toBe(180.544);
  expect(migrateUe5Height({ ue5HeightCm: 195 }).ue5HeightCm).toBe(195);
  const explicitSource = { ue5HeightCm: 0, ue5HeightDefaultVersion: 1 };
  expect(ue5OptionsFromDraft(explicitSource).heightCm).toBe(0);
  expect(migrateUe5Height(migrateUe5Height(explicitSource))).toEqual(explicitSource);
});
it('rejects filesystem paths, nonfinite scale and destructive reduction ranges', () => {
  const ids = {
    assetId: '01707554-df36-4a51-8234-771127d10813',
    projectId: '129728e5-2495-4efa-913f-205f1ae37c5a',
  };
  expect(modelFbxExportSchema.safeParse({ ...ids, options: {} }).success).toBe(true);
  expect(
    modelFbxExportSchema.safeParse({ ...ids, assetId: '../source.glb', options: {} }).success,
  ).toBe(false);
  for (const options of [
    { heightCm: Infinity },
    { heightCm: -1 },
    { keepPercent: 0 },
    { keepPercent: 101 },
    { keepPercent: 50.5 },
    { includeAnimations: 'false' },
    { profile: 'unknown' },
    { bakeFps: 24 },
    { textureMode: 'missing' },
  ])
    expect(ue5ExportOptionsSchema.safeParse(options).success).toBe(false);
});

import { z } from 'zod';
import type { ModuleDefinition } from '../../../shared/modules';
import type { Readiness } from '../../../shared/domain';
import graph from './graph.json';
import { motionActions, motionPrompt } from '../../../shared/animation';
import { ue5DraftFields } from '../../../shared/model-export';
export const modelingSchema = z.object({
  ...ue5DraftFields,
  modelInput: z.enum(['single', 'multiview']).default('single'),
  viewImages: z
    .object({
      front: z.string().uuid().nullable().default(null),
      left: z.string().uuid().nullable().default(null),
      back: z.string().uuid().nullable().default(null),
      right: z.string().uuid().nullable().default(null),
    })
    .default({ front: null, left: null, back: null, right: null }),
  turnaroundSize: z.union([z.literal(768), z.literal(1024), z.literal(1536)]).default(1024),
  turnaroundDuration: z.number().int().min(4).max(15).default(8),
  turnaroundSamples: z.number().int().min(4).max(24).default(12),
  turnaroundDirection: z.enum(['clockwise', 'counterclockwise']).default('clockwise'),
  turnaroundVideo: z.string().uuid().nullable().default(null),
  motionAction: z.enum(motionActions).default('Walk'),
  motionPrompt: z.string().max(1000).default(motionPrompt('Walk', 'mixamo')),
  motionBodyType: z.enum(['mixamo', 'truebones', 'objaverse']).default('mixamo'),
  motionGpu: z.number().int().min(0).max(15).default(0),
  motionSeed: z.number().int().min(0).max(2147483647).default(42),
  motionGuidance: z.number().min(1).max(10).default(3),
  motionInPlace: z.boolean().default(true),
  motionLoop: z.boolean().default(true),
  motionReconstruction: z.enum(['ik', 'fk', 'human-ik']).default('human-ik'),
  motionAutoAnatomy: z.boolean().default(true),
  motionSmoothSkinWeights: z.boolean().default(false),
  motionJointLabels: z.string().max(8000).default(''),
  mode: z.enum(['character', 'asset']).default('asset'),
  look: z.enum(['realistic', 'animated']).default('realistic'),
  description: z.string().max(4000).default(''),
  autoAugment: z.boolean().default(true),
  pose: z.enum(['a', 't', 'none']).default('a'),
  imageView: z.enum(['auto', 'front', 'three-quarter', 'side', 'back']).default('auto'),
  assetCategory: z.enum(['prop', 'vehicle', 'building', 'environment']).default('prop'),
  imageBackground: z.enum(['white', 'gray', 'dark']).default('white'),
  imageLighting: z.enum(['studio', 'flat']).default('studio'),
  sourceImage: z.string().uuid().nullable().default(null),
  rigSource: z.string().uuid().nullable().default(null),
  rigGpu: z.number().int().min(0).max(15).default(0),
  rigUseSkeleton: z.boolean().default(false),
  rigPostprocess: z.boolean().default(false),
  seed: z
    .string()
    .regex(/^(Random|\d{1,10})$/)
    .default('56'),
  shapeSeed: z
    .string()
    .regex(/^\d{1,10}$/)
    .default('42'),
  textureSeed: z
    .string()
    .regex(/^\d{1,10}$/)
    .default('43'),
  shapeResolution: z.union([z.literal(1024), z.literal(1536)]).default(1536),
  remeshResolution: z.number().int().min(128).max(1024).default(768),
  smoothIterations: z.number().int().min(0).max(100).default(20),
  targetFaces: z.number().int().min(1000).max(2000000).default(700000),
  textureSize: z.union([z.literal(1024), z.literal(2048), z.literal(4096)]).default(4096),
  fov: z.number().min(1).max(170).default(20),
});
export const modelingDefaults = modelingSchema.parse({});
export type ModelingSettings = z.infer<typeof modelingSchema>;
export const modelingModels = {
  diffusion: 'pixal3d_multiview_int8_convrot.safetensors',
  vision: 'dino_v3_L_naf_fp32.safetensors',
  shape: 'trellis_2_shape_vae_bf16.safetensors',
  texture: 'trellis_2_texture_vae_bf16.safetensors',
  background: 'birefnet.safetensors',
};
export function modelingAvailability(r: Readiness | null) {
  if (!r?.connected) return { ready: false, message: 'Connect ComfyUI to generate a model.' };
  if (r.mock) return { ready: false, message: 'Pixal3D requires live ComfyUI.' };
  const missing = [...new Set(Object.values(graph).map((n) => n.class_type))].filter(
    (n) => !r.nodes.includes(n),
  );
  for (const [kind, name] of [
    ['diffusion', modelingModels.diffusion],
    ['vision', modelingModels.vision],
    ['vae', modelingModels.shape],
    ['vae', modelingModels.texture],
    ['backgroundRemoval', modelingModels.background],
  ])
    if (!r.models[kind]?.includes(name)) missing.push(name);
  return missing.length
    ? { ready: false, message: `Missing: ${missing.join(', ')}` }
    : { ready: true, message: 'Pixal3D ready · textured GLB' };
}
export const modelingDefinition: ModuleDefinition = {
  id: 'modeling',
  title: 'Modeling',
  kind: 'generator',
  description: 'Pixal3D image to textured 3D asset',
  capabilities: ['image-to-3d', 'multiview-to-3d'],
  settingsSchema: modelingSchema,
  defaults: modelingDefaults,
  availability: modelingAvailability,
};

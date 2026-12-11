import { z } from 'zod';

export const rigAssetSchema = z.object({ assetId: z.uuid(), projectId: z.uuid() });
export const rigTestSchema = rigAssetSchema.extend({ joint: z.number().int().min(0).max(4095) });
export const rigExportSchema = rigAssetSchema.extend({ format: z.enum(['glb', 'fbx']) });
export type RigInfo = {
  joints: { name: string; node: number }[];
  clips: string[];
  skinnedPrimitives: number;
};

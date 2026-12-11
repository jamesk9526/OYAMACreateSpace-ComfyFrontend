import { z } from 'zod';

export const skinTokensOptionsSchema = z.object({
  gpu: z.number().int().min(0).max(15).default(0),
  useSkeleton: z.boolean().default(false),
  postprocess: z.boolean().default(false),
});
export const skinTokensRigSchema = skinTokensOptionsSchema.extend({
  assetId: z.uuid(),
  projectId: z.uuid(),
});
export type SkinTokensRig = z.infer<typeof skinTokensRigSchema>;
export type SkinTokensStatus = {
  phase: 'missing' | 'checking' | 'installing' | 'ready' | 'rigging' | 'error' | 'cancelled';
  message: string;
  log: string[];
  revision: string;
  devices: { index: number; name: string; totalGiB: number; freeGiB: number }[];
  outputAssetId?: string;
};

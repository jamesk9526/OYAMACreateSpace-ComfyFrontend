import { z } from 'zod';

// UE 5.8.2 template SKM_Manny_Simple rest bounds, measured in Unreal.
export const UE5_MANNEQUIN_HEIGHT_CM = 180.544;
export const exportProfiles = ['ue5', 'unity', 'blender'] as const;
export const exportMeshTypes = ['auto', 'static', 'skeletal'] as const;
export type ModelExportInfo = {
  skeletal: boolean;
  joints: number;
  clips: number;
  missingUv: boolean;
  morphTargets: boolean;
};

export const ue5ExportOptionsSchema = z.object({
  profile: z.enum(exportProfiles).default('ue5'),
  meshType: z.enum(exportMeshTypes).default('auto'),
  bakeFps: z.union([z.literal(30), z.literal(60)]).default(30),
  textureMode: z.enum(['embedded', 'external']).default('embedded'),
  exportTangents: z.boolean().default(false),
  heightCm: z.number().min(0).max(100000).default(UE5_MANNEQUIN_HEIGHT_CM),
  keepPercent: z.number().int().min(10).max(100).default(100),
  triangulate: z.boolean().default(true),
  recalculateNormals: z.boolean().default(false),
  includeAnimations: z.boolean().default(true),
});
export type Ue5ExportOptions = z.infer<typeof ue5ExportOptionsSchema>;
export const modelFbxExportSchema = z.object({
  assetId: z.uuid(),
  projectId: z.uuid(),
  options: ue5ExportOptionsSchema,
});
export type ModelFbxExport = z.infer<typeof modelFbxExportSchema>;
export const ue5DraftFields = {
  fbxProfile: z.enum(exportProfiles).default('ue5'),
  fbxMeshType: z.enum(exportMeshTypes).default('auto'),
  fbxBakeFps: z.union([z.literal(30), z.literal(60)]).default(30),
  fbxTextureMode: z.enum(['embedded', 'external']).default('embedded'),
  fbxExportTangents: z.boolean().default(false),
  ue5HeightCm: z.number().min(0).max(100000).default(UE5_MANNEQUIN_HEIGHT_CM),
  ue5HeightDefaultVersion: z.literal(1).default(1),
  ue5KeepPercent: z.number().int().min(10).max(100).default(100),
  ue5Triangulate: z.boolean().default(true),
  ue5RecalculateNormals: z.boolean().default(false),
  ue5IncludeAnimations: z.boolean().default(true),
};
export function migrateUe5Height(values: Record<string, unknown>) {
  return {
    ...values,
    ue5HeightCm:
      values.ue5HeightDefaultVersion === undefined &&
      (values.ue5HeightCm === undefined || values.ue5HeightCm === 0)
        ? UE5_MANNEQUIN_HEIGHT_CM
        : values.ue5HeightCm,
    ue5HeightDefaultVersion: 1,
  };
}

export function exportCompatibilityErrors(
  info: ModelExportInfo,
  options: Ue5ExportOptions,
): string[] {
  const errors: string[] = [];
  if (options.meshType === 'skeletal' && !info.skeletal)
    errors.push('Skeletal export requires a weighted skeleton. Choose Auto or Static mesh.');
  if (info.skeletal && options.meshType !== 'static' && options.keepPercent < 100)
    errors.push('Polygon reduction is for static meshes. Keep 100% for a skeletal model.');
  if (options.exportTangents && info.missingUv)
    errors.push('Export tangents requires UV coordinates on every mesh primitive.');
  if (options.exportTangents && !options.triangulate)
    errors.push('Enable triangulation to export tangents reliably.');
  if (
    info.morphTargets &&
    options.meshType !== 'static' &&
    (options.triangulate || options.keepPercent < 100 || options.recalculateNormals)
  )
    errors.push(
      'Preserve morph targets by disabling triangulation, polygon reduction and normal recalculation, or choose Static mesh to bake them.',
    );
  return errors;
}
export function ue5DraftValues(values: Record<string, unknown>) {
  return z.object(ue5DraftFields).parse(migrateUe5Height(values));
}
export function ue5OptionsFromDraft(values: Record<string, unknown>): Ue5ExportOptions {
  const draft = ue5DraftValues(values);
  return {
    profile: draft.fbxProfile,
    meshType: draft.fbxMeshType,
    bakeFps: draft.fbxBakeFps,
    textureMode: draft.fbxTextureMode,
    exportTangents: draft.fbxExportTangents,
    heightCm: draft.ue5HeightCm,
    keepPercent: draft.ue5KeepPercent,
    triangulate: draft.ue5Triangulate,
    recalculateNormals: draft.ue5RecalculateNormals,
    includeAnimations: draft.ue5IncludeAnimations,
  };
}

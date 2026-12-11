import { ltxDefaults, ltxSchema } from '../ltx/definition';
import type { ModelingSettings } from './definition';

export const modelViewRoles = ['front', 'left', 'back', 'right'] as const;
export function modelingSourcePatch(sourceImage: string | null) {
  return {
    sourceImage: sourceImage || null,
    modelInput: 'single',
    turnaroundVideo: null,
    viewImages: { front: null, left: null, back: null, right: null },
  };
}
export function modelViewInputs(s: ModelingSettings) {
  if (s.modelInput === 'single') return { front: s.sourceImage };
  const views = { ...s.viewImages, front: s.viewImages.front || s.sourceImage };
  const ids = Object.values(views).filter((id): id is string => Boolean(id));
  if (!views.front || ids.length < 2)
    throw new Error('Select a front image and at least one side or back view.');
  if (new Set(ids).size !== ids.length)
    throw new Error('Each selected model view must use a different image.');
  return views;
}
export function modelTurnaroundSettings(s: ModelingSettings) {
  if (!s.sourceImage) throw new Error('Choose a Modeling source image first.');
  return ltxSchema.parse({
    ...ltxDefaults,
    mode: 'turnaround',
    firstFrame: s.sourceImage,
    profile: 'quality',
    width: s.turnaroundSize,
    height: s.turnaroundSize,
    duration: s.turnaroundDuration,
    orbitDirection: s.turnaroundDirection,
    modelFrameSamples: s.turnaroundSamples,
    prompt:
      s.description ||
      (s.mode === 'character'
        ? 'Full-body character holding the exact reference pose.'
        : 'Centered standalone game asset.'),
    negative:
      'deformation, changing proportions, extra limbs, moving subject, cropped subject, inconsistent geometry',
  });
}
/** Exclude the duplicate end-of-orbit frame; all samples use exact frame indices. */
export function turnaroundFrameIndices(frames: number, count: number) {
  if (
    !Number.isInteger(frames) ||
    frames < 2 ||
    !Number.isInteger(count) ||
    count < 4 ||
    count > 24
  )
    throw new Error('Invalid turnaround frame sampling.');
  return [
    ...new Set(Array.from({ length: count }, (_, i) => Math.floor((i * (frames - 1)) / count))),
  ];
}

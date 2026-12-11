import type { ModelingSettings } from './definition';
type ImageOptions = Pick<ModelingSettings, 'mode' | 'look' | 'description'> &
  Partial<
    Pick<
      ModelingSettings,
      'autoAugment' | 'pose' | 'imageView' | 'assetCategory' | 'imageBackground' | 'imageLighting'
    >
  >;
const marker = '\n\nImage preparation:\n';
export function augmentModelingPrompt(prompt: string, s: ImageOptions): string {
  const description = prompt.split(marker)[0].trim();
  const pose = s.pose ?? 'a';
  const view =
    !s.imageView || s.imageView === 'auto'
      ? s.mode === 'character'
        ? 'front'
        : 'three-quarter'
      : s.imageView;
  const category = {
    prop: 'standalone game prop',
    vehicle: 'complete game vehicle',
    building: 'standalone architectural game asset',
    environment: 'modular environment game asset',
  }[s.assetCategory ?? 'prop'];
  return (
    description +
    marker +
    [
      s.look === 'realistic'
        ? 'Realistic game art reference, physically plausible materials, detailed surface finish.'
        : 'Stylized animated game art reference, clear shapes, expressive design, clean colors.',
      s.mode === 'character'
        ? [
            'One complete character, full body head to feet, unobstructed hands and feet.',
            pose === 't'
              ? 'Neutral T-pose, arms extended horizontally at shoulder height, palms down, straight legs, feet apart.'
              : pose === 'a'
                ? 'neutral A-pose, arms angled down and away from the body, straight legs, feet apart.'
                : '',
          ]
            .filter(Boolean)
            .join(' ')
        : `One complete ${category}, centered, unobstructed silhouette.`,
      `Clear ${view} view, single subject only, isolated against a plain ${s.imageBackground ?? 'white'} background.`,
      s.imageLighting === 'flat'
        ? 'Flat even reference lighting, minimal shadows, clear surface details.'
        : 'Soft even studio lighting, readable materials and surface details.',
      'No text, no collage, no cropped parts.',
    ]
      .filter(Boolean)
      .join('\n')
  );
}
export function modelingImagePrompt(s: ImageOptions): string {
  return s.autoAugment === false ? s.description.trim() : augmentModelingPrompt(s.description, s);
}

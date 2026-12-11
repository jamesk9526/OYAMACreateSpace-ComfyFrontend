import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Asset, Job } from '../../shared/domain';
import type { Store } from './database';
import { MediaService } from './media';
import { ltxSchema } from '../../src/modules/ltx/definition';
import { turnaroundFrameIndices } from '../../src/modules/modeling/turnaround';

export async function finalizeModelTurnaround(
  job: Job,
  raw: Asset[],
  store: Store,
): Promise<Asset[]> {
  const settings = ltxSchema.parse(job.snapshot);
  if (settings.modelFrameSamples === null) return raw;
  const video = raw.find((a) => a.kind === 'video' && a.projectId === job.projectId && !a.missing);
  if (!video) throw new Error('Turnaround did not produce an available project video.');
  const media = new MediaService({ resourcesPath: process.resourcesPath });
  const probe = video.media || (await media.probe(store.assetPath(video.id)));
  const fps = probe.video?.fps;
  if (!fps || !probe.video?.width || !probe.video.height)
    throw new Error('Turnaround has no usable video stream.');
  const frames = probe.video.frames || Math.floor((probe.video.duration || probe.duration) * fps);
  const indices = turnaroundFrameIndices(frames, settings.modelFrameSamples);
  const output: Asset[] = [
    store.saveMediaProbe(video.id, probe),
    ...raw.filter((a) => a.id !== video.id),
  ];
  const existing = store.derivedFrames(video.id);
  for (const index of indices) {
    const seconds = index / fps;
    const saved = existing.find(
      (a) =>
        !a.missing &&
        a.derivation?.jobId === job.id &&
        Math.abs(a.derivation.start - seconds) < 0.000001,
    );
    if (saved) {
      output.push(saved);
      continue;
    }
    const target = path.join(store.root, 'temporary', `${randomUUID()}.png`);
    try {
      await media.extractFrame(store.assetPath(video.id), target, seconds, index);
      const image = await store.importFile(
        target,
        job.projectId,
        `turnaround-${job.id.slice(0, 8)}-frame-${index}.png`,
      );
      store.saveImageDimensions(image.id, { width: probe.video.width, height: probe.video.height });
      output.push(
        store.registerDerivation(image.id, video.id, {
          operation: 'frame',
          start: seconds,
          jobId: job.id,
        }),
      );
    } finally {
      await fs.rm(target, { force: true });
    }
  }
  return output;
}

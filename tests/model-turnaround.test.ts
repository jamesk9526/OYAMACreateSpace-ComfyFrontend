import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Asset, Job } from '../shared/domain';
import type { Store } from '../electron/main/database';
const media = vi.hoisted(() => ({ extract: vi.fn(), probe: vi.fn() }));
vi.mock('../electron/main/media', () => ({
  MediaService: class {
    extractFrame = media.extract;
    probe = media.probe;
  },
}));
import { finalizeModelTurnaround } from '../electron/main/model-turnaround';

describe('managed model turnaround frames', () => {
  it('recovers partial extraction without duplicating frames and retains original resolution and video', async () => {
    const projectId = randomUUID(),
      id = randomUUID();
    const video: Asset = {
      id,
      projectId,
      kind: 'video',
      name: 'turn.mp4',
      mime: 'video/mp4',
      url: 'oyama://media/' + id,
      createdAt: '',
    };
    const assets = new Map<string, Asset>([[id, video]]);
    const frames: Asset[] = [];
    const dimensions = vi.fn();
    const store = {
      root: 'artifacts/turnaround-unit',
      assetPath: () => 'managed/video.mp4',
      derivedFrames: () => frames,
      saveMediaProbe: (id: string, probe: Asset['media']) => ({ ...assets.get(id)!, media: probe }),
      saveImageDimensions: dimensions,
      importFile: async (_file: string, projectId: string, name: string) => {
        const image: Asset = {
          id: randomUUID(),
          projectId,
          name,
          kind: 'image',
          mime: 'image/png',
          url: '',
          createdAt: '',
        };
        assets.set(image.id, image);
        return image;
      },
      registerDerivation: (id: string, parentAssetId: string, derivation: Asset['derivation']) => {
        const image = { ...assets.get(id)!, parentAssetId, derivation };
        frames.push(image);
        return image;
      },
    } as unknown as Store;
    const job: Job = {
      id: randomUUID(),
      projectId,
      moduleId: 'ltx',
      status: 'running',
      message: '',
      progress: 0,
      createdAt: '',
      endpoint: '',
      templateVersion: '',
      assetIds: [],
      snapshot: { mode: 'turnaround', firstFrame: randomUUID(), modelFrameSamples: 12 },
    };
    media.probe.mockResolvedValue({
      duration: 4.041667,
      video: { width: 1024, height: 1024, fps: 24, frames: 97 },
    });
    media.extract.mockResolvedValue(undefined);
    media.extract
      .mockImplementationOnce(async () => {})
      .mockImplementationOnce(async () => {})
      .mockImplementationOnce(async () => {
        throw new Error('interrupted extraction');
      });
    await expect(finalizeModelTurnaround(job, [video], store)).rejects.toThrow(
      'interrupted extraction',
    );
    expect(frames).toHaveLength(2);
    const output = await finalizeModelTurnaround(job, [video], store);
    expect(frames).toHaveLength(12);
    expect(output).toHaveLength(13);
    expect(output[0]).toMatchObject({ id: video.id, kind: 'video' });
    expect(new Set(output.map((a) => a.id)).size).toBe(13);
    expect(dimensions).toHaveBeenCalledWith(expect.any(String), { width: 1024, height: 1024 });
    const calls = media.extract.mock.calls.length;
    expect((await finalizeModelTurnaround(job, [video], store)).map((a) => a.id)).toEqual(
      output.map((a) => a.id),
    );
    expect(media.extract).toHaveBeenCalledTimes(calls);
    expect(frames.at(-1)?.derivation?.start).toBe(88 / 24);
    expect(video).not.toHaveProperty('media');
  });
  it('leaves ordinary LTX outputs untouched', async () => {
    const raw: Asset[] = [];
    const job: Job = {
      id: randomUUID(),
      projectId: randomUUID(),
      moduleId: 'ltx',
      status: 'running',
      message: '',
      progress: 0,
      createdAt: '',
      endpoint: '',
      templateVersion: '',
      assetIds: [],
      snapshot: { mode: 'text' },
    };
    expect(await finalizeModelTurnaround(job, raw, {} as Store)).toBe(raw);
  });
});

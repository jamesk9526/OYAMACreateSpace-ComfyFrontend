import { expect, it, vi } from 'vitest';
import type { Store } from '../electron/main/database';
import { ComfyBridge } from '../electron/main/comfy';
import type { Job } from '../shared/domain';

function fixture() {
  const jobs: Job[] = [];
  const store = {
    jobs: () => jobs,
    settings: () => ({ comfyUrl: 'http://127.0.0.1:8188' }),
  } as unknown as Store;
  const bridge = new ComfyBridge(store, vi.fn(), false, {});
  return { bridge, jobs };
}

it('checks the live queue and requests model unload and cache release without interrupting jobs', async () => {
  const { bridge } = fixture();
  const request = vi
    .spyOn(bridge, 'request')
    .mockImplementation(async (_endpoint, route) =>
      route === '/queue'
        ? Response.json({ queue_running: [], queue_pending: [] })
        : new Response(null, { status: 200 }),
    );
  try {
    await bridge.clearVram();
    expect(request.mock.calls.map((call) => call[1])).toEqual(['/queue', '/free']);
    expect(request.mock.calls[1][2]).toEqual({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unload_models: true, free_memory: true }),
    });
  } finally {
    bridge.close();
  }
});

it.each(['queue_running', 'queue_pending'])(
  'refuses to clear memory while %s contains unrelated work',
  async (field) => {
    const { bridge } = fixture();
    const request = vi
      .spyOn(bridge, 'request')
      .mockResolvedValue(
        Response.json({ queue_running: [], queue_pending: [], [field]: [[0, 'unrelated-job']] }),
      );
    try {
      await expect(bridge.clearVram()).rejects.toThrow('running or queued jobs');
      expect(request.mock.calls.map((call) => call[1])).toEqual(['/queue']);
    } finally {
      bridge.close();
    }
  },
);

it('refuses uncertain local jobs before contacting the server', async () => {
  const { bridge, jobs } = fixture();
  jobs.push({ status: 'unknown' } as Job);
  const request = vi.spyOn(bridge, 'request');
  try {
    await expect(bridge.clearVram()).rejects.toThrow('resolve uncertain jobs');
    expect(request).not.toHaveBeenCalled();
  } finally {
    bridge.close();
  }
});

it('propagates connection errors and never clears memory with an unverified queue', async () => {
  const { bridge } = fixture();
  const request = vi.spyOn(bridge, 'request').mockRejectedValue(new Error('Server offline'));
  try {
    await expect(bridge.clearVram()).rejects.toThrow('Server offline');
    request.mockResolvedValue(Response.json({}));
    await expect(bridge.clearVram()).rejects.toThrow('Could not verify');
    expect(request.mock.calls.every((call) => call[1] === '/queue')).toBe(true);
  } finally {
    bridge.close();
  }
});

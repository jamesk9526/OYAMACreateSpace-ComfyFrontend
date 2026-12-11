import { beforeEach, expect, it, vi } from 'vitest';
import type { Bootstrap, DesktopAPI, Draft } from '../shared/domain';
import { livePreviewDefaults } from '../shared/domain';
import {
  bootstrap,
  closeProject,
  flushDraftSaves,
  openProject,
  patchDraft,
  refreshLibrary,
  subscribe,
  useDrafts,
  useJobs,
  useLibrary,
  useShell,
} from '../src/stores';

const first = '7dde7085-17bf-4aeb-b57d-258051e79d0e';
const second = 'd45de102-9981-4d83-b18e-0d2d9b6dc4e4';
const data = (id?: string): Bootstrap => ({
  projects: [first, second].map((id) => ({ id, name: id, createdAt: '2026-10-01T00:00:00Z' })),
  drafts: id
    ? [
        {
          projectId: id,
          moduleId: 'modeling',
          values: { ue5HeightDefaultVersion: 1, description: id },
        },
      ]
    : [],
  assets: [],
  records: [],
  jobs: [],
  version: 'test',
  mock: true,
  settings: {
    comfyUrl: 'http://localhost:8188',
    mockScenario: 'success',
    livePreview: livePreviewDefaults,
  },
});
let api: DesktopAPI;
beforeEach(async () => {
  await flushDraftSaves();
  api = {
    load: vi.fn(async (id) => data(typeof id === 'string' ? id : undefined)),
    openProject: vi.fn(async (id) => data(id)),
    saveDraft: vi.fn(async () => {}),
    reportRendererLog: vi.fn(async () => {}),
  } as unknown as DesktopAPI;
  vi.stubGlobal('window', { oyama: api });
  useShell.setState({
    projectId: '',
    area: 'projects',
    tabs: ['projects'],
    selectedAsset: null,
    ready: false,
    switching: false,
  });
  useDrafts.setState({ drafts: {} });
  useJobs.setState({ jobs: [] });
  useLibrary.setState({ assets: [], projects: [], records: [] });
});

it('starts in Projects and blocks project tools until a project is opened', async () => {
  await bootstrap();
  expect(api.load).toHaveBeenCalledWith(null);
  useShell.getState().navigate('modeling');
  expect(useShell.getState()).toMatchObject({
    projectId: '',
    area: 'projects',
    tabs: ['projects'],
  });
  await openProject(first);
  expect(useShell.getState()).toMatchObject({
    projectId: first,
    area: 'h3',
    tabs: ['projects', 'h3'],
  });
  await closeProject();
  expect(useShell.getState()).toMatchObject({
    projectId: '',
    area: 'projects',
    selectedAsset: null,
  });
  expect(useDrafts.getState().drafts).toEqual({});
});

it('flushes queued saves before switching and binds late writes to their originating project', async () => {
  await openProject(first);
  const calls: Draft[] = [];
  let release!: () => void;
  api.saveDraft = vi.fn((draft) => {
    calls.push(draft);
    return new Promise<void>((resolve) => {
      release = resolve;
    });
  });
  patchDraft({ description: 'Pending A edit' }, 'modeling');
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  const opening = openProject(second);
  expect(api.openProject).toHaveBeenCalledTimes(1);
  release();
  await opening;
  api.saveDraft = vi.fn(async (draft) => {
    calls.push(draft);
  });
  patchDraft({ turnaroundVideo: 'old-project-result' }, 'modeling', first);
  await flushDraftSaves();
  expect(calls.map((draft) => draft.projectId)).toEqual([first, first]);
  expect(useDrafts.getState().drafts[`${second}:modeling`].values.description).toBe(second);
});

it('ignores stale project loads and stale library refreshes', async () => {
  const pending = new Map<string, (value: Bootstrap) => void>();
  api.openProject = vi.fn((id) => new Promise<Bootstrap>((resolve) => pending.set(id, resolve)));
  const a = openProject(first);
  await vi.waitFor(() => expect(pending.has(first)).toBe(true));
  const b = openProject(second);
  await vi.waitFor(() => expect(pending.has(second)).toBe(true));
  pending.get(second)!(data(second));
  await b;
  pending.get(first)!(data(first));
  await a;
  expect(useShell.getState().projectId).toBe(second);
  let resolveRefresh!: (value: Bootstrap) => void;
  api.load = vi.fn(
    () =>
      new Promise<Bootstrap>((resolve) => {
        resolveRefresh = resolve;
      }),
  );
  const refreshing = refreshLibrary();
  api.openProject = vi.fn(async (id) => data(id));
  await openProject(first);
  resolveRefresh({
    ...data(second),
    assets: [
      {
        id: 'foreign',
        projectId: second,
        kind: 'image',
        name: 'foreign',
        mime: 'image/png',
        url: '',
        createdAt: '',
      },
    ],
  });
  await refreshing;
  expect(useLibrary.getState().assets).toEqual([]);
  expect(useShell.getState().projectId).toBe(first);
});

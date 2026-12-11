import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Store } from './database';
import type { SkinTokensRig, SkinTokensStatus } from '../../shared/skintokens';
export const skinTokensRevision = '273b691d35989d71cd17ff2895fdc735097b92d1';
export function wslPath(file: string): string {
  const match = /^([a-z]):[\\/](.*)$/i.exec(path.win32.resolve(file));
  if (!match) throw new Error('SkinTokens requires a local Windows drive path');
  return `/mnt/${match[1].toLowerCase()}/${match[2].replaceAll('\\', '/')}`;
}
export function inspectEmbeddedModel(buffer: Buffer) {
  if (
    buffer.length < 20 ||
    buffer.readUInt32LE(0) !== 0x46546c67 ||
    buffer.readUInt32LE(4) !== 2 ||
    buffer.readUInt32LE(8) !== buffer.length ||
    buffer.readUInt32LE(16) !== 0x4e4f534a
  )
    throw new Error('Invalid rigged GLB');
  const length = buffer.readUInt32LE(12);
  if (length > buffer.length - 20) throw new Error('Invalid GLB JSON length');
  const model = JSON.parse(buffer.subarray(20, 20 + length).toString('utf8'));
  if ([...(model.buffers ?? []), ...(model.images ?? [])].some((item) => item.uri))
    throw new Error('Model must embed its textures and buffers');
  return model;
}
export function inspectRig(buffer: Buffer, context: 'input' | 'output' = 'output') {
  const model = inspectEmbeddedModel(buffer);
  if (!model.skins?.some((skin: { joints?: unknown[] }) => skin.joints?.length))
    throw new Error(
      context === 'input'
        ? 'Selected model has no skeleton. Turn off Skin existing skeleton to generate new bones.'
        : 'SkinTokens returned a mesh without a skeleton',
    );
}
export class SkinTokensRuntime {
  private state: SkinTokensStatus = {
    phase: 'missing',
    message: 'Standalone runtime not checked. Auto setup uses Ubuntu / WSL.',
    log: [],
    revision: skinTokensRevision,
    devices: [],
  };
  private control?: string;
  private verified = false;
  private workProjectId: string | null = null;
  activeProjectId() {
    return this.workProjectId;
  }
  constructor(
    private store: Store,
    private worker: string,
    private notify: () => void,
  ) {}
  status(): SkinTokensStatus {
    return structuredClone(this.state);
  }
  clear() {
    if (this.control) throw new Error('Wait for SkinTokens to finish before clearing its status');
    this.state = {
      ...this.state,
      outputAssetId: undefined,
      log: [],
      phase: this.verified ? 'ready' : 'missing',
      message: this.verified
        ? 'SkinTokens ready · completed status cleared; saved models retained.'
        : 'Status cleared. Check SkinTokens in Settings.',
    };
    return this.status();
  }
  async cancel() {
    if (this.control) await fs.writeFile(path.join(this.control, 'cancel'), 'cancel');
  }
  busy() {
    return !!this.control;
  }
  async shutdown() {
    await this.cancel();
    const deadline = Date.now() + 5000;
    while (this.control && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 100));
  }
  async start(action: 'setup' | 'check', gpu: number) {
    await this.launch(action, gpu);
    return this.status();
  }
  async rig(request: SkinTokensRig) {
    this.store.writableProject(request.projectId);
    const asset = this.store.asset(request.assetId);
    if (asset.kind !== 'model' || (asset.projectId && asset.projectId !== request.projectId))
      throw new Error('Choose a model from this project or the global library');
    if (this.state.phase !== 'ready')
      throw new Error('Check or install SkinTokens in Settings first');
    const input = this.store.assetPath(request.assetId);
    if ((await fs.stat(input)).size > 512 * 1024 ** 2)
      throw new Error('Rigging input exceeds the 512 MB limit');
    const bytes = await fs.readFile(input);
    if (request.useSkeleton) inspectRig(bytes, 'input');
    else inspectEmbeddedModel(bytes);
    await this.launch('rig', request.gpu, request);
    return this.status();
  }
  private async launch(action: 'setup' | 'check' | 'rig', gpu: number, request?: SkinTokensRig) {
    if (this.control) throw new Error('SkinTokens is already busy');
    if (process.platform !== 'win32')
      throw new Error('This setup targets Windows with Ubuntu / WSL');
    const control = path.join(this.store.root, 'runtime', 'skintokens', randomUUID());
    if (request) this.store.writableProject(request.projectId);
    this.control = control;
    this.workProjectId = request?.projectId || null;
    try {
      await fs.mkdir(control, { recursive: true });
    } catch (error) {
      this.control = undefined;
      throw error;
    }
    this.state = {
      ...this.state,
      phase: action === 'rig' ? 'rigging' : action === 'setup' ? 'installing' : 'checking',
      message: `${action} SkinTokens…`,
      log: [],
      outputAssetId: undefined,
    };
    if (action !== 'rig') this.verified = false;
    const output = path.join(control, 'rigged.glb');
    const args = [
      '-d',
      'Ubuntu',
      '--exec',
      'python3',
      wslPath(this.worker),
      action,
      '--control',
      wslPath(control),
      '--gpu',
      String(gpu),
    ];
    if (request) {
      args.push(
        '--input',
        wslPath(this.store.assetPath(request.assetId)),
        '--output',
        wslPath(output),
      );
      if (request.useSkeleton) args.push('--use-skeleton');
      if (request.postprocess) args.push('--postprocess');
    }
    let tail = '',
      succeeded = false;
    const accept = (line: string) => {
      if (!line.trim()) return;
      let message = line.slice(-1000);
      try {
        let data = JSON.parse(line);
        if (typeof data.message === 'string' && data.message.startsWith('{'))
          data = JSON.parse(data.message);
        if (typeof data.message === 'string') message = data.message.slice(-1000);
        if (Array.isArray(data.devices)) this.state.devices = data.devices;
        if (data.complete === true) succeeded = true;
      } catch {
        /* WSL diagnostics are plain text. */
      }
      this.state.message = message;
      this.state.log = [...this.state.log.slice(-79), message];
    };
    const child = spawn('wsl.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      tail += chunk;
      const lines = tail.split(/\r?\n/);
      tail = lines.pop() ?? '';
      lines.forEach(accept);
    });
    child.stderr.on('data', (chunk: string) => accept(chunk.replaceAll('\0', '').trim()));
    let finished = false;
    const finish = async (error?: string) => {
      if (finished) return;
      finished = true;
      try {
        accept(tail);
        if (
          await fs.access(path.join(control, 'cancel')).then(
            () => true,
            () => false,
          )
        )
          throw new Error('Cancelled');
        if (error || !succeeded) throw new Error(error || this.state.message);
        if (request) {
          if ((await fs.stat(output)).size > 512 * 1024 ** 2)
            throw new Error('Rigged model exceeds the 512 MB preview limit');
          inspectRig(await fs.readFile(output));
          const asset = this.store.asset(request.assetId);
          const result = await this.store.importFile(
            output,
            request.projectId,
            `${path.parse(asset.name).name} · SkinTokens.glb`,
          );
          this.state.outputAssetId = result.id;
          await fs.unlink(output).catch(() => {});
          this.notify();
        }
        this.state.phase = 'ready';
        this.verified = true;
        this.state.message = request
          ? 'Rigged model saved to project assets.'
          : 'SkinTokens ready · standalone Ubuntu runtime';
      } catch (failure) {
        this.state.phase = await fs.access(path.join(control, 'cancel')).then(
          () => 'cancelled' as const,
          () => 'error' as const,
        );
        this.state.message = failure instanceof Error ? failure.message : String(failure);
      } finally {
        await fs
          .writeFile(path.join(control, 'result.json'), JSON.stringify(this.state))
          .catch(() => {});
        this.control = undefined;
        this.workProjectId = null;
      }
    };
    child.once('error', (error) => void finish(error.message));
    child.once(
      'close',
      (code) =>
        void finish(code === 0 ? undefined : `SkinTokens exited (${code}): ${this.state.message}`),
    );
  }
}

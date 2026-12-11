import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Store } from './database';
import type { MotionStatus, MotionRequest } from '../../shared/animation';
import { wslPath, inspectEmbeddedModel } from './skintokens';
import { rigInfo } from './rig-tools';

export class MotionRuntime {
  private state: MotionStatus = {
    phase: 'missing',
    message: 'Check / install UniMate in Settings.',
    log: [],
    devices: [],
    maxJoints: 71,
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
  status() {
    return structuredClone(this.state);
  }
  clear() {
    if (this.control) throw new Error('Wait for animation to finish before clearing its status');
    this.state = {
      ...this.state,
      phase: this.verified ? 'ready' : 'missing',
      outputAssetId: undefined,
      log: [],
      message: this.verified
        ? 'UniMate ready · completed animation status cleared; saved models retained.'
        : 'Animation status cleared. Check UniMate in Settings.',
    };
    return this.status();
  }
  busy() {
    return !!this.control;
  }
  async cancel() {
    if (this.control) await fs.writeFile(path.join(this.control, 'cancel'), 'cancel');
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
  async generate(request: MotionRequest) {
    if (this.state.phase !== 'ready') throw new Error('Check or install UniMate in Settings first');
    this.store.writableProject(request.projectId);
    const asset = this.store.asset(request.assetId);
    if (asset.kind !== 'model' || (asset.projectId && asset.projectId !== request.projectId))
      throw new Error('Choose a rig in this project or the global library');
    const input = this.store.assetPath(asset.id);
    if ((await fs.stat(input)).size > 512 * 1024 ** 2)
      throw new Error('Animation source exceeds 512 MB');
    const bytes = await fs.readFile(input);
    const model = inspectEmbeddedModel(bytes);
    if (model.skins.length !== 1) throw new Error('Animate one skeleton at a time');
    const info = rigInfo(bytes);
    if (new Set(info.joints.map((joint) => joint.name)).size !== info.joints.length)
      throw new Error('Animation requires unique joint names');
    if (info.joints.length < 5 || info.joints.length > this.state.maxJoints)
      throw new Error(`UniMate supports 5–${this.state.maxJoints} joints`);
    if (
      Object.keys(request.jointLabels).length > info.joints.length ||
      Object.keys(request.jointLabels).some(
        (name) => !info.joints.some((joint) => joint.name === name),
      )
    )
      throw new Error('Joint labels must refer to bones in the selected rig');
    await this.launch('generate', request.gpu, request);
    return this.status();
  }
  private async launch(
    action: 'setup' | 'check' | 'generate',
    gpu: number,
    request?: MotionRequest,
  ) {
    if (this.control) throw new Error('UniMate is already busy');
    if (process.platform !== 'win32')
      throw new Error('UniMate setup requires Windows with Ubuntu / WSL');
    const control = path.join(this.store.root, 'runtime', 'unimate', randomUUID());
    if (request) this.store.writableProject(request.projectId);
    this.control = control;
    this.workProjectId = request?.projectId || null;
    const output = path.join(control, 'animated.glb');
    try {
      await fs.mkdir(control, { recursive: true });
      if (request) await fs.writeFile(path.join(control, 'request.json'), JSON.stringify(request));
    } catch (error) {
      this.control = undefined;
      throw error;
    }
    this.state = {
      ...this.state,
      phase: action === 'generate' ? 'generating' : action === 'setup' ? 'installing' : 'checking',
      message: `${action} UniMate…`,
      log: [],
      outputAssetId: undefined,
    };
    if (action !== 'generate') this.verified = false;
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
    if (request)
      args.push(
        '--input',
        wslPath(this.store.assetPath(request.assetId)),
        '--output',
        wslPath(output),
        '--request',
        wslPath(path.join(control, 'request.json')),
      );
    let tail = '',
      complete = false;
    const accept = (line: string) => {
      if (!line.trim()) return;
      let message = line.slice(-1000);
      try {
        let data = JSON.parse(line);
        if (typeof data.message === 'string' && data.message.startsWith('{'))
          data = JSON.parse(data.message);
        if (typeof data.message === 'string') message = data.message.slice(-1000);
        if (Array.isArray(data.devices)) this.state.devices = data.devices;
        if (Number.isInteger(data.maxJoints)) this.state.maxJoints = data.maxJoints;
        if (data.complete === true) complete = true;
      } catch {
        /* Worker / WSL diagnostics may be plain text. */
      }
      this.state.message = message;
      this.state.log = [...this.state.log.slice(-79), message];
    };
    const child = spawn('wsl.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      tail = (tail + chunk).slice(-128 * 1024);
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
        if (error || !complete) throw new Error(error || this.state.message);
        if (request) {
          if ((await fs.stat(output)).size > 512 * 1024 ** 2)
            throw new Error('Animated model exceeds 512 MB');
          const info = rigInfo(await fs.readFile(output));
          if (!info.clips.length) throw new Error('AI output contains no animation');
          const asset = await this.store.importFile(
            output,
            request.projectId,
            `${path.parse(this.store.asset(request.assetId).name).name} · AI ${request.action}.glb`,
          );
          this.state.outputAssetId = asset.id;
          await fs.unlink(output);
          this.notify();
        }
        this.state.phase = 'ready';
        this.verified = true;
        this.state.message = request
          ? 'AI animation complete · saved to project assets. Inspect deformation before using in Unreal.'
          : 'UniMate ready · experimental local animation';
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
        void finish(code === 0 ? undefined : `UniMate exited (${code}): ${this.state.message}`),
    );
  }
}

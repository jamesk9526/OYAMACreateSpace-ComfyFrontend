import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { Store } from './database';
import type { RigInfo } from '../../shared/rig-tools';
import { inspectEmbeddedModel, inspectRig } from './skintokens';
import {
  ue5ExportOptionsSchema,
  exportCompatibilityErrors,
  type ModelExportInfo,
  type Ue5ExportOptions,
} from '../../shared/model-export';

export function modelExportInfo(bytes: Buffer): ModelExportInfo {
  const model = inspectEmbeddedModel(bytes);
  const primitives = (model.meshes ?? []).flatMap(
    (mesh: { primitives?: { attributes?: Record<string, number>; targets?: unknown[] }[] }) =>
      mesh.primitives ?? [],
  );
  const skeletal = !!model.skins?.length;
  const rig = skeletal ? rigInfo(bytes) : undefined;
  return {
    skeletal,
    joints: rig?.joints.length ?? 0,
    clips: model.animations?.length ?? 0,
    missingUv: primitives.some(
      (p: { attributes?: Record<string, number> }) => p.attributes?.TEXCOORD_0 === undefined,
    ),
    morphTargets: primitives.some((p: { targets?: unknown[] }) => !!p.targets?.length),
  };
}

export function rigInfo(bytes: Buffer): RigInfo {
  inspectRig(bytes, 'input');
  const model = inspectEmbeddedModel(bytes);
  const nodes: number[] = [
    ...new Set<number>(model.skins.flatMap((skin: { joints: number[] }) => skin.joints)),
  ];
  if (nodes.length > 4096 || nodes.some((node) => !Number.isInteger(node) || !model.nodes?.[node]))
    throw new Error('Invalid skeleton joints');
  const skinnedPrimitives = (model.nodes ?? [])
    .filter(
      (node: { mesh?: number; skin?: number }) =>
        Number.isInteger(node.mesh) && Number.isInteger(node.skin) && model.skins[node.skin!],
    )
    .flatMap((node: { mesh: number }) => model.meshes?.[node.mesh]?.primitives ?? [])
    .filter(
      (primitive: { attributes: Record<string, number> }) =>
        primitive.attributes.JOINTS_0 !== undefined && primitive.attributes.WEIGHTS_0 !== undefined,
    ).length;
  if (!skinnedPrimitives) throw new Error('Model has bones but no vertex skinning weights');
  return {
    joints: nodes.map((node) => ({ node, name: model.nodes[node].name || `Joint ${node}` })),
    clips: (model.animations ?? []).map(
      (clip: { name?: string }, index: number) => clip.name || `Clip ${index + 1}`,
    ),
    skinnedPrimitives,
  };
}

export class RigTools {
  private child?: ReturnType<typeof spawn>;
  private running = false;
  constructor(
    private store: Store,
    private script: string,
    private notify: () => void,
  ) {}
  shutdown() {
    this.child?.kill();
  }
  private async modelInput(assetId: string, projectId: string) {
    this.store.project(projectId);
    const asset = this.store.asset(assetId);
    if (asset.kind !== 'model' || (asset.projectId && asset.projectId !== projectId))
      throw new Error('Choose a model in this project or the global library');
    const file = this.store.assetPath(assetId);
    if ((await fs.stat(file)).size > 512 * 1024 ** 2)
      throw new Error('Model exceeds the 512 MB limit');
    const bytes = await fs.readFile(file);
    const model = inspectEmbeddedModel(bytes);
    if (!model.meshes?.some((mesh: { primitives?: unknown[] }) => mesh.primitives?.length))
      throw new Error('Model contains no mesh geometry');
    return { file, asset, bytes };
  }
  async inspectExport(assetId: string, projectId: string) {
    return modelExportInfo((await this.modelInput(assetId, projectId)).bytes);
  }
  async validateModel(assetId: string, projectId: string, options?: Ue5ExportOptions) {
    const info = await this.inspectExport(assetId, projectId);
    if (options) {
      const errors = exportCompatibilityErrors(info, ue5ExportOptionsSchema.parse(options));
      if (errors.length) throw new Error(errors.join(' '));
    }
  }
  private async input(assetId: string, projectId: string) {
    const input = await this.modelInput(assetId, projectId);
    return { ...input, info: rigInfo(input.bytes) };
  }
  async inspect(assetId: string, projectId: string) {
    return (await this.input(assetId, projectId)).info;
  }
  async test(assetId: string, projectId: string, joint: number) {
    const input = await this.input(assetId, projectId);
    if (!input.info.joints[joint]) throw new Error('Choose an existing joint');
    return this.process(async (directory) => {
      const output = path.join(directory, 'joint-test.glb');
      await this.blender(input.file, output, 'test', input.info.joints[joint].name);
      const info = rigInfo(await fs.readFile(output));
      if (!info.clips.length) throw new Error('Joint test produced no animation');
      const asset = await this.store.importFile(
        output,
        projectId,
        `${path.parse(input.asset.name).name} · Joint test.glb`,
      );
      this.notify();
      return asset;
    });
  }
  async export(assetId: string, projectId: string, format: 'glb' | 'fbx', destination: string) {
    if (format === 'glb') {
      const input = await this.input(assetId, projectId);
      await fs.copyFile(input.file, destination);
      return;
    }
    await this.exportFbx(assetId, projectId, destination);
  }
  async exportFbx(
    assetId: string,
    projectId: string,
    destination: string,
    options: Ue5ExportOptions = ue5ExportOptionsSchema.parse({}),
  ) {
    const input = await this.modelInput(assetId, projectId);
    const validated = ue5ExportOptionsSchema.parse(options);
    const errors = exportCompatibilityErrors(modelExportInfo(input.bytes), validated);
    if (errors.length) throw new Error(errors.join(' '));
    await this.process(async (directory) => {
      const output = path.join(directory, 'rigged.fbx');
      const optionsPath = path.join(directory, 'ue5-options.json');
      const textureDirectory = `${path.parse(destination).name}_textures`;
      await fs.writeFile(optionsPath, JSON.stringify({ ...validated, textureDirectory }));
      await this.blender(input.file, output, 'export', '', optionsPath);
      const bytes = await fs.readFile(output);
      if (
        bytes.length < 27 ||
        !bytes.subarray(0, 20).toString('ascii').startsWith('Kaydara FBX Binary')
      )
        throw new Error('Blender did not produce a binary FBX');
      await fs.copyFile(output, destination);
      if (validated.textureMode === 'external') {
        const textures = path.join(directory, textureDirectory);
        if (
          await fs.access(textures).then(
            () => true,
            () => false,
          )
        )
          await fs.cp(textures, path.join(path.dirname(destination), textureDirectory), {
            recursive: true,
          });
      }
    });
  }
  private async process<T>(operation: (directory: string) => Promise<T>): Promise<T> {
    if (this.running) throw new Error('A rig test or export is already running');
    this.running = true;
    const runtimeRoot = path.resolve(this.store.root, 'runtime', 'rig-tools');
    const directory = path.resolve(runtimeRoot, randomUUID());
    if (path.dirname(directory) !== runtimeRoot) {
      this.running = false;
      throw new Error('Invalid rig working directory');
    }
    try {
      await fs.mkdir(directory, { recursive: true });
      return await operation(directory);
    } finally {
      this.running = false;
      await fs.rm(directory, { recursive: true, force: true });
    }
  }
  private async blender(
    input: string,
    output: string,
    action: string,
    joint = '',
    optionsPath?: string,
  ) {
    const base = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Blender Foundation');
    const versions = ['Blender 4.5', 'Blender 5.1', 'Blender 4.4', 'Blender 4.3', 'Blender 4.2'];
    let executable: string | undefined;
    for (const version of versions) {
      const file = path.join(base, version, 'blender.exe');
      if (
        await fs.access(file).then(
          () => true,
          () => false,
        )
      ) {
        executable = file;
        break;
      }
    }
    if (!executable)
      throw new Error(
        'Install Blender 4.5 in its standard Windows folder for rig testing and FBX export.',
      );
    await new Promise<void>((resolve, reject) => {
      let tail = '';
      const child = spawn(
        executable!,
        [
          '--background',
          '--factory-startup',
          '--disable-autoexec',
          '--python-exit-code',
          '1',
          '--python',
          this.script,
          '--',
          action,
          input,
          output,
          joint,
          ...(optionsPath ? [optionsPath] : []),
        ],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      this.child = child;
      const accept = (chunk: Buffer) => {
        tail = (tail + chunk.toString()).slice(-4000);
      };
      child.stdout?.on('data', accept);
      child.stderr?.on('data', accept);
      const timeout = setTimeout(() => {
        child.kill();
        reject(new Error('Blender rig operation timed out'));
      }, 180_000);
      child.once('error', (error) => {
        clearTimeout(timeout);
        this.child = undefined;
        reject(error);
      });
      child.once('close', (code) => {
        clearTimeout(timeout);
        this.child = undefined;
        code === 0 ? resolve() : reject(new Error(`Blender rig operation failed: ${tail}`));
      });
    });
  }
}

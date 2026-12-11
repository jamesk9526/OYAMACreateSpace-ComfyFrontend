import { openFirstProject } from './project-helpers';
import { _electron as electron, expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

async function animatedRig(file: string) {
  const chunks = [
    Buffer.from(new Float32Array([-1, -0.5, 0, 1, -0.5, 0, 0, 0.5, 0]).buffer),
    Buffer.from(new Uint16Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]).buffer),
    Buffer.from(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]).buffer),
    Buffer.from(
      new Float32Array([
        1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0,
        1,
      ]).buffer,
    ),
    Buffer.from(new Float32Array([0, 1, 2]).buffer),
    Buffer.from(
      new Float32Array([0, 0, 0, 1, 0, 0, Math.sin(Math.PI / 4), Math.cos(Math.PI / 4), 0, 0, 0, 1])
        .buffer,
    ),
  ];
  let offset = 0;
  const bufferViews = chunks.map((chunk) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: chunk.length };
    offset += chunk.length;
    return view;
  });
  const data = Buffer.concat(chunks);
  const json = Buffer.from(
    JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0, 2] }],
      nodes: [{ name: 'root', children: [1] }, { name: 'test-joint' }, { mesh: 0, skin: 0 }],
      skins: [{ joints: [0, 1], inverseBindMatrices: 3, skeleton: 0 }],
      meshes: [
        { primitives: [{ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 }, material: 0 }] },
      ],
      materials: [
        {
          doubleSided: true,
          pbrMetallicRoughness: { baseColorFactor: [0.7, 1, 0.1, 1], metallicFactor: 0 },
        },
      ],
      buffers: [{ byteLength: data.length }],
      bufferViews,
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: 3,
          type: 'VEC3',
          min: [-1, -0.5, 0],
          max: [1, 0.5, 0],
        },
        { bufferView: 1, componentType: 5123, count: 3, type: 'VEC4' },
        { bufferView: 2, componentType: 5126, count: 3, type: 'VEC4' },
        { bufferView: 3, componentType: 5126, count: 2, type: 'MAT4' },
        { bufferView: 4, componentType: 5126, count: 3, type: 'SCALAR', min: [0], max: [2] },
        { bufferView: 5, componentType: 5126, count: 3, type: 'VEC4' },
      ],
      animations: [
        {
          name: 'Skinning test',
          samplers: [{ input: 4, output: 5, interpolation: 'LINEAR' }],
          channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } }],
        },
      ],
    }),
  );
  const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const header = Buffer.alloc(20),
    bin = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + padded.length + data.length, 8);
  header.writeUInt32LE(padded.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  bin.writeUInt32LE(data.length, 0);
  bin.writeUInt32LE(0x004e4942, 4);
  await fs.writeFile(file, Buffer.concat([header, padded, bin, data]));
}

test('rig inspection, animated deformation, rest reset, export and restart', async () => {
  test.setTimeout(180000);
  const directory = path.resolve('artifacts/e2e', `rig-preview-${Date.now()}`);
  await fs.mkdir(directory, { recursive: true });
  const file = path.join(directory, 'animated-rig.glb');
  await animatedRig(file);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  env.OYAMA_MOCK = '1';
  env.OYAMA_DATA_DIR = path.join(directory, 'data');
  delete env.ELECTRON_RUN_AS_NODE;
  let app = await electron.launch({ args: ['.'], env });
  try {
    let page = await app.firstWindow();
    await openFirstProject(page);
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, file);
    await page.getByRole('button', { name: 'Import rig source', exact: true }).click();
    await expect(page.locator('.model-preview-status')).toContainText('2 bones');
    await expect(page.getByRole('status').filter({ hasText: 'Rig ready' })).toContainText(
      '1 animation clips',
    );
    const canvas = page.locator('.model-viewport canvas');
    const rest = await canvas.screenshot();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => page.getByLabel('Animation time').inputValue()).not.toBe('0');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    expect(Buffer.compare(rest, await canvas.screenshot())).not.toBe(0);
    await page.getByRole('button', { name: 'Rest pose', exact: true }).click();
    await expect.poll(async () => Buffer.compare(rest, await canvas.screenshot())).toBe(0);
    const output = path.join(directory, 'export.glb');
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, output);
    await page.getByRole('button', { name: 'Export rigged GLB', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Rigged GLB exported' })).toBeVisible();
    expect(await fs.readFile(output)).toEqual(await fs.readFile(file));
    await expect(page.getByLabel('UE5 export height')).toHaveValue('180.544');
    await page.getByRole('switch', { name: 'Export animations' }).click();
    const fbx = path.join(directory, 'rig-only.fbx');
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, fbx);
    await page.getByRole('button', { name: 'Export FBX', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'UE5 FBX exported.' })).toBeVisible({
      timeout: 90000,
    });
    const report = path.join(directory, 'fbx-inspection.json');
    await promisify(execFile)(
      path.join(
        process.env.ProgramFiles || 'C:/Program Files',
        'Blender Foundation/Blender 4.5/blender.exe',
      ),
      [
        '--background',
        '--factory-startup',
        '--disable-autoexec',
        '--python-exit-code',
        '1',
        '--python',
        path.resolve('tests/fbx_inspect.py'),
        '--',
        fbx,
        report,
      ],
      { windowsHide: true, timeout: 90000 },
    );
    const inspected = JSON.parse(await fs.readFile(report, 'utf8'));
    expect(inspected).toMatchObject({ meshes: 1, bones: 2, actions: 0 });
    expect(inspected.heightCm).toBeCloseTo(180.544, 2);
    await page.getByLabel('UE5 export height').fill('195.25');
    await page.getByLabel('UE5 export height').blur();
    await page.getByLabel('FBX compatibility profile').selectOption('unity');
    await page.getByLabel('FBX animation bake rate').selectOption('60');
    await page.getByRole('switch', { name: 'Export animations' }).click();
    const unityFbx = path.join(directory, 'unity.fbx');
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, unityFbx);
    await page.getByRole('button', { name: 'Export FBX', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Unity FBX exported.' })).toBeVisible({
      timeout: 90000,
    });
    await promisify(execFile)(
      path.join(
        process.env.ProgramFiles || 'C:/Program Files',
        'Blender Foundation/Blender 4.5/blender.exe',
      ),
      [
        '--background',
        '--factory-startup',
        '--disable-autoexec',
        '--python-exit-code',
        '1',
        '--python',
        path.resolve('tests/fbx_inspect.py'),
        '--',
        unityFbx,
        report,
      ],
      { windowsHide: true, timeout: 90000 },
    );
    const unity = JSON.parse(await fs.readFile(report, 'utf8'));
    expect(unity).toMatchObject({ meshes: 1, bones: 2, fps: 60 });
    expect(unity.heightCm).toBeCloseTo(195.25, 2);
    expect(unity.actions).toBeGreaterThan(0);
    expect(unity.durations[0]).toBeCloseTo(2, 2);
    await page.getByLabel('FBX compatibility profile').selectOption('blender');
    await page.getByLabel('FBX mesh type').selectOption('static');
    const staticFbx = path.join(directory, 'static-from-rig.fbx');
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, staticFbx);
    await page.getByRole('button', { name: 'Export FBX', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Blender FBX exported.' })).toBeVisible(
      { timeout: 90000 },
    );
    await promisify(execFile)(
      path.join(
        process.env.ProgramFiles || 'C:/Program Files',
        'Blender Foundation/Blender 4.5/blender.exe',
      ),
      [
        '--background',
        '--factory-startup',
        '--disable-autoexec',
        '--python-exit-code',
        '1',
        '--python',
        path.resolve('tests/fbx_inspect.py'),
        '--',
        staticFbx,
        report,
      ],
      { windowsHide: true, timeout: 90000 },
    );
    const staticMesh = JSON.parse(await fs.readFile(report, 'utf8'));
    expect(staticMesh).toMatchObject({ meshes: 1, bones: 0, actions: 0 });
    expect(staticMesh.heightCm).toBeCloseTo(195.25, 2);
    expect(await fs.readFile(output)).toEqual(await fs.readFile(file));
    await page.evaluate(() => window.oyama.clearSkinTokensStatus());
    await app.close();
    app = await electron.launch({ args: ['.'], env });
    page = await app.firstWindow();
    await openFirstProject(page);
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await expect(page.locator('.model-preview-status')).toContainText('2 bones');
    await expect(page.getByLabel('Animation clip')).toContainText('Skinning test');
    await expect(page.getByLabel('UE5 export height')).toHaveValue('195.25');
    await expect(page.getByLabel('FBX compatibility profile')).toHaveValue('blender');
    await expect(page.getByLabel('FBX mesh type')).toHaveValue('static');
  } finally {
    await app.close();
  }
});

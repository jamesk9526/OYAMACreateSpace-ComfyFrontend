import { openFirstProject } from './project-helpers';
import { _electron as electron, expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ue5ExportOptionsSchema } from '../../shared/model-export';

test('static model FBX export, refinement, cancellation and persistent settings', async () => {
  test.setTimeout(180000);
  const directory = path.resolve('artifacts/e2e', `model-fbx-${Date.now()}`);
  await fs.mkdir(directory, { recursive: true });
  const source = path.join(directory, 'static-cube.glb');
  const positions = new Float32Array([
    -1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1,
  ]);
  const indices = new Uint16Array([
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2,
    6, 1, 6, 5,
  ]);
  const binary = Buffer.concat([Buffer.from(positions.buffer), Buffer.from(indices.buffer)]);
  const json = Buffer.from(
    JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      buffers: [{ byteLength: binary.length }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
        { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength },
      ],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: 8,
          type: 'VEC3',
          min: [-1, -1, -1],
          max: [1, 1, 1],
        },
        { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' },
      ],
    }),
  );
  const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const header = Buffer.alloc(20),
    binHeader = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + padded.length + binary.length, 8);
  header.writeUInt32LE(padded.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  binHeader.writeUInt32LE(binary.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  const original = Buffer.concat([header, padded, binHeader, binary]);
  await fs.writeFile(source, original);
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
    await expect(page.getByLabel('UE5 export height')).toHaveValue('180.544');
    await expect(page.getByRole('button', { name: 'Export FBX', exact: true })).toBeDisabled();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, source);
    await page.getByRole('button', { name: 'Import rig source', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export FBX', exact: true })).toBeEnabled();
    await app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async () => {
        throw new Error('Unexpected save dialog before compatibility validation');
      };
    });
    const incompatible = await page.evaluate(
      async (options) => {
        const data = await window.oyama.load();
        const asset = data.assets.find((a) => a.kind === 'model');
        if (!asset) throw new Error('Missing model');
        try {
          await window.oyama.exportModelFbx({
            assetId: asset.id,
            projectId: data.projects[0].id,
            options,
          });
          return '';
        } catch (error) {
          return String(error);
        }
      },
      ue5ExportOptionsSchema.parse({ meshType: 'skeletal' }),
    );
    expect(incompatible).toContain('weighted skeleton');
    const missingUv = await page.evaluate(
      async (options) => {
        const data = await window.oyama.load();
        const asset = data.assets.find((a) => a.kind === 'model');
        if (!asset) throw new Error('Missing model');
        try {
          await window.oyama.exportModelFbx({
            assetId: asset.id,
            projectId: data.projects[0].id,
            options,
          });
          return '';
        } catch (error) {
          return String(error);
        }
      },
      ue5ExportOptionsSchema.parse({ exportTangents: true }),
    );
    expect(missingUv).toContain('UV coordinates');
    await page.getByRole('button', { name: 'Source size', exact: true }).click();
    await expect(page.getByLabel('UE5 export height')).toHaveValue('0');
    await page.getByRole('button', { name: 'Mannequin height', exact: true }).click();
    await expect(page.getByLabel('UE5 export height')).toHaveValue('180.544');
    await page.getByLabel('UE5 export height').fill('180');
    await page.getByLabel('UE5 export height').blur();
    await page.getByLabel('UE5 static polygons to keep').fill('50');
    await page.getByLabel('UE5 static polygons to keep').blur();
    await page.getByRole('switch', { name: 'Recalculate export normals' }).click();
    const output = path.join(directory, 'refined-static.fbx');
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, output);
    await page.getByRole('button', { name: 'Export FBX', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'UE5 FBX exported.' })).toBeVisible({
      timeout: 90000,
    });
    expect((await fs.readFile(output)).subarray(0, 20).toString()).toContain('Kaydara FBX Binary');
    expect(await fs.readFile(source)).toEqual(original);
    await app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async () => ({ canceled: true, filePath: '' });
    });
    await page.getByRole('button', { name: 'Export FBX', exact: true }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'FBX export cancelled.' }),
    ).toBeVisible();
    for (const [width, height] of [
      [1440, 900],
      [1100, 760],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) => {
          BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]);
        },
        [width, height],
      );
      await page.screenshot({ path: path.join(directory, `ue5-${width}.png`) });
    }
    await app.close();
    app = await electron.launch({ args: ['.'], env });
    page = await app.firstWindow();
    await openFirstProject(page);
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await expect(page.getByLabel('UE5 export height')).toHaveValue('180');
    await expect(page.getByLabel('UE5 static polygons to keep')).toHaveValue('50');
    await expect(page.getByRole('switch', { name: 'Recalculate export normals' })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Export FBX', exact: true })).toBeEnabled();
  } finally {
    await app.close();
  }
});

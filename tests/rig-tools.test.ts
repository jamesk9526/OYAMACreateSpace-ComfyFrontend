import { expect, it } from 'vitest';
import { rigInfo } from '../electron/main/rig-tools';
import { rigTestSchema, rigExportSchema } from '../shared/rig-tools';
function glb(model: object) {
  const json = Buffer.from(JSON.stringify(model));
  const payload = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + payload.length, 8);
  header.writeUInt32LE(payload.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, payload]);
}
it('rejects unweighted skeletons and invalid joints before export or testing', () => {
  expect(() => rigInfo(glb({ skins: [{ joints: [0] }], nodes: [{}] }))).toThrow(
    'no vertex skinning',
  );
  expect(() => rigInfo(glb({ skins: [{ joints: [99] }], nodes: [{}] }))).toThrow(
    'Invalid skeleton',
  );
  const info = rigInfo(
    glb({
      skins: [{ joints: [0, 1] }],
      nodes: [{ name: 'root' }, { name: 'leg' }, { mesh: 0, skin: 0 }],
      meshes: [{ primitives: [{ attributes: { JOINTS_0: 0, WEIGHTS_0: 1 } }] }],
      animations: [{ name: 'walk' }],
    }),
  );
  expect(info.joints.map((joint) => joint.name)).toEqual(['root', 'leg']);
  expect(info.clips).toEqual(['walk']);
  expect(info.skinnedPrimitives).toBe(1);
});
it('accepts only managed IDs, supported exports and bounded joint indices', () => {
  const input = {
    assetId: '01707554-df36-4a51-8234-771127d10813',
    projectId: '129728e5-2495-4efa-913f-205f1ae37c5a',
  };
  expect(rigTestSchema.safeParse({ ...input, joint: -1 }).success).toBe(false);
  expect(rigTestSchema.safeParse({ ...input, joint: 4096 }).success).toBe(false);
  expect(rigExportSchema.safeParse({ ...input, format: 'exe' }).success).toBe(false);
  expect(
    rigExportSchema.safeParse({ ...input, assetId: '../model.glb', format: 'fbx' }).success,
  ).toBe(false);
});

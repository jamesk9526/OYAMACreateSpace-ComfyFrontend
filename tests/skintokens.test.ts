import { describe, expect, it } from 'vitest';
import { inspectEmbeddedModel, inspectRig, wslPath } from '../electron/main/skintokens';
import { skinTokensRigSchema } from '../shared/skintokens';
function glb(json: object) {
  const bytes = Buffer.from(JSON.stringify(json));
  const payload = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4, 32)]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + payload.length, 8);
  header.writeUInt32LE(payload.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, payload]);
}
describe('standalone SkinTokens boundary', () => {
  it('converts drive paths without invoking a shell', () => {
    expect(wslPath('C:\\Users\\A name\\mesh.glb')).toBe('/mnt/c/Users/A name/mesh.glb');
    expect(() => wslPath('\\\\server\\share\\file.glb')).toThrow('local Windows drive');
  });
  it('requires managed IDs and a bounded GPU selector', () => {
    const input = {
      assetId: '01707554-df36-4a51-8234-771127d10813',
      projectId: '129728e5-2495-4efa-913f-205f1ae37c5a',
    };
    expect(skinTokensRigSchema.parse(input).gpu).toBe(0);
    expect(skinTokensRigSchema.safeParse({ ...input, gpu: -1 }).success).toBe(false);
    expect(skinTokensRigSchema.safeParse({ ...input, assetId: '../../mesh.glb' }).success).toBe(
      false,
    );
  });
  it('rejects missing skinning and external texture references before importing outputs', () => {
    expect(() => inspectEmbeddedModel(glb({ meshes: [{}] }))).not.toThrow();
    expect(() =>
      inspectEmbeddedModel(glb({ buffers: [{ uri: 'https://example.com/private.bin' }] })),
    ).toThrow('embed');
    expect(() => inspectRig(glb({ skins: [{ joints: [0] }] }))).not.toThrow();
    expect(() => inspectRig(glb({ meshes: [{}] }))).toThrow('without a skeleton');
    expect(() => inspectRig(glb({ meshes: [{}] }), 'input')).toThrow(
      'Turn off Skin existing skeleton to generate new bones',
    );
    expect(() =>
      inspectRig(glb({ skins: [{ joints: [0] }], images: [{ uri: 'texture.png' }] })),
    ).toThrow('embed');
    const invalid = glb({ skins: [{ joints: [0] }] });
    invalid.writeUInt32LE(99999, 12);
    expect(() => inspectRig(invalid)).toThrow('JSON length');
  });
});

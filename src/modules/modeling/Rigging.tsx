import { useEffect, useState } from 'react';
import type { RigInfo } from '../../../shared/rig-tools';
import { Animation } from './Animation';
import { useSkinTokensStatus } from '../../components/SkinTokensSetup';
import { Field, Section, Toggle } from '../../components/ui';
import {
  draftKey,
  patchDraft,
  refreshLibrary,
  useDrafts,
  useLibrary,
  useShell,
} from '../../stores';
export function Rigging() {
  const projectId = useShell((state) => state.projectId);
  const values = useDrafts((state) => state.drafts[draftKey(projectId, 'modeling')]?.values);
  const assets = useLibrary((state) => state.assets).filter(
    (asset) =>
      asset.kind === 'model' &&
      !asset.missing &&
      (!asset.projectId || asset.projectId === projectId),
  );
  const { status } = useSkinTokensStatus();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [info, setInfo] = useState<RigInfo | null>(null);
  const [inspection, setInspection] = useState('');
  const [joint, setJoint] = useState(0);
  const [operation, setOperation] = useState('');
  const source = typeof values?.rigSource === 'string' ? values.rigSource : '';
  const gpu = Number(values?.rigGpu ?? 0);
  const useSkeleton = values?.rigUseSkeleton === true;
  const postprocess = values?.rigPostprocess === true;
  const busy = pending || ['rigging', 'installing', 'checking'].includes(status?.phase || '');
  useEffect(() => {
    let stopped = false;
    setInfo(null);
    setInspection('');
    setJoint(0);
    setOperation('');
    if (source && projectId)
      void window.oyama
        .inspectModelRig({ assetId: source, projectId })
        .then((result) => {
          if (!stopped) {
            setInfo(result);
            setJoint(result.joints.length > 1 ? 1 : 0);
          }
        })
        .catch((failure) => {
          if (!stopped) setInspection(String(failure));
        });
    return () => {
      stopped = true;
    };
  }, [source, projectId]);
  async function testRig() {
    if (!projectId) return;
    setPending(true);
    setError('');
    setOperation('Creating a 2-second joint motion test…');
    try {
      const asset = await window.oyama.createRigTest({ assetId: source, projectId, joint });
      await refreshLibrary();
      patchDraft({ rigSource: asset.id }, 'modeling', projectId);
      if (useShell.getState().projectId === projectId)
        useShell.setState({ selectedAsset: asset.id });
      setOperation('Joint test saved. Press Play in the viewer to inspect deformation.');
    } catch (failure) {
      setError(String(failure));
      setOperation('');
    } finally {
      setPending(false);
    }
  }
  async function exportRig(format: 'glb' | 'fbx') {
    if (!projectId) return;
    setPending(true);
    setError('');
    setOperation('');
    try {
      const saved = await window.oyama.exportRiggedModel({ assetId: source, projectId, format });
      if (saved)
        setOperation(
          `Rigged ${format.toUpperCase()} exported${info?.clips.length ? ' with animation' : ''}.`,
        );
    } catch (failure) {
      setError(String(failure));
    } finally {
      setPending(false);
    }
  }
  async function run() {
    if (!projectId) return;
    setPending(true);
    setError('');
    try {
      await window.oyama.rigSkinTokens({
        projectId,
        assetId: source,
        gpu,
        useSkeleton,
        postprocess,
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <Section title="Rigging · SkinTokens">
        <Field label="Rig source">
          <select
            aria-label="Rig source"
            className="control"
            value={source}
            disabled={busy}
            onChange={(event) => {
              patchDraft({ rigSource: event.target.value || null }, 'modeling');
              useShell.setState({ selectedAsset: event.target.value || null });
            }}
          >
            <option value="">Choose a model</option>
            {assets.map((asset) => (
              <option key={asset.id} value={asset.id}>
                {asset.name}
              </option>
            ))}
          </select>
        </Field>
        <button
          className="smallbtn"
          disabled={busy}
          onClick={() =>
            void window.oyama
              .importMedia({ projectId })
              .then(async (imported) => {
                await refreshLibrary();
                const model = imported.find((asset) => asset.kind === 'model');
                if (model) {
                  patchDraft({ rigSource: model.id }, 'modeling', projectId);
                  if (useShell.getState().projectId === projectId)
                    useShell.setState({ selectedAsset: model.id });
                }
              })
              .catch((failure) => setError(String(failure)))
          }
        >
          Import rig source
        </button>
        <Field label="Rigging GPU">
          <select
            aria-label="Rigging GPU"
            className="control"
            value={gpu}
            onChange={(event) => patchDraft({ rigGpu: Number(event.target.value) }, 'modeling')}
          >
            {!status?.devices.length && (
              <option value={0}>GPU 0 · check runtime in Settings</option>
            )}
            {status?.devices.map((device) => (
              <option key={device.index} value={device.index}>
                {device.index} · {device.name}
              </option>
            ))}
          </select>
        </Field>
        <Toggle
          label="Skin existing skeleton"
          checked={useSkeleton}
          onChange={(value) => patchDraft({ rigUseSkeleton: value }, 'modeling')}
        />
        <Toggle
          label="Voxel skin cleanup"
          checked={postprocess}
          onChange={(value) => patchDraft({ rigPostprocess: value }, 'modeling')}
        />
        <p className="muted">
          Preserves source textures and scale. Install / check SkinTokens in Settings first.
        </p>
        <button
          className="smallbtn"
          disabled={pending || !source || status?.phase !== 'ready'}
          onClick={() => void run()}
        >
          Rig model · SkinTokens
        </button>
        {status?.phase === 'rigging' && (
          <button
            className="smallbtn"
            onClick={() =>
              void window.oyama.cancelSkinTokens().catch((failure) => setError(String(failure)))
            }
          >
            Cancel rigging
          </button>
        )}
        <p role="status" className={error ? 'validation' : 'muted'}>
          {error || status?.message}
        </p>
        {status?.outputAssetId &&
          assets.some(
            (asset) => asset.id === status.outputAssetId && asset.projectId === projectId,
          ) && (
            <button
              className="smallbtn"
              onClick={() => {
                patchDraft({ rigSource: status.outputAssetId! }, 'modeling');
                useShell.setState({ selectedAsset: status.outputAssetId! });
              }}
            >
              View rigged model
            </button>
          )}
        {status && !['missing', 'checking', 'installing', 'rigging'].includes(status.phase) && (
          <button
            className="smallbtn"
            disabled={busy}
            onClick={() => {
              setError('');
              void window.oyama
                .clearSkinTokensStatus()
                .catch((failure) => setError(String(failure)));
            }}
          >
            Clear completed status
          </button>
        )}
        {info ? (
          <>
            <p className="muted" role="status">
              Rig ready · {info.joints.length} joints · {info.skinnedPrimitives} skinned meshes ·{' '}
              {info.clips.length} animation clips
            </p>
            <Field label="Test joint">
              <select
                className="control"
                aria-label="Test joint"
                value={joint}
                disabled={busy}
                onChange={(event) => setJoint(Number(event.target.value))}
              >
                {info.joints.map((item, index) => (
                  <option key={item.node} value={index}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="rig-actions">
              <button className="smallbtn" disabled={busy} onClick={() => void testRig()}>
                Create joint test
              </button>
              <button className="smallbtn" disabled={busy} onClick={() => void exportRig('glb')}>
                Export rigged GLB
              </button>
            </div>
            <p className="muted">
              Joint test swings one bone ±15° to check weights; it saves a separate model. Import
              FBX as a Skeletal Mesh with Import Animations in UE5. Review PBR / vertex-color
              materials; Manny / Quinn needs IK retargeting.
            </p>
          </>
        ) : (
          source && <p className="muted">{inspection || 'Inspecting skeleton…'}</p>
        )}
        {!!operation && (
          <p className="muted" role="status">
            {operation}
          </p>
        )}
        <p className="muted">
          Rig tests are procedural. AI animation controls are below; automatic Unreal IK retargeting
          remains pending.
        </p>
      </Section>
      <Animation info={info} />
    </>
  );
}

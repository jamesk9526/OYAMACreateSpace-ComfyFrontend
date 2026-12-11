import { useState } from 'react';
import type { RigInfo } from '../../../shared/rig-tools';
import { motionActions, motionPrompt, type MotionRequest } from '../../../shared/animation';
import { useMotionStatus } from '../../components/MotionSetup';
import { Field, Section, Toggle } from '../../components/ui';
import { draftKey, patchDraft, useDrafts, useLibrary, useShell } from '../../stores';
export function Animation({ info }: { info: RigInfo | null }) {
  const projectId = useShell((state) => state.projectId);
  const values = useDrafts((state) => state.drafts[draftKey(projectId, 'modeling')]?.values);
  const { status, setStatus } = useMotionStatus();
  const assets = useLibrary((state) => state.assets);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const action = (values?.motionAction || 'Walk') as MotionRequest['action'];
  const body = (values?.motionBodyType || 'mixamo') as MotionRequest['bodyType'];
  const prompt = String(values?.motionPrompt ?? motionPrompt(action, body));
  const source = typeof values?.rigSource === 'string' ? values.rigSource : '';
  const busy = pending || ['installing', 'checking', 'generating'].includes(status?.phase || '');
  const supported =
    !!info && info.joints.length >= 5 && info.joints.length <= (status?.maxJoints || 71);
  async function generate() {
    if (!projectId) return;
    setPending(true);
    setError('');
    try {
      const jointLabels: Record<string, string> = {};
      for (const line of String(values?.motionJointLabels || '')
        .split('\n')
        .filter((line) => line.trim())) {
        const separator = line.indexOf('=');
        if (separator < 1 || !line.slice(separator + 1).trim())
          throw new Error('Joint labels use bone_name=anatomical name, one per line.');
        jointLabels[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
      }
      setStatus(
        await window.oyama.generateMotion({
          assetId: source,
          projectId,
          action,
          bodyType: body,
          prompt,
          gpu: Number(values?.motionGpu ?? 0),
          seed: Number(values?.motionSeed ?? 42),
          guidance: Number(values?.motionGuidance ?? 3),
          inPlace: values?.motionInPlace !== false,
          loop: values?.motionLoop !== false,
          reconstruction: (values?.motionReconstruction ??
            'human-ik') as MotionRequest['reconstruction'],
          autoAnatomy: values?.motionAutoAnatomy !== false,
          smoothSkinWeights: values?.motionSmoothSkinWeights === true,
          jointLabels,
        }),
      );
    } catch (failure) {
      setError(String(failure));
    } finally {
      setPending(false);
    }
  }
  return (
    <Section title="AI animation · UniMate">
      <Field label="Action">
        <select
          className="control"
          aria-label="Animation action"
          value={action}
          disabled={busy}
          onChange={(event) => {
            const selected = event.target.value as MotionRequest['action'];
            patchDraft(
              {
                motionAction: selected,
                motionPrompt: motionPrompt(selected, body),
                motionLoop: ['Walk', 'Run', 'Idle', 'Dance', 'Swim', 'Fly'].includes(selected),
              },
              'modeling',
            );
          }}
        >
          {motionActions.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </Field>
      <Field label="Rig type">
        <select
          className="control"
          aria-label="Animation rig type"
          value={body}
          disabled={busy}
          onChange={(event) => {
            const next = event.target.value;
            patchDraft(
              {
                motionBodyType: next,
                ...(prompt === motionPrompt(action, body)
                  ? { motionPrompt: motionPrompt(action, next) }
                  : {}),
              },
              'modeling',
            );
          }}
        >
          <option value="mixamo">Human / biped</option>
          <option value="truebones">Animal / quadruped</option>
          <option value="objaverse">Other articulated asset</option>
        </select>
      </Field>
      <Field label="Motion prompt">
        <textarea
          className="control"
          aria-label="Motion prompt"
          rows={3}
          value={prompt}
          maxLength={1000}
          disabled={busy}
          onChange={(event) => patchDraft({ motionPrompt: event.target.value }, 'modeling')}
        />
      </Field>
      <Toggle
        label="In-place motion"
        checked={values?.motionInPlace !== false}
        onChange={(value) => patchDraft({ motionInPlace: value }, 'modeling')}
      />
      <Toggle
        label="Blend loop seam"
        checked={values?.motionLoop !== false}
        onChange={(value) => patchDraft({ motionLoop: value }, 'modeling')}
      />
      <details>
        <summary>Animation settings</summary>
        <Field label="Motion reconstruction">
          <select
            className="control"
            aria-label="Motion reconstruction"
            value={String(values?.motionReconstruction ?? 'human-ik')}
            disabled={busy}
            onChange={(event) =>
              patchDraft({ motionReconstruction: event.target.value }, 'modeling')
            }
          >
            <option value="human-ik">Human IK · knee / foot constraints</option>
            <option value="ik">Position IK · fit predicted joint paths</option>
            <option value="fk">Rotation FK · direct bone rotations</option>
          </select>
        </Field>
        <Toggle
          label="Human anatomy guidance"
          checked={values?.motionAutoAnatomy !== false}
          onChange={(value) => patchDraft({ motionAutoAnatomy: value }, 'modeling')}
        />
        <Toggle
          label="Smooth skin weights"
          checked={values?.motionSmoothSkinWeights === true}
          onChange={(value) => patchDraft({ motionSmoothSkinWeights: value }, 'modeling')}
        />
        <p className="muted">
          Smooth abrupt weight changes on the saved animation copy. Original rig retained.
        </p>
        <p className="muted">
          Human rigs only: infer labels from a recognized rest skeleton. Manual labels override
          inferred names. Human IK constrains recognized human Walk/Run knees, leg reach and foot
          pitch; other rigs/actions use position IK. Foot locking remains unavailable.
        </p>
        <Field label="Animation GPU">
          <select
            className="control"
            aria-label="Animation GPU"
            value={Number(values?.motionGpu ?? 0)}
            disabled={busy}
            onChange={(event) => patchDraft({ motionGpu: Number(event.target.value) }, 'modeling')}
          >
            {!status?.devices.length && (
              <option value={0}>GPU 0 · check UniMate in Settings</option>
            )}
            {status?.devices.map((device) => (
              <option key={device.index} value={device.index}>
                {device.index} · {device.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Motion seed">
          <input
            className="control"
            aria-label="Motion seed"
            type="number"
            min={0}
            max={2147483647}
            value={Number(values?.motionSeed ?? 42)}
            onChange={(event) => patchDraft({ motionSeed: Number(event.target.value) }, 'modeling')}
          />
        </Field>
        <Field label="Prompt guidance">
          <input
            className="control"
            aria-label="Motion guidance"
            type="number"
            min={1}
            max={10}
            step={0.1}
            value={Number(values?.motionGuidance ?? 3)}
            onChange={(event) =>
              patchDraft({ motionGuidance: Number(event.target.value) }, 'modeling')
            }
          />
        </Field>
        <Field label="Joint labels (optional)">
          <textarea
            className="control"
            aria-label="Motion joint labels"
            rows={3}
            maxLength={8000}
            value={String(values?.motionJointLabels || '')}
            placeholder={'bone_0=hips\nbone_1=spine'}
            onChange={(event) => patchDraft({ motionJointLabels: event.target.value }, 'modeling')}
          />
        </Field>
        <p className="muted">
          Labels guide the AI without renaming your skeleton. Use anatomical names for generic
          SkinTokens bones. Loop blending does not guarantee foot contact.
        </p>
      </details>
      <p className="muted">
        Uses Rig source above. Experimental 2-second clip · saves a separate rigged GLB. Install /
        check UniMate in Settings first.
      </p>
      {!!info && !supported && (
        <p className="validation">
          This checkpoint needs 5–{status?.maxJoints || 71} joints; source has {info.joints.length}.
        </p>
      )}
      <button
        className="smallbtn"
        disabled={
          busy || !supported || !source || status?.phase !== 'ready' || prompt.trim().length < 3
        }
        onClick={() => void generate()}
      >
        Generate AI animation
      </button>
      {status?.phase === 'generating' && (
        <button
          className="smallbtn"
          onClick={() =>
            void window.oyama.cancelMotion().catch((failure) => setError(String(failure)))
          }
        >
          Cancel animation
        </button>
      )}
      <p role="status" className={error || status?.phase === 'error' ? 'validation' : 'muted'}>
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
            View AI animation
          </button>
        )}
      {status && ['ready', 'error', 'cancelled'].includes(status.phase) && (
        <button
          className="smallbtn"
          disabled={busy}
          onClick={() =>
            void window.oyama
              .clearMotionStatus()
              .then(setStatus)
              .catch((failure) => setError(String(failure)))
          }
        >
          Clear animation status
        </button>
      )}
      {!!status?.log.length && (
        <details>
          <summary>Animation log</summary>
          <pre className="runtime-log">{status.log.join('\n')}</pre>
        </details>
      )}
    </Section>
  );
}

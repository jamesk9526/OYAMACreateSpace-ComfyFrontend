import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Field, Modal } from '../../components/ui';
import {
  draftKey,
  guarded,
  patchDraft,
  refreshLibrary,
  useDrafts,
  useJobs,
  useLibrary,
  useSettings,
  useShell,
} from '../../stores';
import { modelingDefaults, type ModelingSettings } from './definition';
import {
  modelTurnaroundSettings,
  modelViewInputs,
  modelViewRoles,
  modelingSourcePatch,
} from './turnaround';
import { ltxAvailability } from '../ltx/definition';
import type { MediaProbe } from '../../../shared/domain';

export function Turnaround({
  onClose,
  onRender,
  renderDisabled,
  submitting,
  modelStatus,
  renderSettings,
}: {
  onClose(): void;
  onRender(): Promise<void>;
  renderDisabled: boolean;
  submitting: boolean;
  modelStatus: string;
  renderSettings: ReactNode;
}) {
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    heading.current?.focus();
    if (body.current) body.current.scrollTop = 0;
  }, [step]);
  const steps = ['Source image', 'Turntable', 'Review views', 'Render model'];
  const projectId = useShell((s) => s.projectId);
  const values = useDrafts((s) => s.drafts[draftKey(projectId, 'modeling')]?.values);
  const s = { ...modelingDefaults, ...values } as ModelingSettings;
  const assets = useLibrary((s) => s.assets),
    jobs = useJobs((s) => s.jobs);
  const readiness = useSettings((s) => s.readiness);
  const [busy, setBusy] = useState(false),
    [frame, setFrame] = useState(0);
  const [role, setRole] = useState<(typeof modelViewRoles)[number]>('left');
  const [probe, setProbe] = useState<MediaProbe | null>(null);
  const player = useRef<HTMLVideoElement>(null);
  const available = assets.filter((a) => !a.missing && (!a.projectId || a.projectId === projectId));
  const source = available.find((a) => a.id === s.sourceImage && a.kind === 'image');
  const turns = jobs.filter(
    (j) =>
      j.projectId === projectId &&
      j.moduleId === 'ltx' &&
      j.snapshot.mode === 'turnaround' &&
      j.snapshot.firstFrame === s.sourceImage,
  );
  const videos = available.filter(
    (a) =>
      a.kind === 'video' && turns.some((j) => j.status === 'complete' && j.assetIds.includes(a.id)),
  );
  const video = videos.find((a) => a.id === s.turnaroundVideo) || videos[0];
  const candidates = available
    .filter(
      (a) =>
        a.kind === 'image' && a.parentAssetId === video?.id && a.derivation?.operation === 'frame',
    )
    .sort((a, b) => (a.derivation?.start || 0) - (b.derivation?.start || 0));
  const active = turns.find((j) =>
    ['preparing', 'submitting', 'queued', 'running', 'recovering', 'unknown'].includes(j.status),
  );
  const availability = ltxAvailability(readiness, 'quality');
  const fps = probe?.video?.fps || 24;
  const frameCount =
    probe?.video?.frames || Math.floor((probe?.video?.duration || probe?.duration || 0) * fps);
  useEffect(() => {
    let disposed = false;
    setProbe(null);
    setFrame(0);
    if (video)
      void guarded(async () => {
        const metadata = video.media || (await window.oyama.probeAsset(video.id));
        if (!disposed) setProbe(metadata);
      });
    return () => {
      disposed = true;
    };
  }, [video?.id]);
  const assign = (id: string | null, target = role) => {
    patchDraft({ viewImages: { ...s.viewImages, [target]: id } }, 'modeling');
  };
  let viewError = '';
  try {
    const views = modelViewInputs({ ...s, modelInput: 'multiview' });
    if (
      Object.values(views).some(
        (id) => id && !available.some((a) => a.id === id && a.kind === 'image'),
      )
    )
      throw new Error('A selected view is missing. Choose an available image.');
  } catch (error) {
    viewError = (error as Error).message;
  }
  const start = async () => {
    setBusy(true);
    try {
      await guarded(async () => {
        const job = await window.oyama.generate({
          projectId,
          moduleId: 'ltx',
          values: modelTurnaroundSettings(s),
        });
        useJobs.setState((state) => ({
          jobs: [job, ...state.jobs.filter((j) => j.id !== job.id)],
        }));
        patchDraft({ turnaroundVideo: null }, 'modeling', projectId);
      });
    } finally {
      setBusy(false);
    }
  };
  const canContinue =
    step === 0 ? Boolean(source) : step === 1 ? Boolean(video) && !busy && !active : !viewError;
  return (
    <Modal
      open
      onClose={onClose}
      title="Multiview turntable"
      className="turnaround-modal"
      description="Choose a source, create a turntable, review your views and render a textured 3D model."
    >
      <ol className="turnaround-steps" aria-label="Turntable steps">
        {steps.map((label, index) => (
          <li key={label} aria-current={step === index ? 'step' : undefined}>
            <span>{index + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      <div className="turnaround-body" ref={body}>
        <h3 tabIndex={-1} ref={heading}>
          {steps[step]}
        </h3>
        {step === 0 && (
          <>
            <p className="muted">
              Choose a sharp, fully visible subject with a plain background. Changing the source
              clears previous view selections.
            </p>
            <Field label="Turntable source image">
              <select
                className="control"
                aria-label="Turntable source image"
                value={s.sourceImage || ''}
                onChange={(e) => patchDraft(modelingSourcePatch(e.target.value), 'modeling')}
              >
                <option value="">Choose an image...</option>
                {available
                  .filter((a) => a.kind === 'image')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </Field>
            <button
              className="smallbtn"
              disabled={busy}
              onClick={() =>
                void guarded(async () => {
                  setBusy(true);
                  try {
                    const imported = await window.oyama.importMedia({ projectId });
                    await refreshLibrary();
                    const image = imported.find((a) => a.kind === 'image');
                    if (image) patchDraft(modelingSourcePatch(image.id), 'modeling', projectId);
                  } finally {
                    setBusy(false);
                  }
                })
              }
            >
              Import source image
            </button>
            {source && (
              <img className="turnaround-source" src={source.url} alt="Turnaround source" />
            )}
            {!source && (
              <p className="muted" role="status">
                Select or import a source image to continue.
              </p>
            )}
          </>
        )}
        {step === 1 && (
          <>
            <p className="muted">
              Set the turntable quality, then generate the video and candidate frames. Wait for
              completion before continuing, or use images you already have.
            </p>
            <button
              className="smallbtn"
              disabled={busy || Boolean(active)}
              onClick={() => setStep(2)}
            >
              Use existing views
            </button>
            <p className="muted">
              Uses the selected source image. LTX quality video → full-resolution PNG candidates →
              reviewed views → Pixal3D.
            </p>
            {source && (
              <img className="turnaround-source" src={source.url} alt="Turnaround source" />
            )}
            <div className="split">
              <Field label="Turnaround resolution">
                <select
                  className="control"
                  aria-label="Turnaround resolution"
                  value={s.turnaroundSize}
                  onChange={(e) =>
                    patchDraft({ turnaroundSize: Number(e.target.value) }, 'modeling')
                  }
                >
                  {[768, 1024, 1536].map((n) => (
                    <option key={n} value={n}>
                      {n} × {n}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Turnaround seconds">
                <input
                  className="control"
                  aria-label="Turnaround seconds"
                  type="number"
                  min={4}
                  max={15}
                  value={s.turnaroundDuration}
                  onChange={(e) =>
                    patchDraft({ turnaroundDuration: Number(e.target.value) }, 'modeling')
                  }
                />
              </Field>
            </div>
            <Field label="Turnaround orbit">
              <select
                className="control"
                aria-label="Turnaround orbit"
                value={s.turnaroundDirection}
                onChange={(e) => patchDraft({ turnaroundDirection: e.target.value }, 'modeling')}
              >
                <option value="clockwise">Clockwise</option>
                <option value="counterclockwise">Counterclockwise</option>
              </select>
            </Field>
            <Field label="Automatic candidate frames">
              <input
                className="control"
                aria-label="Automatic candidate frames"
                type="number"
                min={4}
                max={24}
                value={s.turnaroundSamples}
                onChange={(e) =>
                  patchDraft({ turnaroundSamples: Number(e.target.value) }, 'modeling')
                }
              />
            </Field>
            <button
              className="smallbtn"
              disabled={!source || !availability.ready || busy || Boolean(active)}
              onClick={() => void start()}
            >
              Generate turnaround & frames
            </button>
            <p className="muted" role="status">
              {active
                ? `${active.status} · ${active.message}`
                : turns[0]?.status === 'error'
                  ? turns[0].message
                  : availability.message}
            </p>
          </>
        )}
        {step === 2 && (
          <>
            <p className="muted">
              Review the actual angles and assign distinct images. Front defaults to your source.
              Left and right refer to the subject.
            </p>
            {video && (
              <>
                <Field label="Turnaround video">
                  <select
                    className="control"
                    aria-label="Turnaround video"
                    value={video.id}
                    onChange={(e) => patchDraft({ turnaroundVideo: e.target.value }, 'modeling')}
                  >
                    {videos.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <video
                  ref={player}
                  className="turnaround-video"
                  key={video.id}
                  src={video.url}
                  controls
                  preload="metadata"
                  onSeeked={(e) =>
                    setFrame(
                      Math.min(
                        Math.max(0, frameCount - 1),
                        Math.round(e.currentTarget.currentTime * fps),
                      ),
                    )
                  }
                />
                <Field label="Manual frame index">
                  <input
                    className="control"
                    aria-label="Manual frame index"
                    type="number"
                    min={0}
                    max={Math.max(0, frameCount - 1)}
                    value={frame}
                    onChange={(e) => {
                      const next = Math.min(
                        Math.max(0, frameCount - 1),
                        Math.max(0, Math.floor(Number(e.target.value))),
                      );
                      setFrame(next);
                      if (player.current) player.current.currentTime = next / fps;
                    }}
                  />
                </Field>
                <button
                  className="smallbtn"
                  disabled={busy || !frameCount}
                  onClick={() =>
                    void guarded(async () => {
                      setBusy(true);
                      try {
                        await window.oyama.extractFrame({
                          assetId: video.id,
                          seconds: frame / fps,
                          frame,
                        });
                        await refreshLibrary();
                      } finally {
                        setBusy(false);
                      }
                    })
                  }
                >
                  Extract selected frame
                </button>
                <Field label="Assign candidate to">
                  <select
                    className="control"
                    aria-label="Assign candidate to"
                    value={role}
                    onChange={(e) => setRole(e.target.value as typeof role)}
                  >
                    {modelViewRoles.map((r) => (
                      <option key={r} value={r}>
                        {r[0].toUpperCase() + r.slice(1)}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="turnaround-frames" aria-label="Turnaround candidates">
                  {candidates.map((a) => (
                    <button
                      key={a.id}
                      className="turnaround-frame"
                      aria-label={`Assign frame at ${(a.derivation?.start || 0).toFixed(2)} seconds to ${role}`}
                      aria-pressed={s.viewImages[role] === a.id}
                      onClick={() => assign(a.id)}
                    >
                      <img
                        src={a.url}
                        alt={`Candidate ${(a.derivation?.start || 0).toFixed(2)}s`}
                      />
                      <span>{(a.derivation?.start || 0).toFixed(2)}s</span>
                      <span>
                        {modelViewRoles.filter((r) => s.viewImages[r] === a.id).join(', ')}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="muted">
                  {candidates.length} candidates. Review pose, proportions and actual angle; LTX can
                  invent or deform hidden geometry.
                </p>
              </>
            )}
            <div className="turnaround-frames" aria-label="Selected model views">
              {modelViewRoles.map((r) => {
                const image = available.find(
                  (a) => a.id === (s.viewImages[r] || (r === 'front' ? s.sourceImage : null)),
                );
                return image ? (
                  <div className="turnaround-frame" key={r}>
                    <img src={image.url} alt={`${r} selected model view`} />
                    <span>{r}</span>
                  </div>
                ) : null;
              })}
            </div>
            {modelViewRoles.map((r) => (
              <Field key={r} label={`${r[0].toUpperCase() + r.slice(1)} model view`}>
                <select
                  className="control"
                  aria-label={`${r} model view`}
                  value={s.viewImages[r] || ''}
                  onChange={(e) => assign(e.target.value || null, r)}
                >
                  <option value="">{r === 'front' ? 'Use source image' : 'Not selected'}</option>
                  {available
                    .filter((a) => a.kind === 'image')
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </Field>
            ))}
            <p className="muted">
              Front plus at least one distinct side/back image. Left/right refer to the subject.
              Continue after reviewing your selections.
            </p>
            {viewError && (
              <p className="muted" role="status">
                {viewError}
              </p>
            )}
          </>
        )}
        {step === 3 && (
          <>
            <p className="muted">
              Render a textured GLB from your reviewed views. Check the mesh and texture budgets
              below before submitting.
            </p>
            <div className="turnaround-frames" aria-label="Render model views">
              {modelViewRoles.map((r) => {
                const image = available.find(
                  (a) => a.id === (s.viewImages[r] || (r === 'front' ? s.sourceImage : null)),
                );
                return image ? (
                  <div className="turnaround-frame" key={r}>
                    <img src={image.url} alt={`${r} render model view`} />
                    <span>{r}</span>
                  </div>
                ) : null;
              })}
            </div>
            {renderSettings}
          </>
        )}
      </div>
      {step === 3 && (
        <p className="muted turnaround-status" role="status">
          {viewError || modelStatus}
        </p>
      )}
      <div className="turnaround-actions">
        <span className="muted" role="status">
          Step {step + 1} of {steps.length}
          {submitting ? ' ... Submitting model...' : ''}
        </span>
        <button className="smallbtn" onClick={onClose}>
          Save & close
        </button>
        <button
          className="smallbtn"
          disabled={step === 0 || submitting}
          onClick={() => setStep(step - 1)}
        >
          Back
        </button>
        {step < 3 ? (
          <button
            className="generate"
            disabled={!canContinue || busy}
            onClick={() => {
              if (step === 2) patchDraft({ modelInput: 'multiview' }, 'modeling');
              setStep(step + 1);
            }}
          >
            Next
          </button>
        ) : (
          <button
            className="generate"
            disabled={renderDisabled || Boolean(viewError)}
            onClick={() => void onRender()}
          >
            {submitting ? 'Submitting...' : 'Render model'}
          </button>
        )}
      </div>
    </Modal>
  );
}

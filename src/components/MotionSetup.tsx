import { useEffect, useState } from 'react';
import type { MotionStatus } from '../../shared/animation';
import { Section } from './ui';
export function useMotionStatus() {
  const [status, setStatus] = useState<MotionStatus>();
  const [error, setError] = useState('');
  useEffect(() => {
    let stopped = false;
    const poll = () =>
      void window.oyama
        .motionStatus()
        .then((value) => {
          if (!stopped) setStatus(value);
        })
        .catch((failure) => {
          if (!stopped) setError(String(failure));
        });
    poll();
    const timer = setInterval(poll, 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);
  return { status, setStatus, error, setError };
}
export function MotionSetup() {
  const { status, setStatus, error, setError } = useMotionStatus();
  const [pending, setPending] = useState(false);
  const busy = pending || ['installing', 'checking', 'generating'].includes(status?.phase || '');
  async function start(action: 'setup' | 'check' | 'cancel') {
    setPending(true);
    setError('');
    try {
      if (action === 'cancel') await window.oyama.cancelMotion();
      else
        setStatus(
          await (action === 'setup' ? window.oyama.setupMotion(0) : window.oyama.checkMotion(0)),
        );
    } catch (failure) {
      setError(String(failure));
    } finally {
      setPending(false);
    }
  }
  return (
    <Section title="UniMate · local AI animation">
      <p className="muted">
        Experimental text-to-motion for rigged humans, animals and other articulated assets. Runs
        outside ComfyUI in isolated Ubuntu / WSL. Auto setup downloads the pinned motion model, T5
        text encoder and Python / CUDA / Blender environment (several GB).
      </p>
      <p className="muted">
        Requires existing Ubuntu WSL and NVIDIA CUDA access. Produces short 2-second clips; supports
        5–71 joints. Quality depends on rest pose and joint labels. Inspect results before using in
        Unreal.
      </p>
      <div className="split">
        <button
          type="button"
          className="smallbtn"
          disabled={busy}
          onClick={() => void start('setup')}
        >
          Auto setup / repair UniMate
        </button>
        <button
          type="button"
          className="smallbtn"
          disabled={busy}
          onClick={() => void start('check')}
        >
          Check UniMate
        </button>
        {busy && (
          <button type="button" className="smallbtn" onClick={() => void start('cancel')}>
            Cancel UniMate
          </button>
        )}
      </div>
      <p role="status" className={error || status?.phase === 'error' ? 'validation' : 'muted'}>
        {error || status?.message || 'Checking animation runtime…'}
      </p>
      {!!status?.log.length && (
        <details>
          <summary>Animation setup log</summary>
          <pre className="runtime-log">{status.log.join('\n')}</pre>
        </details>
      )}
    </Section>
  );
}

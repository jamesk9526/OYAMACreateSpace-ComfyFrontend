import { useEffect, useState } from 'react';
import type { SkinTokensStatus } from '../../shared/skintokens';
import { Section } from './ui';

export function useSkinTokensStatus() {
  const [status, setStatus] = useState<SkinTokensStatus>();
  const [error, setError] = useState('');
  useEffect(() => {
    let disposed = false;
    const refresh = () =>
      void window.oyama
        .skinTokensStatus()
        .then((value) => {
          if (!disposed) setStatus(value);
        })
        .catch((failure) => {
          if (!disposed) setError(String(failure));
        });
    refresh();
    const timer = setInterval(refresh, 1000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, []);
  return { status, error, setStatus, setError };
}
export function SkinTokensSetup() {
  const { status, error, setStatus, setError } = useSkinTokensStatus();
  const [pending, setPending] = useState(false);
  const busy = pending || ['checking', 'installing', 'rigging'].includes(status?.phase ?? '');
  async function start(action: 'setup' | 'check' | 'cancel') {
    setPending(true);
    setError('');
    try {
      if (action === 'cancel') await window.oyama.cancelSkinTokens();
      else
        setStatus(
          await (action === 'setup'
            ? window.oyama.setupSkinTokens(0)
            : window.oyama.checkSkinTokens(0)),
        );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setPending(false);
    }
  }
  return (
    <Section title="SkinTokens · standalone rigging">
      <p className="muted">
        Runs outside ComfyUI in an isolated Ubuntu / WSL environment. Auto setup downloads Python
        3.11, PyTorch CUDA, FlashAttention, Blender Python and the required models.
      </p>
      <p className="muted">
        Requires an installed Ubuntu WSL distribution and an NVIDIA GPU with at least 14 GiB free.
        Downloads can take several minutes and multiple GB.
      </p>
      <p role="status" className={status?.phase === 'error' || error ? 'validation' : 'muted'}>
        {error || status?.message || 'Checking runtime status…'}
      </p>
      <div className="split">
        <button
          type="button"
          className="smallbtn"
          disabled={busy}
          onClick={() => void start('setup')}
        >
          Auto setup / repair SkinTokens
        </button>
        <button
          type="button"
          className="smallbtn"
          disabled={busy}
          onClick={() => void start('check')}
        >
          Check SkinTokens
        </button>
        {busy && (
          <button
            type="button"
            className="smallbtn"
            disabled={pending}
            onClick={() => void start('cancel')}
          >
            Cancel SkinTokens
          </button>
        )}
      </div>
      {status?.devices.map((device) => (
        <p className="muted" key={device.index}>
          GPU {device.index}: {device.name} · {device.freeGiB.toFixed(1)} /{' '}
          {device.totalGiB.toFixed(1)} GiB free / total
        </p>
      ))}
      {!!status?.log.length && (
        <details>
          <summary>Setup / worker log</summary>
          <pre style={{ maxHeight: 150, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 10 }}>
            {status.log.join('\n')}
          </pre>
        </details>
      )}
      <p className="muted">
        Creates skeletons and skin weights. Modeling includes rig tests, AI animation and Unreal FBX
        export. Automatic Unreal IK retargeting remains pending.
      </p>
    </Section>
  );
}

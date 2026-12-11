"""Standalone pinned UniMate installer / inference worker, owned by CreateSpace."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.request

REVISION = 'f7f2fec067996f206e819f0fe81b0c264f78077d'
MODEL_REVISION = '92710b30abc0a7708c9f280f38fd7e65448c4f95'
T5_REVISION = '7bcac572ce56db69c1ea7c8af255c5d7c9672fc2'
MOTION_REVISION = 'ac236251f90e5ca37c444c53ad383fc85de6d833'
MODEL_FOLDER = 'unimate_uniml3d_f60_v2'
CURRENT = None

def emit(message, **fields):
    print(json.dumps(dict(message=message, **fields)), flush=True)

def download(url, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + '.part')
    with urllib.request.urlopen(url, timeout=60) as response, partial.open('wb') as output:
        while chunk := response.read(1024 * 1024):
            if CANCEL.exists():
                raise RuntimeError('Cancelled')
            output.write(chunk)
    partial.replace(target)

def run(command, cwd=None, env=None):
    global CURRENT
    emit('Running ' + ' '.join(str(value) for value in command[:3]))
    with tempfile.NamedTemporaryFile(mode='w+b') as output, open(output.name, 'r', errors='replace') as reader:
        child = subprocess.Popen(command, cwd=cwd, env=env, stdout=output, stderr=output, start_new_session=True)
        CURRENT = child
        started = time.monotonic()
        last = ''
        try:
            while True:
                time.sleep(0.3)
                for line in reader.read(65536).splitlines():
                    last = line[-1000:]
                    emit(last)
                if CANCEL.exists() or time.monotonic() - started > 7200:
                    raise RuntimeError('Cancelled' if CANCEL.exists() else 'Animation stage timed out')
                if child.poll() is not None:
                    if child.returncode:
                        raise RuntimeError(f'Process exited ({child.returncode}): {last}')
                    return
        finally:
            try:
                os.killpg(child.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            CURRENT = None

def setup(root):
    uv = root / 'uv'
    if not uv.exists():
        archive = root / 'uv.tar.gz'
        download('https://github.com/astral-sh/uv/releases/download/0.8.22/uv-x86_64-unknown-linux-gnu.tar.gz', archive)
        checksum = root / 'uv.sha256'
        download('https://github.com/astral-sh/uv/releases/download/0.8.22/uv-x86_64-unknown-linux-gnu.tar.gz.sha256', checksum)
        if hashlib.sha256(archive.read_bytes()).hexdigest() != checksum.read_text().split()[0]:
            raise RuntimeError('uv checksum mismatch')
        with tarfile.open(archive) as tar, uv.open('wb') as target:
            target.write(tar.extractfile('uv-x86_64-unknown-linux-gnu/uv').read())
        uv.chmod(0o700)
    repo = root / 'source'
    if not repo.exists():
        archive = root / 'source.tar.gz'
        download(f'https://codeload.github.com/Friedrich-M/UniMate/tar.gz/{REVISION}', archive)
        with tarfile.open(archive) as tar:
            tar.extractall(root / 'unpack', filter='data')
        (root / 'unpack' / ('UniMate-' + REVISION)).rename(repo)
    encoder = repo / 'unimate/models/text_encoder/t5.py'
    text = encoder.read_text()
    before = '.from_pretrained(name)'
    after = f'.from_pretrained(name, revision={T5_REVISION!r})'
    if after not in text:
        if text.count(before) != 2:
            raise RuntimeError('Pinned T5 loader does not match source')
        encoder.write_text(text.replace(before, after))
    python = root / 'env/bin/python'
    if not python.exists():
        run([str(uv), 'venv', '--python', '3.11', str(root / 'env')])
    pip = [str(uv), 'pip', 'install', '--python', str(python)]
    run(pip + ['torch==2.7.0', '--index-url', 'https://download.pytorch.org/whl/cu128'])
    # Inference/preprocessing only: no cloud caption clients, training datasets or Gradio.
    run(pip + ['setuptools<81', 'numpy==2.2.6', 'bpy==4.2.0', 'transformers==4.57.6', 'sentencepiece==0.2.1',
               'torch-geometric==2.7.0', 'torchdiffeq==0.2.5', 'einops==0.8.2', 'accelerate==1.14.0',
               'matplotlib==3.10.8', 'imageio==2.37.3', 'loguru==0.7.3', 'tqdm==4.67.3', 'scipy', 'rich', 'tyro'])
    run(pip + ['--no-build-isolation', f'git+https://github.com/inbar-2344/Motion.git@{MOTION_REVISION}'])
    # The upstream T5 loader accepts a model ID, so populate the pinned HF cache for offline use.
    code = f'''from huggingface_hub import hf_hub_download, snapshot_download
from pathlib import Path
root = Path({str(root)!r})
for file in ['config.json', 'dataset_stats.npy', 'checkpoints/checkpoint_step_100000.pt']:
    hf_hub_download('Linzhan/UniMate', {MODEL_FOLDER!r} + '/' + file, revision={MODEL_REVISION!r}, local_dir=root / 'models')
snapshot_download('google/flan-t5-base', revision={T5_REVISION!r}, allow_patterns=['config.json', 'tokenizer*', 'spiece.model', 'special_tokens_map.json', 'model.safetensors'])
'''
    emit('Downloading motion checkpoint, statistics and pinned T5 encoder…')
    run([str(python), '-c', code])
    (root / 'installed.json').write_text(json.dumps(dict(revision=REVISION, model=MODEL_REVISION, t5=T5_REVISION)))

def check(root, gpu):
    if not (root / 'installed.json').exists():
        raise RuntimeError('Install UniMate in Settings first')
    code = f'''import torch, bpy, json
from pathlib import Path
from unimate.models.factory import create_model
from transformers import T5EncoderModel, T5Tokenizer
root = Path({str(root)!r})
for file in ['config.json', 'dataset_stats.npy', 'checkpoints/checkpoint_step_100000.pt']:
    assert (root / 'models' / {MODEL_FOLDER!r} / file).is_file(), 'Missing motion checkpoint files'
assert torch.cuda.is_available(), 'NVIDIA CUDA GPU unavailable in Ubuntu'
assert {gpu} < torch.cuda.device_count(), 'Selected GPU unavailable'
devices = [dict(index=i,name=torch.cuda.get_device_name(i),totalGiB=torch.cuda.get_device_properties(i).total_memory/1024**3,freeGiB=torch.cuda.mem_get_info(i)[0]/1024**3) for i in range(torch.cuda.device_count())]
print(json.dumps(dict(message='UniMate ready · experimental local animation', devices=devices, maxJoints=71)))
'''
    run([str(root / 'env/bin/python'), '-c', code], cwd=root / 'source')

def main():
    global CANCEL
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['setup', 'check', 'generate'])
    parser.add_argument('--control', required=True)
    parser.add_argument('--gpu', type=int, default=0)
    parser.add_argument('--input')
    parser.add_argument('--output')
    parser.add_argument('--request')
    args = parser.parse_args()
    CANCEL = Path(args.control) / 'cancel'
    def watch():
        while True:
            time.sleep(0.3)
            if CANCEL.exists():
                if CURRENT is not None:
                    try:
                        os.killpg(CURRENT.pid, signal.SIGTERM)
                    except ProcessLookupError:
                        pass
                emit('Cancelled', error=True)
                os._exit(1)
    threading.Thread(target=watch, daemon=True).start()
    root = Path.home() / '.local/share/oyama/unimate' / REVISION
    root.mkdir(parents=True, exist_ok=True)
    lock = (root / 'worker.lock').open('w')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise RuntimeError('Another CreateSpace instance is using UniMate')
    os.environ.update(HF_HOME=str(root / 'huggingface'), UV_CACHE_DIR=str(root / 'uv-cache'),
                      UV_PYTHON_INSTALL_DIR=str(root / 'python'), PYTHONUNBUFFERED='1')
    if args.action == 'setup':
        setup(root)
    if args.action != 'generate':
        check(root, args.gpu)
    else:
        if not (root / 'installed.json').exists():
            raise RuntimeError('Install UniMate first')
        env = dict(os.environ, CUDA_VISIBLE_DEVICES=str(args.gpu), HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1')
        run([str(root / 'env/bin/python'), str(Path(__file__).with_name('infer.py')), '--root', str(root),
             '--input', args.input, '--output', args.output, '--request', args.request], cwd=root / 'source', env=env)
    emit('Complete', complete=True)

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        emit(str(error), error=True)
        sys.exit(1)

"""Fixed, app-owned WSL worker. Never accepts shell commands from the renderer."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
import threading

REVISION = "273b691d35989d71cd17ff2895fdc735097b92d1"
UV_VERSION = "0.8.22"
MARKER = "oyama-skintokens-v1"
CURRENT_PROCESS = None


def emit(message, **fields):
    print(json.dumps(dict(message=message, **fields)), flush=True)


def download(url, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    with urllib.request.urlopen(url, timeout=60) as response, partial.open("wb") as output:
        while chunk := response.read(1024 * 1024):
            if CANCEL.exists():
                raise RuntimeError('Cancelled')
            output.write(chunk)
    partial.replace(target)


def run(args, cwd=None, env=None):
    global CURRENT_PROCESS
    emit("Checking Python runtime" if len(args) > 1 and args[1] == '-c' else "Running " + " ".join(str(a) for a in args[:4]))
    with tempfile.NamedTemporaryFile(mode="w+b") as output, open(output.name, 'r', errors='replace') as reader:
        process = subprocess.Popen(args, cwd=cwd, env=env, stdout=output, stderr=output,
                                   start_new_session=True)
        CURRENT_PROCESS = process
        offset = 0
        last_line = ''
        started = time.monotonic()
        try:
            while True:
                time.sleep(0.4)
                reader.seek(offset)
                chunk = reader.read(65536)
                offset = reader.tell()
                if chunk:
                    for line in chunk.splitlines():
                        last_line = line[-1000:]
                        emit(line[-1000:])
                if CANCEL.exists() or time.monotonic() - started > 7200:
                    raise RuntimeError("Cancelled" if CANCEL.exists() else "Worker stage timed out")
                if process.poll() is not None:
                    if process.returncode:
                        raise RuntimeError(f"Process exited with code {process.returncode}: {last_line}")
                    return
        finally:
            # Includes upstream's Blender child; never terminate another application's jobs.
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            CURRENT_PROCESS = None


def patch_source(repo):
    # Upstream accepts pickled requests on all interfaces. Restrict to loopback,
    # require a per-job secret before deserialization, and use a per-job port.
    replacements = {
        "src/server/spec.py": [('BPY_PORT = 59876', 'BPY_PORT = int(os.environ.get("OYAMA_BPY_PORT", "59876"))')],
        "src/server/bpy_server.py": [
            ("host='0.0.0.0'", "host='127.0.0.1'"),
            ('    app = bottle.Bottle()', '''    app = bottle.Bottle()
    @app.hook('before_request')
    def authorize():
        import hmac
        if not hmac.compare_digest(request.headers.get('X-Oyama-Token', ''), os.environ['OYAMA_BPY_TOKEN']):
            bottle.abort(403, 'Forbidden')''')],
        "src/data/datapath.py": [('requests.get(f"{BPY_SERVER}/load",', 'requests.get(f"{BPY_SERVER}/load", headers={"X-Oyama-Token": __import__("os").environ["OYAMA_BPY_TOKEN"]}, timeout=300,')],
        "demo.py": [
            ('popen_kwargs["preexec_fn"] = os.setsid', 'pass  # Blender remains in the app-owned process group'),
            ('os.killpg(os.getpgid(proc.pid), signal.SIGTERM)', 'proc.terminate()  # stop only this Blender child'),
            ('            data=object_to_bytes(request_payload),', '            headers={"X-Oyama-Token": os.environ["OYAMA_BPY_TOKEN"]}, timeout=300,\n            data=object_to_bytes(request_payload),'),
            ('requests.get(f"{BPY_SERVER}/ping", timeout=1)', 'requests.get(f"{BPY_SERVER}/ping", headers={"X-Oyama-Token": os.environ["OYAMA_BPY_TOKEN"]}, timeout=1).raise_for_status()')],
    }
    for name, changes in replacements.items():
        file = repo / name
        text = file.read_text()
        for before, after in changes:
            if after in text:
                continue
            if text.count(before) != 1:
                raise RuntimeError("Security patch does not match pinned source: " + name)
            text = text.replace(before, after)
        file.write_text(text)


def setup(root):
    uv = root / "uv"
    if not uv.exists():
        emit("Downloading isolated uv installer")
        archive = root / "uv.tar.gz"
        download(f"https://github.com/astral-sh/uv/releases/download/{UV_VERSION}/uv-x86_64-unknown-linux-gnu.tar.gz", archive)
        checksum = root / 'uv.sha256'
        download(f"https://github.com/astral-sh/uv/releases/download/{UV_VERSION}/uv-x86_64-unknown-linux-gnu.tar.gz.sha256", checksum)
        if hashlib.sha256(archive.read_bytes()).hexdigest() != checksum.read_text().split()[0]:
            raise RuntimeError('uv archive checksum mismatch')
        with tarfile.open(archive) as tar:
            member = tar.getmember("uv-x86_64-unknown-linux-gnu/uv")
            with uv.open("wb") as output:
                output.write(tar.extractfile(member).read())
        uv.chmod(0o700)
    repo = root / "source"
    if not repo.exists():
        archive = root / "source.tar.gz"
        emit("Downloading pinned SkinTokens source")
        download(f"https://codeload.github.com/VAST-AI-Research/SkinTokens/tar.gz/{REVISION}", archive)
        with tarfile.open(archive) as tar:
            tar.extractall(root / "unpack", filter="data")
        (root / "unpack" / ("SkinTokens-" + REVISION)).rename(repo)
    patch_source(repo)
    python = root / "env/bin/python"
    if not python.exists():
        run([str(uv), "venv", "--python", "3.11", str(root / "env")])
    pip = [str(uv), "pip", "install", "--python", str(python)]
    run(pip + ["torch==2.7.0", "torchvision==0.22.0", "torchaudio==2.7.0", "--index-url", "https://download.pytorch.org/whl/cu128"])
    # bpy 4.2 is the last LTS wheel compatible with Python 3.11.
    run(pip + ["-r", str(repo / "requirements.txt"), "bpy==4.2.0", "transformers==4.57.6", "scipy"])
    wheel = "flash_attn-2.8.3+cu12torch2.7cxx11abiTRUE-cp311-cp311-linux_x86_64.whl"
    run(pip + [f"https://github.com/Dao-AILab/flash-attention/releases/download/v2.8.3/{wheel}"])
    emit("Downloading SkinTokens checkpoints and Qwen configuration (resumable)")
    run([str(python), "download.py", "--model"], cwd=repo)
    (root / "installed.json").write_text(json.dumps(dict(revision=REVISION, marker=MARKER)))


def check(root, gpu):
    python = root / "env/bin/python"
    repo = root / "source"
    if not (root / "installed.json").exists():
        raise RuntimeError("SkinTokens is not installed. Use Auto setup in Settings.")
    code = '''import json, torch, bpy, flash_attn, demo
from pathlib import Path
for file in demo.MODEL_CKPTS + ['experiments/skin_vae_2_10_32768/last.ckpt', 'models/Qwen3-0.6B/config.json']:
    assert Path(file).is_file(), 'Missing model: ' + file
assert torch.cuda.is_available(), 'NVIDIA CUDA GPU unavailable inside Ubuntu'
devices = [dict(index=i, name=torch.cuda.get_device_name(i), totalGiB=torch.cuda.get_device_properties(i).total_memory / 1024**3, freeGiB=torch.cuda.mem_get_info(i)[0] / 1024**3) for i in range(torch.cuda.device_count())]
print(json.dumps(dict(message='Python, CUDA, FlashAttention, Blender and checkpoints verified', devices=devices)))
'''
    run([str(python), "-c", code], cwd=repo)


parser = argparse.ArgumentParser()
parser.add_argument("action", choices=["setup", "check", "rig"])
parser.add_argument("--control", required=True)
parser.add_argument("--gpu", type=int, default=0)
parser.add_argument("--input")
parser.add_argument("--output")
parser.add_argument("--use-skeleton", action="store_true")
parser.add_argument("--postprocess", action="store_true")
args = parser.parse_args()
CANCEL = Path(args.control) / "cancel"
def watch_cancel():
    while True:
        time.sleep(0.3)
        if CANCEL.exists():
            process = CURRENT_PROCESS
            if process is not None:
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
            emit('Cancelled', error=True)
            os._exit(1)
threading.Thread(target=watch_cancel, daemon=True).start()
root = Path.home() / ".local/share/oyama/skintokens" / REVISION
root.mkdir(parents=True, exist_ok=True)
lock = (root / 'worker.lock').open('w')
try:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    emit('Another CreateSpace instance is using SkinTokens.', error=True)
    sys.exit(1)
os.environ["HF_HOME"] = str(root / "huggingface")
os.environ["UV_CACHE_DIR"] = str(root / "uv-cache")
os.environ["UV_PYTHON_INSTALL_DIR"] = str(root / "python")
os.environ["PYTHONUNBUFFERED"] = "1"
try:
    if args.action == "setup":
        setup(root)
    if args.action != "rig":
        check(root, args.gpu)
    else:
        env = dict(os.environ, CUDA_VISIBLE_DEVICES=str(args.gpu), OYAMA_BPY_TOKEN=os.urandom(32).hex())
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            env["OYAMA_BPY_PORT"] = str(sock.getsockname()[1])
        command = [str(root / "env/bin/python"), "demo.py", "--input", args.input,
                   "--output", args.output, "--use_transfer"]
        if args.use_skeleton:
            command.append("--use_skeleton")
        if args.postprocess:
            command.append("--use_postprocess")
        command = [command[0], '-c', '''import torch, runpy, sys
assert torch.cuda.is_available(), 'CUDA GPU unavailable'
assert torch.cuda.mem_get_info(0)[0] >= 14 * 1024**3, 'SkinTokens needs 14 GiB free VRAM; wait for other GPU jobs to finish'
sys.argv = sys.argv[1:]
runpy.run_path('demo.py', run_name='__main__')
'''] + command[1:]
        run(command, cwd=root / "source", env=env)
    emit("Complete", complete=True)
except Exception as error:
    emit(str(error), error=True)
    sys.exit(1)

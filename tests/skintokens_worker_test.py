"""Exercise the network boundary patch twice, including Windows cleanup code."""
import ast
from pathlib import Path
import tempfile
import unittest

tree = ast.parse(Path('runtime/skintokens/worker.py').read_text())
function = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == 'patch_source')
namespace = {}
exec(compile(ast.Module(body=[function], type_ignores=[]), '<worker patch>', 'exec'), namespace)


class WorkerPatchTest(unittest.TestCase):
    def test_patches_once_and_keeps_shutdown_in_its_process_boundary(self):
        fixture = {
            'src/server/spec.py': 'BPY_PORT = 59876\n',
            'src/server/bpy_server.py': "    app = bottle.Bottle()\n    bottle.run(app, host='0.0.0.0')\n",
            'src/data/datapath.py': 'requests.get(f"{BPY_SERVER}/load", data=payload)\n',
            'demo.py': '''popen_kwargs["preexec_fn"] = os.setsid
if os.name == "nt":
    proc.terminate()
else:
    os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            data=object_to_bytes(request_payload),
requests.get(f"{BPY_SERVER}/ping", timeout=1)
''',
        }
        Path('artifacts').mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir='artifacts') as directory:
            root = Path(directory)
            for name, text in fixture.items():
                file = root / name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(text)
            namespace['patch_source'](root)
            first = {name: (root / name).read_text() for name in fixture}
            self.assertNotIn('os.killpg', first['demo.py'])
            self.assertNotIn('0.0.0.0', first['src/server/bpy_server.py'])
            self.assertIn("hmac.compare_digest", first['src/server/bpy_server.py'])
            namespace['patch_source'](root)
            self.assertEqual(first, {name: (root / name).read_text() for name in fixture})
            (root / 'src/server/spec.py').write_text('unexpected source')
            with self.assertRaisesRegex(RuntimeError, 'pinned source'):
                namespace['patch_source'](root)


if __name__ == '__main__':
    unittest.main()

"""Create rest-only conditioning, run real UniMate inference, then skin original geometry."""
import argparse
import json
import os
from pathlib import Path
import sys
import numpy as np
import torch

parser = argparse.ArgumentParser()
for name in ['root', 'input', 'output', 'request']:
    parser.add_argument('--' + name, required=True)
args = parser.parse_args()
root = Path(args.root)
sys.path.insert(0, str(root / 'source'))
request = json.loads(Path(args.request).read_text())
assert torch.cuda.is_available(), 'CUDA unavailable'
free = torch.cuda.mem_get_info(0)[0]
assert free > 4 * 1024**3, 'Wait for other GPU jobs: at least 4 GiB free VRAM is required to attempt inference'
torch.manual_seed(request['seed'])

from data_process.mesh_animation.preprocess_char import cond_from_rest
from unimate.configs.schema import MainConfig
from unimate.dataset.mixture.collate import mixture_batch_collate
from unimate.dataset.transforms import apply_normalization, build_parent_features
from unimate.models.factory import create_model, create_transport
from unimate.models.flow.transport import Sampler
from unimate.inference.generate import generate_samples
from unimate.models.text_encoder.factory import create_text_encoder
from unimate.training.ema import EMAModel
from unimate.utils.text_emb_cache import sequences_from_hidden, pool
from Quaternions import Quaternions

model_dir = root / 'models/unimate_uniml3d_f60_v2'
config = MainConfig.from_json(model_dir / 'config.json')
print('Preparing rest-only skeleton conditions…', flush=True)
topology = cond_from_rest(args.input, 'oyama')
automatic_labels = {}
if request['bodyType'] == 'mixamo' and request.get('autoAnatomy', True):
    from anatomy import human_guidance, human_core_indices
    automatic_labels, face = human_guidance(topology)
    if face:
        topology = cond_from_rest(args.input, 'oyama', face_joints=face)
        print(f'Human anatomy guidance: {len(automatic_labels)} inferred joint labels; hip facing aligned.', flush=True)
        core = human_core_indices(topology, automatic_labels)
        if len(core) < len(topology['joint_names']):
            from data_process.utils.motion_features import build_topology_cond
            lookup = {old: new for new, old in enumerate(core)}
            parents = [lookup.get(int(topology['parents'][j]), -1) for j in core]
            topology = build_topology_cond(
                'oyama', parents, np.asarray(topology['offsets'])[core],
                [topology['joint_names'][j] for j in core],
                [topology['clean_joint_names'][j] for j in core],
                np.asarray(topology['tpos_first_frame'])[core],
                np.asarray(topology['tpos_local_rotations'])[core],
                np.asarray(topology['tpos_global_rotations'])[core],
                scale_factor=topology['scale_factor'])
            print('Human motion uses the 22-joint body core; finger bones and weights are retained in the exported rig.', flush=True)
    else:
        print('Human anatomy guidance: rest skeleton not recognized; using supplied joint names.', flush=True)
names = list(topology['joint_names'])
Path(args.output).with_name('conditioning.json').write_text(json.dumps(dict(
    motionJoints=names, inferredLabels=automatic_labels,
    reconstruction=request.get('reconstruction', 'ik'))))
joints = len(names)
assert 5 <= joints <= config.dataset.max_joints, f'Model supports 5–{config.dataset.max_joints} joints; this rig has {joints}'
assert max(topology['joint_depths']) <= config.dataset.max_depth, 'Skeleton is deeper than this checkpoint supports'
stats = np.load(model_dir / 'dataset_stats.npy', allow_pickle=True).item()[request['bodyType']]
mean = np.tile(stats['mean_local'], (joints, 1))
std = np.tile(stats['std_local'], (joints, 1))
mean[0], std[0] = stats['mean_root'], stats['std_root']
assert np.all(std > 0), 'Invalid model normalization statistics'
tpos = np.zeros((joints, 12))
tpos[:, :3] = topology['tpos_first_frame']
tpos[:, 3:9] = Quaternions.id(1).rotation_matrix(cont6d=True)[0]
tpos = apply_normalization(tpos, mean, std)
print('Encoding action prompt and joint names locally…', flush=True)
encoder = create_text_encoder('t5', 'google/flan-t5-base', device='cpu', pool=False)
def encode(texts):
    with torch.no_grad():
        tokens = encoder.tokenize(texts)
        hidden = encoder(tokens).detach().cpu()
    return sequences_from_hidden(hidden, tokens['attention_mask'].cpu())
caption = encode(request['prompt'])[0]
joint_text = [request.get('jointLabels', {}).get(name, automatic_labels.get(name, clean)) for name, clean in zip(names, topology['clean_joint_names'])]
joint_embeddings = np.stack([pool(tokens) for tokens in encode(joint_text)])
del encoder
batch = dict(motion=np.zeros((60, joints, 12)), max_motion_length=60, motion_length=60,
    max_joints=config.dataset.max_joints, parents=np.array(topology['parents']),
    edge_indexs=topology['edge_indexs'], tpos_first_frame=tpos,
    tpos_first_frame_parents=build_parent_features(tpos, topology['parents'])['tpos_first_frame_parents'],
    offsets=np.array(topology['offsets']), joint_graph_dist=topology['joint_graph_dists'],
    joint_relations=topology['joint_relations'], joint_depths=topology['joint_depths'],
    spectral_feats=topology['spectral_feats'], joint_names_emb=joint_embeddings,
    mean=mean, std=std, object_type='oyama', start_idx=0, caption=request['prompt'],
    caption_emb=pool(caption), caption_tokens=caption)
motion, cond = mixture_batch_collate([batch])
def move(value):
    if isinstance(value, torch.Tensor): return value.to('cuda')
    if isinstance(value, list): return [move(item) for item in value]
    return value
cond = {key: move(value) for key, value in cond.items()}
print('Loading motion checkpoint…', flush=True)
model = create_model(config.dataset, config.model)
state = torch.load(model_dir / 'checkpoints/checkpoint_step_100000.pt', map_location='cpu', weights_only=True)
model.load_state_dict(state.get('model_state_dict', state))
if 'ema_state_dict' in state:
    ema = EMAModel(model.parameters(), decay=config.training.ema_decay, use_ema_warmup=True)
    ema.load_state_dict(state['ema_state_dict'])
    ema.copy_to(model.parameters())
del state
model = model.eval().to('cuda')
transport = create_transport(training_config=config.training)
print('Generating AI motion…', flush=True)
with torch.no_grad():
    sample = generate_samples(model, cond, motion.shape, 'flow', transport, Sampler(transport), 'cuda', request['guidance'])
features = sample[0, :joints].detach().cpu().permute(2, 0, 1).numpy() * std[None] + mean[None]
assert np.isfinite(features).all(), 'AI model returned non-finite motion'
del sample, model, cond
torch.cuda.empty_cache()
features_path = Path(args.output).with_suffix('.npy')
np.save(features_path, features)

from data_process.mesh_animation.animate_motion import build_anim_from_npy
from data_process.mesh_animation.common import load_character, drive_and_export
import bpy
import contextlib
import io
recovery_log = io.StringIO()
with contextlib.redirect_stdout(recovery_log):
    mode = request.get('reconstruction', 'human-ik')
    if mode == 'human-ik' and request['bodyType'] == 'mixamo' and request['action'] in ('Walk', 'Run'):
        from locomotion import constrain_locomotion
        from unimate.utils.motion_utils import recover_unimate_joint_pos_from_ric, recover_unimate_root_quat_and_pos
        from InverseKinematics import animation_from_positions
        from Animation import Animation
        facing, _ = recover_unimate_root_quat_and_pos(features[:, 0])
        forward = -facing * np.tile([0., 0., 1.], (len(features), 1))
        labels = {**automatic_labels, **request.get('jointLabels', {})}
        targets, constrained = constrain_locomotion(
            recover_unimate_joint_pos_from_ric(features), topology, labels, forward, request['action'])
        if constrained:
            # The upstream solver fits unconstrained targets and can reverse knees or
            # invert feet. Solve the same skeleton against anatomically bounded paths.
            animation, rest, global_rot, _ = build_anim_from_npy(str(features_path), topology, 'fk')
            solved, order, _ = animation_from_positions(targets, topology['parents'], topology['tpos_offsets'], iterations=150)
            inverse = np.argsort(order)
            scale = topology['scale_factor']
            animation = Animation(solved.rotations[:, inverse], solved.positions[:, inverse] / scale,
                                  solved.orients[:, inverse], np.asarray(topology['tpos_offsets']) / scale,
                                  topology['parents'])
        else:
            animation, rest, global_rot, _ = build_anim_from_npy(str(features_path), topology, 'ik')
    else:
        constrained = False
        animation, rest, global_rot, _ = build_anim_from_npy(str(features_path), topology, 'ik' if mode == 'human-ik' else mode)
print('Human locomotion constraints applied.' if constrained else 'Using unconstrained reconstruction.', flush=True)
if recovery_log.getvalue().strip():
    print(recovery_log.getvalue().strip().splitlines()[-1], flush=True)
if request['inPlace']:
    animation.positions[:, 0, [0, 2]] = animation.positions[0, 0, [0, 2]]
if request['loop']:
    # Blend the final six frames to the first pose; this is not automatic foot locking.
    for index in range(54, 60):
        amount = (index - 53) / 7
        target = animation.rotations.qs[0].copy()
        current = animation.rotations.qs[index]
        target[np.sum(current * target, axis=-1) < 0] *= -1
        blended = current * (1 - amount) + target * amount
        animation.rotations.qs[index] = blended / np.linalg.norm(blended, axis=-1, keepdims=True)
        animation.positions[index] = animation.positions[index] * (1 - amount) + animation.positions[0] * amount
end = 0 if request['loop'] else -1
animation.rotations = Quaternions(np.concatenate([animation.rotations.qs, animation.rotations.qs[end:end+1] if end == 0 else animation.rotations.qs[-1:]], axis=0))
animation.positions = np.concatenate([animation.positions, animation.positions[end:end+1] if end == 0 else animation.positions[-1:]], axis=0)
print('Applying motion to original rig and embedded textures…', flush=True)
armature = load_character(args.input)
if request.get('smoothSkinWeights', False):
    from skinning import smooth_character_weights
    changed = smooth_character_weights(armature)
    print(f'Smoothed skin weights on {changed} vertices; original rig retained.', flush=True)
drive_and_export(armature, animation, rest, names, 30, str(Path(args.output).with_suffix('')),
                 formats=('glb',), extra_bones_strategy='keep', tpos_global_rot=global_rot)
if armature.animation_data and armature.animation_data.action:
    armature.animation_data.action.name = 'AI · ' + request['action']
    bpy.ops.export_scene.gltf(filepath=args.output, export_format='GLB', export_animations=True,
                              export_frame_range=True, export_force_sampling=True)
# bpy 4.2's process teardown segfaults after CUDA inference and an actual scene export
# in this WSL environment (including wm.quit_blender). Validate the completed file,
# then terminate this owned, one-shot process without the conflicting finalizers.
# Computation/export errors still fail normally; never adopt a nonzero worker result.
import struct
payload = Path(args.output).read_bytes()
assert len(payload) >= 20 and payload[:4] == b'glTF', 'Invalid animated GLB'
assert struct.unpack_from('<I', payload, 8)[0] == len(payload), 'Incomplete animated GLB'
length = struct.unpack_from('<I', payload, 12)[0]
metadata = json.loads(payload[20:20 + length])
assert metadata.get('skins') and metadata.get('animations'), 'Export lost skinning or animation'
assert not any(item.get('uri') for item in metadata.get('buffers', []) + metadata.get('images', [])), 'Export contains external resources'
assert np.isfinite(animation.positions).all() and np.isfinite(animation.rotations.qs).all(), 'Invalid recovered animation'
print(json.dumps(dict(message='AI animation saved', frames=61, fps=30, joints=joints)), flush=True)
sys.stdout.flush()
sys.stderr.flush()
os._exit(0)

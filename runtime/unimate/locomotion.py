"""Conservative position constraints for recognized human Walk/Run skeletons.

These constrain reconstruction, not the model's sampling. No skin weights,
bone names, rest transforms, or non-locomotion actions are changed.
"""
import numpy as np


def constrain_locomotion(positions, topology, labels, forward, action):
    targets = np.asarray(positions, dtype=float).copy()
    names = list(topology['joint_names'])
    parents = np.asarray(topology['parents'])
    rest = np.asarray(topology['tpos_first_frame'], dtype=float)
    if action not in ('Walk', 'Run'):
        return targets, False
    chains = []
    for side in ('left', 'right'):
        chain = []
        for part in ('upper leg', 'lower leg', 'foot', 'toe'):
            matches = [i for i, name in enumerate(names) if labels.get(name) == side + ' ' + part]
            if len(matches) != 1:
                return targets, False
            chain.append(matches[0])
        if parents[chain[0]] != 0 or any(parents[b] != a for a, b in zip(chain, chain[1:])):
            return targets, False
        if any(np.linalg.norm(rest[b] - rest[a]) < 1e-6 for a, b in zip(chain, chain[1:])):
            return targets, False
        chains.append(chain)
    forward = np.asarray(forward, dtype=float).copy()
    forward[:, 1] = 0
    lengths = np.linalg.norm(forward, axis=-1, keepdims=True)
    if targets.shape != (len(forward), len(names), 3) or not np.isfinite(targets).all():
        raise ValueError('Invalid human locomotion targets')
    if not np.isfinite(forward).all() or np.any(lengths < 1e-6):
        raise ValueError('Invalid human locomotion facing')
    forward /= lengths
    lateral = np.cross(np.array([0., 1., 0.]), forward)
    feet = {}
    ground = min(rest[c[3], 1] for c in chains)
    for chain in chains:
        hip, knee, ankle, toe = chain
        upper = np.linalg.norm(rest[knee] - rest[hip])
        lower = np.linalg.norm(rest[ankle] - rest[knee])
        delta = targets[:, ankle] - targets[:, 0]
        sign = np.sign(rest[hip, 0] - rest[0, 0])
        if sign == 0:
            return np.asarray(positions).copy(), False
        width = max(abs(rest[hip, 0] - rest[0, 0]) * .5, 1e-6)
        side = sign * np.maximum(sign * np.sum(delta * lateral, axis=-1), width)
        stride = np.clip(np.sum(delta * forward, axis=-1),
                         -(upper + lower) * (.4 if action == 'Walk' else .7),
                         (upper + lower) * (.4 if action == 'Walk' else .7))
        foot = targets[:, 0].copy() + lateral * side[:, None] + forward * stride[:, None]
        foot[:, 1] = targets[:, ankle, 1]
        feet[ankle] = foot
    # Preserve foot lift relative to the lower foot, while setting a stable floor.
    shift = np.minimum.reduce([feet[c[2]][:, 1] - (rest[c[2], 1] - ground) for c in chains]) - ground
    targets[:, :, 1] -= shift[:, None]
    for foot in feet.values():
        foot[:, 1] -= shift
    # Walk samples sometimes lift a foot a third of a leg length (a marching
    # pose). Retain the sampled swing timing within a low locomotion clearance.
    for hip, knee, ankle, toe in chains:
        leg = np.linalg.norm(rest[knee] - rest[hip]) + np.linalg.norm(rest[ankle] - rest[knee])
        feet[ankle][:, 1] = np.clip(feet[ankle][:, 1], rest[ankle, 1],
                                  rest[ankle, 1] + leg * (.1 if action == 'Walk' else .3))
    # Lower the pelvis only as needed to keep both feet inside leg reach.
    pelvis_shift = np.zeros(len(targets))
    for hip, knee, ankle, toe in chains:
        reach = .98 * (np.linalg.norm(rest[knee] - rest[hip]) + np.linalg.norm(rest[ankle] - rest[knee]))
        delta = feet[ankle] - targets[:, hip]
        horizontal = np.linalg.norm(delta[:, [0, 2]], axis=-1)
        # Pathological lateral samples also need a horizontal reach bound.
        factor = np.minimum(1., reach * .9 / np.maximum(horizontal, 1e-9))
        feet[ankle][:, [0, 2]] = targets[:, hip, [0, 2]] + delta[:, [0, 2]] * factor[:, None]
        horizontal *= factor
        max_hip_height = feet[ankle][:, 1] + np.sqrt(np.maximum(reach**2 - horizontal**2, 0))
        pelvis_shift = np.minimum(pelvis_shift, max_hip_height - targets[:, hip, 1])
    targets[:, :, 1] += pelvis_shift[:, None]
    for hip, knee, ankle, toe in chains:
        upper = np.linalg.norm(rest[knee] - rest[hip])
        lower = np.linalg.norm(rest[ankle] - rest[knee])
        delta = feet[ankle] - targets[:, hip]
        distance = np.linalg.norm(delta, axis=-1)
        minimum = abs(upper - lower) + 1e-5
        safe = np.clip(distance, minimum, .98 * (upper + lower))
        axis = delta / np.maximum(distance[:, None], 1e-9)
        degenerate = distance < 1e-9
        axis[degenerate] = [0., -1., 0.]
        targets[:, ankle] = targets[:, hip] + axis * safe[:, None]
        along = (upper**2 - lower**2 + safe**2) / (2 * safe)
        bend = np.sqrt(np.maximum(upper**2 - along**2, 0))
        pole = forward - axis * np.sum(forward * axis, axis=-1, keepdims=True)
        pole_length = np.linalg.norm(pole, axis=-1, keepdims=True)
        # A vertical pole is well-defined when a leg points directly forward.
        fallback = np.array([0., 1., 0.]) - axis * axis[:, 1:2]
        pole = np.where(pole_length < 1e-6, fallback, pole)
        pole /= np.maximum(np.linalg.norm(pole, axis=-1, keepdims=True), 1e-9)
        targets[:, knee] = targets[:, hip] + axis * along[:, None] + pole * bend[:, None]
        # Neutral foot pitch from the bind pose; no inferred ankle inversion.
        foot_delta = rest[toe] - rest[ankle]
        foot_horizontal = np.linalg.norm(foot_delta[[0, 2]])
        targets[:, toe] = targets[:, ankle] + forward * foot_horizontal
        targets[:, toe, 1] += foot_delta[1]
    if not np.isfinite(targets).all():
        raise ValueError('Non-finite constrained human motion')
    return targets, True

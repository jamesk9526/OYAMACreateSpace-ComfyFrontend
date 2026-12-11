"""Conservative rest-pose guidance for conventional two-leg humanoid rigs."""
import re
import numpy as np


def human_guidance(topology):
    names = list(topology['joint_names'])
    parents = np.asarray(topology['parents'])
    positions = np.asarray(topology['tpos_first_frame'])
    height = float(np.ptp(positions[:, 1]))
    if height <= 0 or len(names) < 12:
        return {}, None
    children = [np.flatnonzero(parents == j).tolist() for j in range(len(names))]
    legs = [j for j in children[0]
            if positions[j, 1] < positions[0, 1] - height * .01
            and abs(positions[j, 0] - positions[0, 0]) > height * .025]
    if len(legs) != 2 or np.prod(positions[legs, 0] - positions[0, 0]) >= 0:
        return {}, None
    chains = []
    for hip in legs:
        chain = [hip]
        while len(children[chain[-1]]) == 1 and len(chain) < 4:
            chain.append(children[chain[-1]][0])
        if len(chain) < 3 or positions[chain[2], 1] > height * .25 + positions[:, 1].min():
            return {}, None
        if not all(positions[b, 1] < positions[a, 1] for a, b in zip(chain[:2], chain[1:3])):
            return {}, None
        chains.append(chain)
    toe_directions = [positions[chain[3], 2] - positions[chain[2], 2]
                      for chain in chains if len(chain) >= 4]
    if len(toe_directions) != 2 or abs(float(np.mean(toe_directions))) < height * .01:
        return {}, None
    facing_sign = 1 if np.mean(toe_directions) > 0 else -1
    def side_for(joint):
        return 'left' if (positions[joint, 0] - positions[0, 0]) * facing_sign > 0 else 'right'
    labels = {names[0]: 'hips'}
    sides = {}
    for chain in chains:
        side = side_for(chain[0])
        sides[side] = names[chain[0]]
        for joint, part in zip(chain, ['upper leg', 'lower leg', 'foot', 'toe']):
            labels[names[joint]] = side + ' ' + part
    torso = [j for j in children[0] if positions[j, 1] > positions[0, 1]]
    if len(torso) != 1:
        return {}, None
    joint = torso[0]
    while True:
        labels[names[joint]] = 'spine'
        upward = [j for j in children[joint]
                  if abs(positions[j, 0] - positions[0, 0]) < height * .015
                  and positions[j, 1] > positions[joint, 1]]
        lateral = [j for j in children[joint] if j not in upward]
        if len(lateral) == 2:
            labels[names[joint]] = 'chest'
            for shoulder in lateral:
                side = side_for(shoulder)
                arm = shoulder
                for part in ['shoulder', 'upper arm', 'lower arm', 'hand']:
                    labels[names[arm]] = side + ' ' + part
                    if len(children[arm]) != 1:
                        break
                    arm = children[arm][0]
                stack = list(children[arm])
                while stack:
                    finger = stack.pop()
                    labels[names[finger]] = side + ' finger'
                    stack.extend(children[finger])
            if len(upward) == 1:
                neck = upward[0]
                labels[names[neck]] = 'neck'
                if len(children[neck]) == 1:
                    labels[names[children[neck][0]]] = 'head'
            break
        if len(upward) != 1:
            break
        joint = upward[0]
    # Keep meaningful imported labels; only replace opaque auto-rig bone names.
    labels = {name: label for name, label in labels.items()
              if re.fullmatch(r'bone[_ .-]?\d+', name, re.I)}
    face = {'r_hip': {'raw': sides['right']}, 'l_hip': {'raw': sides['left']}}
    return labels, face


def human_core_indices(topology, labels):
    """Drop only recognized finger subtrees when the remainder is the 22-joint body core."""
    names = list(topology['joint_names'])
    keep = [j for j, name in enumerate(names) if not labels.get(name, '').endswith(' finger')]
    if len(keep) != 22:
        return list(range(len(names)))
    kept = set(keep)
    if any(topology['parents'][j] >= 0 and topology['parents'][j] not in kept for j in keep):
        return list(range(len(names)))
    return keep

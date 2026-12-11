"""Bounded skin-weight smoothing over mesh edges, with welded UV seams."""
import numpy as np


def smooth_weights(positions, edges, weights, iterations=8):
    from scipy.sparse import coo_matrix
    positions = np.asarray(positions, dtype=float)
    weights = np.asarray(weights, dtype=float)
    edges = np.asarray(edges, dtype=int)
    if positions.shape != (len(weights), 3) or weights.ndim != 2 or not np.isfinite(positions).all() or not np.isfinite(weights).all() or np.any(weights < 0):
        raise ValueError('Invalid skin-weight input')
    if edges.ndim != 2 or edges.shape[1] != 2 or np.any(edges < 0) or np.any(edges >= len(weights)):
        raise ValueError('Invalid skin-weight mesh edges')
    if not 1 <= iterations <= 16:
        raise ValueError('Skin smoothing needs 1–16 iterations')
    scale = float(np.ptp(positions, axis=0).max())
    if not len(edges) or scale < 1e-8:
        return weights.copy()
    # glTF splits vertices at UV/material seams. Smooth their shared geometric
    # vertex together so the derived mesh cannot open cracks at those seams.
    _, inverse = np.unique(np.round(positions / (scale * 1e-7)).astype(np.int64), axis=0, return_inverse=True)
    count = int(inverse.max()) + 1
    totals = np.bincount(inverse, minlength=count)
    values = np.zeros((count, weights.shape[1]))
    np.add.at(values, inverse, weights)
    values /= totals[:, None]
    geometric = np.zeros((count, 3))
    np.add.at(geometric, inverse, positions)
    geometric /= totals[:, None]
    pairs = np.sort(inverse[edges], axis=1)
    pairs = np.unique(pairs[pairs[:, 0] != pairs[:, 1]], axis=0)
    distances = np.linalg.norm(geometric[pairs[:, 0]] - geometric[pairs[:, 1]], axis=-1)
    nearby = distances <= scale * .04
    pairs, distances = pairs[nearby], distances[nearby]
    strengths = np.exp(-(distances / (scale * .015))**2)
    rows = np.concatenate([pairs[:, 0], pairs[:, 1], np.arange(count)])
    cols = np.concatenate([pairs[:, 1], pairs[:, 0], np.arange(count)])
    data = np.concatenate([strengths, strengths, np.ones(count)])
    adjacency = coo_matrix((data, (rows, cols)), shape=(count, count)).tocsr()
    degree = np.asarray(adjacency.sum(axis=1))
    for _ in range(iterations):
        values = .5 * values + .5 * (adjacency @ values) / degree
    values = values[inverse]
    # Export glTF's four strongest influences explicitly rather than letting
    # the exporter choose a different normalization after truncation.
    if values.shape[1] > 4:
        strongest = np.argpartition(values, -4, axis=1)[:, -4:]
        bounded = np.zeros_like(values)
        np.put_along_axis(bounded, strongest, np.take_along_axis(values, strongest, axis=1), axis=1)
        values = bounded
    sums = values.sum(axis=1, keepdims=True)
    if np.any(sums <= 0):
        raise ValueError('Skin smoothing encountered unweighted vertices')
    return values / sums


def smooth_character_weights(armature):
    from data_process.utils.blender_rig import find_skinned_meshes
    bones = list(armature.data.bones.keys())
    changed = 0
    for mesh in find_skinned_meshes(armature):
        if len(mesh.data.vertices) > 1_000_000:
            raise ValueError('Skin smoothing supports at most one million vertices per mesh')
        groups = {mesh.vertex_groups[name].index: j for j, name in enumerate(bones) if name in mesh.vertex_groups}
        weights = np.zeros((len(mesh.data.vertices), len(bones)))
        for vertex in mesh.data.vertices:
            for group in vertex.groups:
                if group.group in groups:
                    weights[vertex.index, groups[group.group]] = group.weight
        result = smooth_weights([v.co[:] for v in mesh.data.vertices], [e.vertices[:] for e in mesh.data.edges], weights)
        for j, name in enumerate(bones):
            group = mesh.vertex_groups.get(name)
            indices = np.flatnonzero(result[:, j] > 0)
            if not group and len(indices):
                group = mesh.vertex_groups.new(name=name)
            if group:
                group.remove(list(range(len(result))))
                for index in indices:
                    group.add([int(index)], float(result[index, j]), 'REPLACE')
        changed += len(result)
    return changed

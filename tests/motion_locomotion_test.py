import importlib.util
from pathlib import Path
import unittest
import numpy as np

spec = importlib.util.spec_from_file_location('locomotion', Path(__file__).resolve().parents[1] / 'runtime/unimate/locomotion.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class LocomotionTests(unittest.TestCase):
    def setUp(self):
        self.rest = np.array([[0, 1, 0], [.1, 1, 0], [.1, .55, 0], [.1, .1, 0], [.1, 0, .15],
                              [-.1, 1, 0], [-.1, .55, 0], [-.1, .1, 0], [-.1, 0, .15]])
        self.top = dict(joint_names=[f'bone_{i}' for i in range(9)], parents=[-1, 0, 1, 2, 3, 0, 5, 6, 7], tpos_first_frame=self.rest)
        self.labels = {f'bone_{i}': side + ' ' + part
                       for side, start in [('left', 1), ('right', 5)]
                       for i, part in zip(range(start, start + 4), ['upper leg', 'lower leg', 'foot', 'toe'])}
        self.positions = np.tile(self.rest, (3, 1, 1))
        self.positions[:, 3] = [-.3, .5, .8]  # crossed, airborne, overextended
        self.positions[:, 4] = [-.3, .8, .8]  # inverted foot
        self.forward = np.tile([0, 0, 1], (3, 1))

    def solve(self, **kwargs):
        return module.constrain_locomotion(kwargs.get('positions', self.positions), self.top,
                                          kwargs.get('labels', self.labels), kwargs.get('forward', self.forward), kwargs.get('action', 'Walk'))

    def test_preserves_bone_lengths_and_bends_knees_forward(self):
        result, applied = self.solve()
        self.assertTrue(applied)
        for hip, knee, ankle, toe in [(1, 2, 3, 4), (5, 6, 7, 8)]:
            for a, b in [(hip, knee), (knee, ankle), (ankle, toe)]:
                np.testing.assert_allclose(np.linalg.norm(result[:, b] - result[:, a], axis=-1), np.linalg.norm(self.rest[b] - self.rest[a]), atol=1e-6)
            axis = result[:, ankle] - result[:, hip]
            axis /= np.linalg.norm(axis, axis=-1, keepdims=True)
            knee_delta = result[:, knee] - result[:, hip]
            projected = knee_delta - axis * np.sum(knee_delta * axis, axis=-1, keepdims=True)
            self.assertTrue(np.all(projected[:, 2] > 0))
            self.assertTrue(np.all(result[:, toe, 1] < result[:, ankle, 1]))
        self.assertTrue(np.all(result[:, 3, 0] > result[:, 7, 0]))
        np.testing.assert_allclose(np.minimum(result[:, 4, 1], result[:, 8, 1]), 0, atol=1e-6)
        np.testing.assert_array_equal(self.top['tpos_first_frame'], self.rest)

    def test_turning_rotates_constraints_with_facing(self):
        rotated = self.positions.copy()
        rotated[:, :, [0, 2]] = self.positions[:, :, [2, 0]] * [1, -1]
        result, _ = self.solve(positions=rotated, forward=np.tile([1, 0, 0], (3, 1)))
        reference, _ = self.solve()
        np.testing.assert_allclose(result[:, :, [0, 2]], reference[:, :, [2, 0]] * [1, -1], atol=1e-6)

    def test_ambiguous_labels_and_non_locomotion_preserve_targets(self):
        for labels, action in [({}, 'Walk'), (self.labels, 'Jump')]:
            result, applied = self.solve(labels=labels, action=action)
            self.assertFalse(applied)
            np.testing.assert_array_equal(result, self.positions)

    def test_invalid_facing_is_rejected(self):
        with self.assertRaises(ValueError):
            self.solve(forward=np.zeros((3, 3)))


if __name__ == '__main__':
    unittest.main()

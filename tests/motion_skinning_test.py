import importlib.util
from pathlib import Path
import unittest
import numpy as np

spec = importlib.util.spec_from_file_location('skinning', Path(__file__).resolve().parents[1] / 'runtime/unimate/skinning.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class SkinningTests(unittest.TestCase):
    def test_smooths_local_discontinuity_and_welds_uv_seams(self):
        positions = np.array([[0, 0, 0], [.001, 0, 0], [.002, 0, 0], [1, 0, 0], [.001, 0, 0]])
        edges = [[0, 1], [1, 2], [2, 3]]
        weights = np.array([[1, 0], [0, 1], [0, 1], [0, 1], [1, 0]], dtype=float)
        original = weights.copy()
        result = module.smooth_weights(positions, edges, weights)
        self.assertLess(np.linalg.norm(result[0] - result[1]), .2)
        np.testing.assert_allclose(result[1], result[4])
        np.testing.assert_allclose(result.sum(axis=1), 1)
        np.testing.assert_allclose(result[3], weights[3])
        np.testing.assert_array_equal(original, weights)

    def test_preserves_uniform_rigid_weights_and_four_influence_bound(self):
        positions = [[0, 0, 0], [.001, 0, 0], [1, 0, 0]]
        rigid = np.tile([1., 0., 0., 0., 0., 0.], (3, 1))
        np.testing.assert_allclose(module.smooth_weights(positions, [[0, 1]], rigid), rigid)
        blended = np.tile([.3, .3, .1, .1, .1, .1], (3, 1))
        result = module.smooth_weights(positions, [[0, 1]], blended)
        self.assertTrue(np.all((result > 0).sum(axis=1) <= 4))
        np.testing.assert_allclose(result.sum(axis=1), 1)

    def test_rejects_invalid_and_unweighted_skin(self):
        for weights in [[[0., 0.], [1., 0.]], [[np.nan, 0.], [1., 0.]], [[-1., 2.], [1., 0.]]]:
            with self.assertRaises(ValueError):
                module.smooth_weights([[0, 0, 0], [1, 0, 0]], [[0, 1]], weights)
        with self.assertRaises(ValueError):
            module.smooth_weights([[0, 0, 0], [1, 0, 0]], [[0, 2]], [[1], [1]])


if __name__ == '__main__':
    unittest.main()

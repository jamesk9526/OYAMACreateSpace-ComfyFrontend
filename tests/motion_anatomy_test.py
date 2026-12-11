import importlib.util
from pathlib import Path
import unittest
import numpy as np

spec = importlib.util.spec_from_file_location('anatomy', Path(__file__).resolve().parents[1] / 'runtime/unimate/anatomy.py')
anatomy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(anatomy)


class GuidanceTests(unittest.TestCase):
    def skeleton(self):
        positions = [[0,1,0], [.15,.95,0],[.15,.5,0],[.15,.1,0],[.15,0,.1],
                     [-.15,.95,0],[-.15,.5,0],[-.15,.1,0],[-.15,0,.1],
                     [0,1.2,0],[0,1.5,0],[0,1.7,0],[0,1.9,0],
                     [.3,1.5,0],[.5,1.3,0],[.8,1.1,0],[.95,1,0],
                     [-.3,1.5,0],[-.5,1.3,0],[-.8,1.1,0],[-.95,1,0]]
        return {'joint_names': [f'bone_{j}' for j in range(len(positions))],
                'parents': [-1,0,1,2,3,0,5,6,7,0,9,10,11,10,13,14,15,10,17,18,19],
                'tpos_first_frame': positions}

    def test_recognizes_leg_chains_and_hands_without_renaming(self):
        topology = self.skeleton()
        labels, face = anatomy.human_guidance(topology)
        self.assertEqual(labels['bone_2'], 'left lower leg')
        self.assertEqual(labels['bone_7'], 'right foot')
        self.assertEqual(labels['bone_16'], 'left hand')
        self.assertEqual(labels['bone_12'], 'head')
        self.assertEqual(face['r_hip']['raw'], 'bone_5')
        self.assertEqual(topology['joint_names'][2], 'bone_2')

    def test_preserves_semantic_names_and_rejects_unrecognized_skeleton(self):
        topology = self.skeleton()
        topology['joint_names'][2] = 'LeftShin'
        self.assertNotIn('LeftShin', anatomy.human_guidance(topology)[0])
        topology['tpos_first_frame'][7][1] = .8
        self.assertEqual(anatomy.human_guidance(topology), ({}, None))

    def test_narrow_shoulders_do_not_hide_the_chest_branch(self):
        topology = self.skeleton()
        topology['tpos_first_frame'][13][0] = .05
        topology['tpos_first_frame'][17][0] = -.05
        labels, _ = anatomy.human_guidance(topology)
        self.assertEqual(labels['bone_10'], 'chest')
        self.assertEqual(labels['bone_16'], 'left hand')

    def test_toe_direction_resolves_reverse_facing_and_ambiguous_feet_refuse(self):
        topology = self.skeleton()
        topology['tpos_first_frame'][4][2] = -.1
        topology['tpos_first_frame'][8][2] = -.1
        labels, face = anatomy.human_guidance(topology)
        self.assertEqual(labels['bone_2'], 'right lower leg')
        self.assertEqual(face['r_hip']['raw'], 'bone_1')
        topology['tpos_first_frame'][4][2] = 0
        topology['tpos_first_frame'][8][2] = 0
        self.assertEqual(anatomy.human_guidance(topology), ({}, None))

    def test_only_complete_body_core_drops_finger_subtrees(self):
        topology = self.skeleton()
        topology['joint_names'].extend(['bone_21', 'bone_22', 'bone_23'])
        topology['parents'].extend([12,16,20])
        self.assertEqual(anatomy.human_core_indices(topology, {'bone_22':'left finger', 'bone_23':'right finger'}), list(range(22)))
        self.assertEqual(anatomy.human_core_indices(topology, {'bone_22':'left finger'}), list(range(24)))
        topology['parents'][21] = 22
        self.assertEqual(anatomy.human_core_indices(topology, {'bone_22':'left finger', 'bone_23':'right finger'}), list(range(24)))


if __name__ == '__main__':
    unittest.main()

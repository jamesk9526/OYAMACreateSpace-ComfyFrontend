"""Inspect a real exported FBX in a clean Blender process for Electron checks."""
import sys
import json
from pathlib import Path
import bpy

source, report = sys.argv[sys.argv.index('--') + 1:]
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
bpy.ops.import_scene.fbx(filepath=source)
meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
armatures = [obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE']
for obj in armatures:
    obj.data.pose_position = 'REST'
bpy.context.view_layer.update()
graph = bpy.context.evaluated_depsgraph_get()
coordinates = []
for obj in meshes:
    evaluated = obj.evaluated_get(graph)
    geometry = evaluated.to_mesh()
    coordinates.extend(evaluated.matrix_world @ vertex.co for vertex in geometry.vertices)
    evaluated.to_mesh_clear()
Path(report).write_text(json.dumps({
    'meshes': len(meshes),
    'bones': sum(len(obj.data.bones) for obj in armatures),
    'heightCm': (max(vertex.z for vertex in coordinates) - min(vertex.z for vertex in coordinates)) * 100,
    'actions': len(bpy.data.actions),
    'fps': bpy.context.scene.render.fps,
    'durations': [(action.frame_range[1] - action.frame_range[0]) / bpy.context.scene.render.fps for action in bpy.data.actions],
    'uvMeshes': sum(bool(obj.data.uv_layers) for obj in meshes),
    'images': [image.filepath for image in bpy.data.images if image.type == 'IMAGE'],
    'morphMeshes': sum(bool(obj.data.shape_keys) for obj in meshes),
}))

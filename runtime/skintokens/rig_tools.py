"""Fixed, local Blender operations. Input/output paths are resolved by Electron main."""
import sys
import math
import json
from pathlib import Path
import bpy
from mathutils import Matrix

action, source, output, joint, *extra = sys.argv[sys.argv.index('--') + 1:]
options = json.loads(Path(extra[0]).read_text()) if extra else {}
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
fps = options.get('bakeFps', 30)
if fps not in {30, 60}:
    raise RuntimeError('Invalid animation bake rate')
scene.render.fps = fps  # Set before import: glTF seconds are converted to scene frames.
bpy.ops.import_scene.gltf(filepath=source)
armatures = [obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE']
if action == 'test' and not armatures:
    raise RuntimeError('Imported model contains no armature')
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0  # glTF distances are meters; FBX declares centimeters.
if action == 'test':
    matches = [(armature, armature.pose.bones.get(joint)) for armature in armatures]
    matches = [(armature, bone) for armature, bone in matches if bone is not None]
    if len(matches) != 1:
        raise RuntimeError('Test joint name is missing or ambiguous')
    armature, bone = matches[0]
    armature.animation_data_clear()
    bone.rotation_mode = 'XYZ'
    rest = bone.rotation_euler.copy()
    scene.frame_start, scene.frame_end = 1, 61
    for frame in range(1, 62):
        bone.rotation_euler = rest.copy()
        bone.rotation_euler.x += math.radians(15) * math.sin((frame - 1) * 2 * math.pi / 60)
        bone.keyframe_insert(data_path='rotation_euler', frame=frame, group=bone.name)
    armature.animation_data.action.name = 'Joint motion test (not AI)'
    scene.frame_set(1)
    bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', export_animations=True,
                              export_frame_range=True, export_force_sampling=True)
elif action == 'export':
    profile = options.get('profile', 'ue5')
    mesh_type = options.get('meshType', 'auto')
    if profile not in {'ue5', 'unity', 'blender'} or mesh_type not in {'auto', 'static', 'skeletal'}:
        raise RuntimeError('Unsupported FBX compatibility profile')
    if mesh_type == 'skeletal' and not armatures:
        raise RuntimeError('Skeletal export requires a weighted skeleton')
    # glTF's Blender importer creates mesh helpers for bone display. They are
    # viewport widgets, not source geometry, and must not affect height or FBX.
    bone_shapes = {bone.custom_shape for armature in armatures for bone in armature.pose.bones
                   if bone.custom_shape is not None}
    meshes = [obj for obj in scene.objects if obj.type == 'MESH' and obj not in bone_shapes]
    if not meshes:
        raise RuntimeError('Imported model contains no mesh geometry')
    if mesh_type == 'static':
        # Bake evaluated bind geometry before dropping bones and clips.
        for obj in armatures:
            obj.data.pose_position = 'REST'
        bpy.context.view_layer.update()
        graph = bpy.context.evaluated_depsgraph_get()
        for obj in meshes:
            evaluated = obj.evaluated_get(graph)
            geometry = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=graph)
            matrix = obj.matrix_world.copy()
            obj.modifiers.clear()
            obj.parent = None
            obj.matrix_world = matrix
            obj.data = geometry
            obj.vertex_groups.clear()
        armatures = []
    keep = options.get('keepPercent', 100) / 100.0
    if not .1 <= keep <= 1:
        raise RuntimeError('Invalid static mesh reduction')
    if armatures and keep < 1:
        raise RuntimeError('Polygon reduction is for static meshes only')
    for obj in meshes:
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        if keep < 1:
            modifier = obj.modifiers.new('UE5 polygon reduction', 'DECIMATE')
            modifier.ratio = keep
            modifier.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        if options.get('triangulate', True):
            modifier = obj.modifiers.new('UE5 triangulation', 'TRIANGULATE')
            if hasattr(modifier, 'keep_custom_normals'):
                modifier.keep_custom_normals = True
            # Refine bind geometry before skinning; never bake the posed armature.
            while obj.modifiers.find(modifier.name) > 0:
                bpy.ops.object.modifier_move_up(modifier=modifier.name)
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        if options.get('recalculateNormals', False):
            import bmesh
            if obj.data.has_custom_normals:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
            mesh = bmesh.new()
            mesh.from_mesh(obj.data)
            bmesh.ops.recalc_face_normals(mesh, faces=list(mesh.faces))
            mesh.to_mesh(obj.data)
            mesh.free()
            obj.data.update()
    height_cm = float(options.get('heightCm', 0))
    if not math.isfinite(height_cm) or not 0 <= height_cm <= 100000:
        raise RuntimeError('Invalid UE5 target height')
    # Some glTF skins contain bind transforms that change the visible size.
    # Measure evaluated rest geometry, not raw pre-skin vertices or a clip pose.
    pose_positions = [(obj, obj.data.pose_position) for obj in armatures]
    for obj, _ in pose_positions:
        obj.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    coordinates = []
    for obj in meshes:
        evaluated = obj.evaluated_get(graph)
        geometry = evaluated.to_mesh()
        try:
            coordinates.extend(evaluated.matrix_world @ vertex.co for vertex in geometry.vertices)
        finally:
            evaluated.to_mesh_clear()
    for obj, position in pose_positions:
        obj.data.pose_position = position
    bpy.context.view_layer.update()
    height = max(vertex.z for vertex in coordinates) - min(vertex.z for vertex in coordinates)
    if height_cm and height < 1e-8:
        raise RuntimeError('Cannot resize a model with zero height')
    factor = height_cm / height if height_cm else 100.0
    # Bake meters to centimeter coordinates, rather than relying on UE's optional
    # Convert Scene Unit setting (which is off in the legacy importer by default).
    scale = Matrix.Scale(factor, 4)
    for mesh in bpy.data.meshes:
        mesh.transform(scale, shape_keys=True)
    for armature in bpy.data.armatures:
        armature.transform(scale)
    for obj in scene.objects:
        obj.location *= factor
    for animation in bpy.data.actions:
        curves = []
        if hasattr(animation, 'layers'):
            for layer in animation.layers:
                for strip in layer.strips:
                    if hasattr(strip, 'channelbags'):
                        curves.extend(curve for bag in strip.channelbags for curve in bag.fcurves)
        if not curves and hasattr(animation, 'fcurves'):
            curves = list(animation.fcurves)
        for curve in curves:
            if curve.data_path.endswith('location'):
                for key in curve.keyframe_points:
                    key.co.y *= factor
                    key.handle_left.y *= factor
                    key.handle_right.y *= factor
    scene.unit_settings.scale_length = 0.01
    scene.frame_set(scene.frame_current)
    # glTF stashes clips in muted NLA tracks. FBX exports each unmuted strip as a take.
    include_animations = options.get('includeAnimations', True) and mesh_type != 'static'
    for obj in scene.objects:
        if not include_animations:
            obj.animation_data_clear()
            if obj.type == 'ARMATURE':
                for bone in obj.pose.bones:
                    bone.matrix_basis = Matrix.Identity(4)
        elif obj.animation_data:
            for track in obj.animation_data.nla_tracks:
                track.mute = False
                for strip in track.strips:
                    strip.mute = False
    # Packed glTF images have no filenames. FBX/UE needs a name to extract embedded bytes.
    external_textures = options.get('textureMode', 'embedded') == 'external'
    texture_directory = Path(output).parent / options.get('textureDirectory', 'model_textures')
    if external_textures:
        texture_directory.mkdir(parents=True, exist_ok=True)
    for index, image in enumerate(bpy.data.images):
        if image.packed_file:
            image.filepath_raw = str((texture_directory if external_textures else Path(output).parent) / f'texture_{index:03d}.png')
            image.file_format = 'PNG'
            image.save()
    # FBX supports direct image connections, not glTF's image × vertex-color node chain.
    # Vertex colors remain in the mesh; reproduce that multiplication in the UE material.
    for material in bpy.data.materials:
        if not material.node_tree:
            continue
        for shader in [node for node in material.node_tree.nodes if node.type == 'BSDF_PRINCIPLED']:
            socket = shader.inputs['Base Color']
            pending = [link.from_node for link in socket.links]
            seen = set()
            while pending:
                node = pending.pop()
                if node in seen:
                    continue
                seen.add(node)
                if node.type == 'TEX_IMAGE' and node.image:
                    material.node_tree.links.new(node.outputs['Color'], socket)
                    break
                pending.extend(link.from_node for input_socket in node.inputs for link in input_socket.links)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in meshes + armatures:
        obj.select_set(True)
    bpy.ops.export_scene.fbx(filepath=output, use_selection=True, object_types={'MESH', 'ARMATURE'},
        axis_forward='-Z' if profile == 'unity' else '-Y', axis_up='Y' if profile == 'unity' else 'Z', apply_unit_scale=True, apply_scale_options='FBX_SCALE_UNITS',
        use_tspace=options.get('exportTangents', False), use_mesh_modifiers=False,
        add_leaf_bones=False, use_armature_deform_only=False, bake_anim=include_animations,
        bake_anim_use_all_actions=False, bake_anim_use_nla_strips=True,
        bake_anim_step=1.0, bake_anim_simplify_factor=0.0, path_mode='RELATIVE' if external_textures else 'COPY', embed_textures=not external_textures, mesh_smooth_type='FACE')
else:
    raise RuntimeError('Unknown rig operation')
print('OYAMA rig operation complete')

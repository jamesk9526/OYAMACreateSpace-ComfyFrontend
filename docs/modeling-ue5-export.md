# Modeling FBX delivery for UE5

Every viewed managed GLB model has an **Export FBX** button in the Modeling composer: static models, skeletal models and animated models. Select a model from Assets or import a model with the existing source picker. The inspector's **FBX export · compatibility** section uses one persisted project draft. Export does not require SkinTokens or UniMate to be installed or running; it requires a locally installed Blender (4.5 preferred; the existing discovery also supports 5.1 and 4.2–4.4).

| Setting | Behavior |
| --- | --- |
| Export height, cm | Defaults to **180.544 cm**, matching the measured UE5 Manny template rest bounds. 0 explicitly retains source scale with meters baked to centimeter coordinates. A positive value sets total evaluated rest mesh height, uniformly scaling mesh, skeleton and animation translations. |
| Static polygons to keep, % | 10–100, default 100. Blender collapse decimation affects only static exports. A skeletal model with less than 100% is rejected to protect skin weights. |
| Triangulate for UE5 | Enabled by default; refines bind geometry before the armature modifier without baking a clip pose. |
| Recalculate export normals | Optional face-normal recalculation; default off to retain authored split normals. Review hard edges and shading in Unreal. |
| Export animations | Enabled by default. Off exports the static model or rest skeletal mesh without animation takes. |
| Compatibility profile | UE5 by default; UE5 / Blender use Z-up FBX metadata, Unity uses Y-up. All profiles declare centimeter FBX units; importers convert to their scene units. |
| Export mesh type | Auto retains source rig. Skeletal requires valid weights. Static bakes evaluated rest geometry, removes bones/clips/morph targets from the export copy and permits reduction. |
| Animation bake rate | 30 or 60 fps. Set before glTF import so clips retain their duration. |
| Texture delivery | Embed connected textures, or export a portable `<name>_textures` folder beside the FBX containing all packed images, including PBR maps that need manual shader wiring. Keep the folder beside the FBX when moving it. |
| Export tangents | Optional; requires UVs on every primitive and triangulation. |

All refinements apply to a separate FBX. Managed source GLBs remain unchanged. Main validates managed asset/project IDs and embedded geometry before opening the native save dialog. Blender runs a fixed packaged script with auto execution disabled, bounded options, a private temporary directory and a timeout. No paths or executable names are accepted from renderer settings. FBX uses centimeter coordinates, profile-specific axes, embedded or portable external textures and no generated leaf bones. Blender bone-display meshes are excluded from measurement and export.

Manual size accepts fractional centimeters and uniformly scales the mesh, skeleton and animation translations. **Mannequin height** resets to 180.544 cm; **Source size** explicitly restores the original scale. Compatibility inspection reports weighted joints, clip count, missing UVs and morph targets. Main repeats the inspection and rejects invalid skeletal, reduction, tangent and morph combinations before the save dialog. To preserve morph targets, disable triangulation, reduction and normal recalculation; export bypasses additional mesh modifiers. Choose Static to bake morph geometry instead.

UE5: choose Static or Skeletal import to match the export. Import normals/tangents if provided. Unity: use Convert Units and Scale Factor 1; arbitrary source skeletons use Generic Rig, with explicit avatar mapping required for Humanoid. Blender: FBX import converts the declared units and axes back to its scene convention. These profiles do not rename bones or pretend an arbitrary skeleton is a mannequin, Humanoid avatar or MetaHuman.

FBX does not reconstruct the entire glTF PBR graph. Base-color and connected normal textures import in the tested character; packed roughness/metallic/occlusion and vertex-color multiplication may need material work in UE5. Arbitrary skeletons retain their source topology and need explicit UE IK retargeting. Collision generation, LOD chains, remeshing, automatic retargeting and universal gait certification remain unfinished.

## Verification, 2026-10-01

- Typecheck/build, 11 focused unit checks and four Electron checks passed. The static export check runs real Blender, exercises 50% reduction and recalculated normals, cancellation and draft persistence after restart.
- A skeletal Electron regression imports the resulting FBX into a fresh Blender process: one source mesh, two bones, 180 cm height and no animation when disabled. The fixture's smaller height catches accidental inclusion of Blender's bone-display helpers.
- Real repaired character exported through the app with 180 cm height, triangulation and recalculated normals. UE 5.8.2's default Interchange importer produced a 180.00001 cm skeletal mesh, all 52 bones, embedded texture assets and the two-second Walk clip. The animation-off export imported with the same height/bones/textures and no clip. The static fixture imported at 180 cm with six triangles instead of twelve. Saved UE assets reopened in a separate engine process and the leg rotation changed during clip sampling.
- Actual app screenshots at 1440×900 and 1100×760 inspected; export controls and composer button fit the existing shell. Evidence is under ignored `artifacts/ue5-*`, `artifacts/unreal-ue5-export-*.json` and `artifacts/e2e/model-fbx-*`.
- Windows installer `2.0.0+20261001.232402` built. The packaged app successfully exported the real animated/rest character and refined static fixture; the skeletal reduction guard passed. Both packaged viewport screenshots inspected, and the packaged Blender script hash matches the checked source.

The generator workflow is unchanged; this slice does not complete the deferred Pixal3D live render gate or animation-quality milestones.

## Mannequin height default follow-up, 2026-10-01

The installed UE 5.8.2 Third Person template's `SKM_Manny_Simple` measures 180.543901678 cm in rest bounds. Both service and project export defaults now use 180.544 cm. Earlier unversioned drafts with the previous zero/source-scale default migrate once; custom heights remain intact, and a subsequent explicit zero choice survives restart. The inspector identifies the Manny default and allows fractional centimeters.

Ten focused unit checks and three Electron checks passed, including real Blender reimport at the untouched default height. The packaged app migrated the earlier zero default and exported the real 52-bone character without editing its height. Unreal imported it at 180.543998718 cm, within 0.0001 cm of the installed mannequin, retaining the two-second clip. Evidence: ignored `artifacts/ue5-mannequin-height.json`, `artifacts/ue5-mannequin-default-import.json`, and `artifacts/mannequin-default-*`. Installer: `2.0.0+20261002.001042` (UTC build date).

## References

- [Epic FBX Static Mesh Pipeline](https://dev.epicgames.com/documentation/unreal-engine/fbx-static-mesh-pipeline-in-unreal-engine?lang=en-US): triangulation and FBX delivery constraints.
- [Blender DecimateModifier](https://docs.blender.org/api/5.0/bpy.types.DecimateModifier.html): collapse ratio used for static refinement.
- [Epic StaticMesh Python API](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/StaticMesh?application_version=5.6): triangle count used by the isolated UE verification script.
- [Blender FBX export API](https://docs.blender.org/api/5.2/bpy.ops.export_scene.html): axis, unit, tangent, bake and texture options; applying mesh modifiers prevents shape-key export.
- [Unity model import settings](https://docs.unity3d.com/6000.0/Documentation/Manual/FBXImporter-Model.html): Convert Units, Scale Factor, axis conversion and blend shape handling.

## Manual size and compatibility follow-up, 2026-10-01

Eleven focused unit checks and three Electron checks passed. Real Blender reimports cover untouched mannequin height, custom 195.25 cm Unity-profile skeletal export at 60 fps with its two-second clip, and Blender-profile static conversion with no bones/clips. Main rejection checks confirm skeletal-on-static and tangent-without-UV errors occur before any save dialog. All settings persist after restart.

The real 52-bone character was exported through the application in all three profiles with external textures and tangents. UE5.8.2 imported the UE profile at 211.75 cm with 52 bones, external base/normal textures and a two-second clip. It also imported the Blender-profile static copy at 150.5 cm with 9,859 triangles instead of 19,719 and no animation. Unity-profile Blender round-trip retained 195.25 cm height, 52 bones, 60 fps, a two-second clip, UVs and working external texture paths. A separate real morph fixture reimported with its shape keys intact at 163.25 cm after the preflight-guided settings change.

Unity Editor 6000.4.8f1 is installed, but its batch import was blocked by missing Editor license / headless entitlement. Native Unity import acceptance remains open; the actual FBX round-trip does not claim to complete that check. Evidence is under ignored `artifacts/*-compatibility*`, `artifacts/unreal-compatibility-import.json`, `artifacts/morph-preserved-inspect.json`, and `artifacts/unity-create.log`.

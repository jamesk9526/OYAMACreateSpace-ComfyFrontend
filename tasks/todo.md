# CreateSpace expansion tasks

See `plan.md` for pinned source evidence, exact workflow semantics and the full backlog. Checked items are implemented. Common verification: `pnpm typecheck`, affected `pnpm test`, `pnpm build`; UI/IPC slices also require `pnpm test:e2e` and both reference viewport screenshots. Provider gates additionally require MCP validation and an app-driven live render with restart playback.

| ID | Task / acceptance | Depends on | Likely files / scope | Specific verification |
| --- | --- | --- | --- | --- |
| ✅ 01 | Shared upload/output types; bridge imports no H3 implementation types | Baseline | shared/modules.ts, main/modules.ts, main/comfy.ts, h3/workflow.ts (M) | Existing H3 tests and packaged playback remain valid |
| ✅ 02 | Registry-owned default/schema/readiness lookup; unknown module does not receive H3 settings | 01 | registry, stores, main modules, module tests (M) | Two mock module drafts survive switching/restart independently |
| ✅ 03 | Output-kind and save-node contracts collect image/audio/video without collecting previews/inputs | 01 | shared contracts, bridge, output tests (M) | Mixed history fixture resolves only declared nodes |
| ✅ 04 | ZImage Turbo compiler/model requirements and mock image output | 02,03 | zimage definition/workflow/main adapter/tests (M) | Missing-model/negative/seed/output mapping assertions |
| ✅ 05 | ZImage workspace + registration; persisted controls and managed image preview | 04 | zimage ui, registries, interaction tests (M) | Live Turbo image and restart preview |
| ✅ 06 | Asset-ID handoff command supports first frame and global record promotion | 05 | shared handoffs, main handler, preload, handoff tests (M) | Project access enforced; unrelated target fields retained |
| ✅ 07 | Add verified ZImage Base profile and variant-aware negative/CFG controls | 05 | zimage schema/compiler/ui/tests (M) | Base missing-model state and live render if installed |
| ✅ 08 | LTX Turbo graph/model contract, frame and dimension validation | 02,03 | ltx definition/workflow/adapter/tests (M) | T2V/I2V fixtures + MCP validation |
| ✅ 09 | LTX workspace, audio playback and ZImage handoff | 06,08 | ltx ui, registries, handoffs, e2e (M) | Live T2V/I2V with persisted independent drafts |
| ✅ 10 | LTX Quality graph and stage-aware progress | 09 | ltx workflow/ui, bridge events, tests (M) | Missing-upscaler error; live two-stage output |
| ✅ 11 | LTX MSR ordered slots, stage-correct guide placement and crop | 10 | ltx schema/compiler/ui/tests (M) | Quality guide attaches after upscale; installed-node gate; 25-frame real output |
| ✅ 12 | Main media probe/extraction service and packaged FFmpeg discovery | 06 | media service, shared metadata, IPC, media tests (M) | Variable-FPS, missing/audio-only and frame-boundary fixtures |
| ✅ 13 | Persist media metadata/derivation and non-destructive clipping | 12 | database migration, media clip service, asset controls/tests (M) | Originals unchanged; restart retains range and parent ID |
| ✅ 14 | Ripple single-pass compiler and readiness | 08,13 | ripple definition/workflow/adapter/tests (M) | Source span, frame grid, strengths and node29 output assertions |
| ✅ 15 | Ripple workspace with replacement image and upload-limit handling | 14 | ripple ui, upload service, registry, tests (M) | Real 49-frame edit with retained audio; packaged restart playback; oversize remedy is actionable |
| ✅ 16 | FireRed compiler/model variants and save-node mapping | 03,12 | photo-edit definition/workflow/adapter/tests (M) | Turbo/Quality/GGUF capability fixtures and MCP validation; installed safetensors routes rendered live |
| ✅ 17 | Photo Edit UI and Ripple round-trip handoff | 15,16 | photo-edit ui, handoff handler, registry, tests (M) | Real 512×320 edit returns dimensions/source intact; actual Ripple edit and packaged restart pass |
| ✅ 18 | Continue single last-frame beat with inherited context and assembly | 13 | continue schema/compiler/runner/tests (M) | 71-frame real joined output; source/beat audio correlation >0.995; variable-FPS/silent/short-audio fixtures |
| ✅ 19 | Continue workspace and managed source handoff | 18 | continue ui, registries, handoff tests (M) | Turbo/Native live generation, packaged seeking/playback and SQLite restart pass |
| ✅ 20 | Selected frame, trailing motion/audio and direct H3 AV latent reuse | 19 | continue schema/compiler/media/tests (M) | Turbo/Native frames and latents render live; repeated joined-result continuation uses its exact checkpoint; managed checkpoints and generated segments reopen after packaged restart |
| ✅ 21 | Versioned scripts/beats in SQLite; branch validation and stale descendants | 19 | continue domain, database migration, lineage/tests (M) | Cycles/forward references and stale saves rejected; edits invalidate dependent results while retaining media; restart passes |
| 22 | Beat sequence execution/export plus canonical continuity controls | 20,21 | continue ui/runner, job steps, e2e (M) | Execution/recovery/export, dialogue, audio carry, context length, per-beat camera, 0–24-frame blend, and owned character/location/wardrobe IDs verified. Visual identity substitution and prop bindings remain; selected source frame still anchors H3. |
| ✅ 23 | Ripple chunk planner and persisted parent/child jobs | 15,20 | ripple batch, job steps, migration/tests (M) | Tail padding/overlap boundaries, partial failure/recovery; independent of automatic Continue scripts |
| ✅ 24 | Ripple long-mode controls and audio-preserving assembly | 23 | ripple ui/runner, media assembly/tests (M) | Short multi-chunk fixture; cancellation leaves chunks |
| ✅ 25 | Persistent engine settings and Auto/Single/Split/Custom component GPU routing | Baseline | settings panel, shared routing, bridge/tests (M) | Server-advertised choices, exact job snapshots, installed-provider live renders and packaged restart |
| ✅ 26 | Custom H3/Continue steps in Turbo and Native profiles | 20 | schemas, compilers, inspectors/tests (S) | Retain manual values across profile/default switches; real execution history and restart playback |
| ✅ 27 | Pinned FFmpeg/ffprobe Windows x64 private bundle with DLLs and notices | 12 | media manifest, packaging/build, diagnostics (M) | Verified archive digest; packaged probe/extract/clip with no FFmpeg on PATH |
| 28 | GPU residency/sequential strategy, memory budgets, CPU fallback and optional preload | 25 | engine routing, capability adapters/tests (M) | Actual model-size budgets, explicit overcommit, supported runtime nodes and real render; GPU selectors alone do not complete this |
| 29 | Diffusion/encoder overrides, two user LoRAs, Turbo 4 and named generation defaults/presets | 25,26 | schemas, model selection, compiler/tests (M) | Snapshot exact models/adapters, preserve authored text/media, reject missing stacks and render each enabled recipe |
| 30 | Attention backends, cache/tau settings, fixed-seed A/B quality and persisted benchmarks | 29 | diagnostic module, engine contracts/tests (M) | Installed-node compatibility, dedicated jobs, output comparison and recorded provenance |
| 31 | Reference prep, crop/fitting, roles/locks and revisable video-reference ranges | 13,17 | reference tools, media transforms/tests (M) | Managed derived assets, preserved originals, conflict checks and native workflow validation |
| 32 | Character Studio, five angles/turntable, approved identity sets and rich location records | 31 | library schemas, character/location tools/tests (M) | Real ZImage master and H3 turntable, exact frame-index extraction, manual approval, stale-selection fallback and global reuse verified. Live H3 turntable turned only partway; five verified viewpoints and view-quality acceptance remain. |
| 33 | Hair, wardrobe and accessory libraries with owned reusable character bindings (Wardrobe slice delivered; task still open) | 32 | reusable record schemas/library/tools (M) | Wardrobe global records, managed images, character binding, ZImage sheet handoff and live H3 use verified. Hair/accessories, direct approval and vision analysis pending. |
| 34 | Ollama/LM Studio discovery, prompt help and authored-field-safe vision descriptions | Baseline | typed main provider, suggestion UI/tests (M) | Connection health, cancellation, explicit apply and no implicit authored-field overwrite |
| 35 | Scene Composer, timed/audio plans, scene conflicts and Scratchpad constraints | 31,34 | pure scene compiler, workspace UI/tests (M) | Target-specific handoff, dialogue/speaker timing, locks and prompt-audit fixtures |
| 36 | ACE-Step 1.5 and MiniMax Music 3 as separate audio modules | 03,12 | each provider schema/UI/compiler/main/tests (M each) | Installed models/nodes, real generated audio, managed FLAC/MP3 playback and packaged restart |
| 37 | H3 refinement and H3/LTX latent upscale; experimental RTX frame upscale | 12,20 | independent post-process routes/tests (M each) | Original audio/exact frame count, source lineage and real output; unsupported alternatives unavailable |
| 38 | Minimal movie assembly, then tracks/trim/reorder/titles/mute/lock/sync-lock/export | 18,22 | movie module/media assembly/tests (M) | Explicit timeline invariants, synchronized export and non-destructive source media |
| 39 | Production planning contracts, scene/shot casting/location handoff and continuity | 32,35,38 | planner schemas and handoffs/tests (M) | Production bible and shot dependencies; current source contracts do not prove a complete planner |
| 40 | Clip Master bookmarks/bulk export, comparison, search/help and user prompt presets | 13 | bounded utility modules/tests (M each) | Saved frame positions, synchronized comparisons, keyboard search and independently persisted user presets |
| 41 | Model-folder indexing, safe storage relocation, workflow export and UI scale | 25 | typed main settings/files + diagnostics (M) | Explicit owned paths, relocation verification/restart and export redaction; no style redesign |
| 42 | Optional token-protected LAN companion and explicit legacy import/reset tools | Baseline | separate transport/import modules (M each) | Scoped tokens/rotation; import preview/backups and managed copies; explicit destructive reset |
| 43 | Public redistribution corresponding-source package for bundled FFmpeg/dependencies | 27 | pinned source/licenses/build recipes (M) | Complete exact-binary source archive alongside public download; upstream links alone insufficient |

## Checkpoints

- [x] 01–07: H3 regression passes; ZImage usable; image output and handoffs establish second-provider modularity.
- [x] 08–11: LTX T2V/I2V plus validated installed optional profiles; unavailable profiles show exact requirements. Real Turbo T2V, Quality I2V and Quality+MSR I2V completed through the app with H.264/AAC outputs. MSR output cropped to the requested 25 frames.
- [x] 12–13 foundation: media probe, frame extraction, non-destructive clipping, SQLite derivation metadata and Assets controls work against a real LTX output and survive app restart. The current task 27 package bundles pinned FFmpeg/ffprobe; earlier delivery checkpoints used PATH.
- [x] 12–17: Ripple and Photo Edit complete a non-destructive round trip with source audio preserved. FireRed Turbo (zero/two references) and Quality (one reference) render real PNGs. GGUF remains fixture-verified until its model is installed. All edited images and the actual edited Ripple video reopen in the packaged app.
- [x] 18–19: Continue last-frame single beat works in Turbo and Native, saving raw and joined media with source lineage. Both real 71-frame H.264/AAC outputs seek into the generated beat after packaged restart. `build.bat` passes 34 unit/8 Electron checks and creates version `2.0.0+20260927.030220`.
- [x] Continue selected-lineage execution: two real beats rendered in order, retained AAC audio and 110 frames; packaged restart reopened and sought into the second beat. Mock branch/restart/cancel/resume checks pass.
- [x] Task 22 continuity slice: script-level dialogue guidance, prior-audio carry/mute and context length are canonical; camera direction is authored per beat. Real two-beat output and packaged restart pass; source mute measures −91 dB and generated beat −16.4 dB.
- [ ] 18–22: Implement measured audio/video blend frames and per-beat owned character/location replacements; wardrobe/prop records depend on tasks 32–33.
- [x] 23–24: Ripple batches recover without duplicate renders; final Windows package includes working media tools. See the settings/media delivery checkpoint below.

## Current interface and continuation slice

- [x] Shared resolution controls: 15 aspect presets, landscape/portrait/square, aspect locking and aligned size presets across all six generators. Settings remain in each canonical module draft.
- [x] Compact tool/category switcher in the existing menu bar; inspector modes and persisted drafts stay synchronized.
- [x] H3/Continue decoded live previews using the installed `MiniMaxH3LivePreview` node. Preview payloads are bounded, prompt-scoped and transient; final assets retain their existing output-node contract.
- [x] Repair legacy H3 Text to Video drafts with attached character/location/reference media by restoring Ref2VA. Explicit Text/Image choices deactivate stored reference/record attachments while preserving authored data. Bottom tabs/actions follow the active mode.
- [x] Application log workspace: app/runtime/Comfy/GPU information, searchable level filters, persistent rotated logs, renderer/IPC/job errors and redacted diagnostic export.
- [x] Selected-frame Continue in Turbo and Native. A 0.5-second selection retains 13 source frames and appends all 22 generated frames: 35 frames, 1.458333 seconds, H.264/AAC at 24 FPS.
- [x] Task 21 script storage and planning UI: original/previous/earlier-beat sources, optimistic revisions, validation, source ownership and stale descendants. Rendering controls remain unavailable.
- [x] Delivery verification: `build.bat` passed typecheck, 45 unit tests and 10 Electron checks; installer `2.0.0+20260927.055934` was built. All six real H3/Continue outputs reopened, probed and sought in the packaged app. Controls, logs, live previews and script planning were visually inspected at 1440×900 and 1100×760. Installed-app legacy state was reproduced with an isolated synthetic character-media fixture rather than copying private project data.
- [x] Ref2VA Maximum identity detail exposes native maximum reference sizing and its cost constraints; selection persists across restart.
- [x] Shared `//` prompt library: 86 parts across eight categories, search/filter, keyboard/mouse insertion at the cursor, Escape dismissal and persisted canonical prompt text, including script beats.
- [x] Task 20 final delivery: real Turbo/Native last-frame, selected-frame, motion-frame and trailing AV latent renders passed. Compatible H3 checkpoints persist on raw/joined assets; Auto selected direct latent reuse and a second continuation reused its joined source checkpoint. All 13 checkpointed outputs reopened and sought into their generated segments in packaged build `2.0.0+20260927.153206`.
- [x] Task 20 delivery: `build.bat` passed typecheck, 54 unit tests and 11 Electron checks and created installer `2.0.0+20260927.153206`. Seventeen real outputs exercised the changed H3/Continue routes; both required viewport screenshots were inspected. Queue/history gaps reconcile the original known prompt without duplicate generation.
- [x] Task 22 execution slice: saved scripts render selected ancestry in order, reuse valid completed ancestors, retain completed beats across restart/cancellation, reject uncertain resubmission and export the final joined video. A live restart while beat 2 was queued retained both original ComfyUI prompt IDs; its 110-frame/4.583333 s AAC output seeks after packaged restart.
- [x] Task 22 dialogue guidance, audio carry, editable context length and per-beat camera direction persist across script edits and reach real child jobs. Missing cached beat assets regenerate safely; legacy scripts without continuity fields retain their prior behavior.
- [ ] Task 22 blend frames and owner-validated character/location changes remain; wardrobe/prop replacements follow tasks 32–33. Dialogue is guidance to the model, not a strict speech-removal guarantee.
- [x] Tasks 23–24 long Ripple chunks, retained source audio, cancellation/recovery, exact final trimming and packaged restart are implemented. Windows x64 includes working pinned FFmpeg/ffprobe; clean-PATH checks pass. A fresh Windows VM install and public source distribution are separate release gates.
- [x] continuation slice passed - 1 passed in e2e testing. retains source audio and video latents for information sent thru the DiT model.
- [ ] Next Continue slice: specify blend frame-count/duration and audio crossfade invariants before adding controls.

## Settings and media delivery

- [x] H3/Continue live-preview settings: 1–32 decoded frames per update and 1–60 FPS playback, persisted globally and copied into each new job snapshot. The per-workspace switch still controls whether previews run. Existing jobs retain their submitted preview settings. MCP validated the 6-frame/48-FPS graph without warnings; app-driven H3 and Continue renders each delivered 33 decoded preview events, wrote 39/71-frame H.264/AAC results, and reopened and sought in the packaged app with FFmpeg off PATH. `build.bat` passed 68 unit and 14 Electron tests; both viewport screenshots were inspected. Installer: `2.0.0+20260927.225402`.

- [x] Settings connection save/test, live node/model/device refresh, queue counts, GPU memory and Auto/Single/Split/Custom component placement. Device choices come from server capabilities; unsupported requests fail before upload. Existing jobs retain their endpoint/routing snapshot.
- [x] H3 and Continue manual Turbo/Native sampling steps with preserved authored values and profile-default toggles. Actual server history confirms custom counts and four component selectors. Turbo/Native direct-latent repeat runs use unique job-scoped server checkpoints with overwrite disabled.
- [x] Ripple long-mode planner/runner: bounded chunks, padded final tail, overlap blend/cut, exact output trim, retained original audio, parent/child recovery and explicit resume. SQLite migration 5 retains old lineage and permits Ripple derivations.
- [x] Pinned FFmpeg/ffprobe 8.1.3 x64 bundle, shared DLLs, GPL notices, version/manifest self-checks and interrupted extraction recovery. Packaged probe/frame/clip operations work with FFmpeg absent from PATH. Synthetic bundled-tool fixtures cover overlaps, padding, silent/short audio and cancellation.
- [x] `build.bat` passed frozen-lockfile install, typecheck, 64 unit tests and 13 Electron checks; built private installer `2.0.0+20260927.165304`. Real outputs reopen and seek in the package. Both required settings/Ripple/custom-step viewport screenshots were inspected.
- [ ] Task 22 blend and owned replacement controls are the next core workflow slices. Tasks 28–43 retain all functional gaps from the source inventory, including public corresponding-source distribution. Fresh Windows VM installation remains unverified.
- [x] `build.bat` passed frozen install, typecheck, 65 unit tests and 14 Electron checks; installer `2.0.0+20260927.182046` built. Electron cancellation/resume and real mid-render restart passed. Script UI screenshots at 1440×900 and 1100×760 were inspected.
- [x] Full bug/gap run: format check, frozen install, typecheck, 67 unit and 14 Electron tests passed; FFmpeg audio carry/mute fixture and real app sequence passed. App log has no new errors after the live continuity render. Packaged build `2.0.0+20260927.210356` reopened and sought the real output with FFmpeg off PATH; both script viewports were inspected.

## Retained follow-on backlog

Split each into bounded tasks before implementation using the same acceptance/verification format:

- [ ] Reference tools and Character Studio: ZImage master, H3 turntable, five-angle extraction, reference sets, wardrobe/hair/accessory records.
- [ ] ACE-Step 1.5 and MiniMax Music 3 as separate modules with real audio-output tests.
- [ ] LTX latent 2x upscale; retain original audio/frame count and record parent asset.
- [ ] Local Ollama/LM Studio assistance, authored-field-safe reference descriptions, scene composer and scratchpad.
- [ ] Advanced GPU memory strategies/model overrides, user LoRAs, encoder selection, attention/quality diagnostics and additional preview stages. Core component placement is task 25, implemented.
- [ ] Minimal movie assembly then timeline functions; explicit locked-track/trim/export tests.
- [ ] Optional LAN companion and explicit legacy import, each with separate security/data review.
- [ ] Tiny H3 live-preview decoder compatibility: the installed node uses latent2RGB fallback for its current TAE weights; final-VAE preview fidelity is not verified.
- [ ] Flux, WAN, Qwen and Workflow Lab remain in scope; require concrete workflow audit before implementation.
- [x] Movie foundation: persistent imported media, drag-to-timeline, frame timecode, live preview scrubbing, timeline zoom, split/delete controls, two-axis preview fit and global inspector collapse.
- [ ] Movie editing: trim handles, multi-track add/reorder, ripple edit, snapping guides, undo/redo, keyboard map, clip properties and audio meters.
- [ ] Movie delivery: titles/transitions, proxy media, validated export presets, real FFmpeg assembly, cancellation/recovery and packaged restart verification.
- [ ] Modular panels phase 2: typed panel registry, dock/drop layout tree, persisted workspace layouts and safe reset.
- [ ] Modular panels phase 3: typed Electron panel windows, cross-monitor bounds recovery, focus/close lifecycle and automatic redocking.
- [x] Movie editing slice: source-aware trim handles, clip start/in/duration properties, mute/volume/lock controls, frame-grid placement, magnetic edge snapping, timeline-clock playback and separate audio-track preview.
- [ ] Movie editing continuation: add multiple video/audio tracks, undo/redo, ripple editing, audio meters and collision/layering controls; verify mixed-source playback and export.
- [x] Video generator audit slice: H3 mode/profile readiness now checks its required models and nodes; Continue single-beat dialogue/audio fields are visible and canonical. See `docs/video-generator-audit.md`.
- [ ] Video generator audit continuation: expose and validate LTX Quality refinement seed, test real single-beat Continue continuity, then review each generator route against installed nodes and application-driven renders.
- [x] Continue control/blend implementation slice: compact timing and source summary, script lineage/result state, Advanced controls and a 0–24-frame video/audio seam crossfade. Existing drafts default to zero overlap. A real application-driven 256×256 last-frame beat completed on ComfyUI; an initial FFmpeg xfade metadata failure was repaired and the saved raw beat recovered without resubmission. Its managed joined result has 64 frames at 24 FPS, 2.666667 seconds, H.264/AAC with 2.666-second audio, and reopened in a new app process. The packaged installer restart gate and remaining owner-validated replacements remain open for task 22.
- [ ] Shared layout phase 2 continuation: per-workspace persisted width/collapse/composer size and left/right dock swap are implemented. Saved wide docks now cap to the current viewport while retaining their requested widths; the Electron test verifies a usable center at 1100px. Finish the typed multi-panel drop tree, queue/preview relocation, detached windows, missing-display recovery and keyboard docking checks before closing modular panel tasks.
- [x] H3 control audit slice: compact preflight shows active mode/profile, effective steps, requested and encoded duration, inputs, preview availability and output streams.
- [ ] Ripple/Photo Edit control continuation: single-pass source In frame feeds managed source preparation and FireRed frame extraction; Out is derived from duration/frame grid. Chunk plan/recovery and selected Photo Edit result metadata are visible. A real nonzero-In Ripple edit completed through the app at 256×256, 49 frames/24 FPS, H.264/AAC, 2.041667 seconds; a new app process probed the managed output. Packaged installer restart and fuller source/result review remain open.

## In-place image creation and library thumbnails

- [x] Character, Wardrobe and Location editors have guided ZImage generation with purpose-specific prompts, editable sampling, exact persisted job tracking, preview and explicit Use approval. New records save before generation; completed candidates return after close or restart without uncertain resubmission.
- [x] Assets/References can generate into the current project. Character/Wardrobe existing ZImage outputs and H3 turntables use visual selection. Use promotes/attaches owned record images and preserves unselected outputs in project Assets.
- [x] Cached bounded image thumbnails and video stills, missing/decode placeholders, row/grid previews, and default/explicit validated record covers. Full-resolution detail previews remain available.
- [x] Comfy MCP validated the Turbo graph; a real application-driven Character image completed, was approved, and reopened after app restart. Both required viewport screenshots were inspected. `build.bat` passed 79 unit tests and 21 Electron checks (four live-only checks skipped); installer `2.0.0+20260929.205335` built.
- [ ] Task 32 five-view visual-quality acceptance and task 33 hair/accessory libraries remain separate open work.

## Shell rail removal

- [x] Removed the redundant icon rail and reclaimed its grid width. Settings uses File > Settings in the existing top menu; Alt focuses File and Alt+F opens it. Typecheck/build and both focused Electron settings/layout checks passed. Screenshots at 1440x900 and 1100x760 were inspected.
- [ ] Full unit suite remains at 78 passed / 1 failed: the generator resolution-lock default assertion in tests/resolution.test.ts includes the concurrently added Modeling definition, which returns undefined. Preserved the Modeling work and the assertion.

## Modeling: image to 3D

- [x] Separate Modeling module with Character/Asset modes, Realistic/Animated looks, editable guided ZImage source creation, project/global image selection and compact shell controls.
- [x] Pixal3D schema/compiler/main adapter and explicit registries; managed GLB output, orbit preview and export; foreign/missing/non-image input validation; model exclusion from H3/Movie.
- [x] Typecheck/build, 83 unit tests and focused Modeling/shared asset/media/movie Electron checks. Comfy MCP graph validation passed with zero errors/warnings. Both Modeling control viewport screenshots inspected.
- [ ] Real application-driven Pixal3D output, embedded PBR/material inspection, visible result at both sizes, export and restart reopening. Existing render is being observed without resubmission.
- [ ] Multi-view image inputs, character rigging/animation, game-engine-specific asset validation and export presets.
- [ ] Modeling live gate intentionally pending at user request: Pixal3D prompt 5a7308c0-b14c-4b35-8d2a-b97afd118b6b was interrupted during texture baking; no saved GLB. Do not automatically retry.

### Modeling preview and turnaround (2026-09-30)
- [x] Fix managed GLB fetch permissions; view, rotate and reopen an existing real textured model. Embedded-texture Electron regression passes.
- [x] Match single-view Comfy mesh/PBR settings, separate seeds and defaults; preserve source/mode/look when applying the preset. Changed graph validates through Comfy MCP.
- [ ] Real render/export/restart for the changed Pixal3D graph remains pending by user request.
- [x] LTX experimental turnaround mode, managed Modeling input handoff, orbit direction, saved drafts and Save 4 views with lineage.
- [x] Real LTX turnaround submission, stream/duration probing, extracted-frame inspection and restart decode. Focused Electron checks and both control viewport screenshots pass.
- [ ] Reliable full 360-degree orbit without pose/geometry drift and character-case live verification. Current samples are not certified camera angles. Reviewed multiview conditioning is implemented and verified in the 2026-10-01 section below.
- [x] Local automatic/manual prompt augmentation, A/T/no pose, view/background/lighting and asset category controls; shared canonical fields, editable ZImage prompt, submission/restart tests and both dialog viewport screenshots. Other library image creators retain their behavior.

### Standalone SkinTokens (2026-09-30)
- [x] Settings auto setup / repair, status, bounded worker logs, readiness checks and cancellation; isolated Ubuntu / WSL Python/CUDA environment, pinned upstream source and inference model downloads, independently of ComfyUI.
- [x] Modeling managed GLB input, GPU choice, existing-skeleton skinning / voxel cleanup controls, texture-and-scale transfer, managed rigged output and bone-count preview. Draft options and viewed model selection persist.
- [x] Real app setup and RTX 3090 inference on upstream giraffe: 21,636 triangles, 47 joints, vertex skinning and two embedded images; visible at both required sizes. No ComfyUI workflow was submitted.
- [x] Typecheck/build, 8 focused unit tests, security-patch idempotence test and 3 focused Electron interaction checks. Settings and Modeling screenshots inspected at 1440×900 and 1100×760.
- [x] Packaged restart reopens the real rigged model; vertex skinning and embedded images inspected. Worker cancellation and installed-runtime recheck passed in the packaged application.
- [ ] Human-character quality checks, GPU 1 inference, existing-skeleton and voxel-cleanup live cases; automatic Unreal IK retargeting. Experimental UniMate AI generation is covered below. FBX import/export and clip playback are covered by the following delivery slice.

### Rig testing and Unreal delivery (2026-09-30)
- [x] Managed rig inspection, joint/weighted primitive/clip counts, clear completed SkinTokens status without deleting assets, separate two-second joint-motion test output.
- [x] GLB animation selection/play/pause/scrub/rest reset and skeleton overlay; rigged GLB export and standalone Blender Unreal FBX export with clips, base textures, vertex colors and baked centimeter coordinates.
- [x] Real app joint test and deformation playback on the 47-joint SkinTokens giraffe; FBX imported in Unreal 5.8.2 with 47 bones, two-second animation, embedded textures and 351.07 cm height. Saved Unreal assets reopened and joint rotation inspected. Both app viewport screenshots inspected.
- [x] Local AI motion research and upstream code audit: UniMate preferred experimental custom-topology candidate; HY-Motion human-only alternative; AnyTop / SinMDM constraints recorded in docs/modeling-animation.md.
- [x] Typecheck/build, 10 focused unit checks and four Electron regressions passed; Windows installer `2.0.0+20260930.211017` built. Packaged app real joint test, playback, GLB / FBX export and completed-status clearing passed; both packaged viewport screenshots inspected. A new packaged process reopened and played the saved animated rig.
- [x] UniMate isolated auto setup, pinned rest-only custom-rig inference, anatomical joint labels, managed original-scale animated GLBs, 16 action/custom prompt presets, GPU/seed/guidance/in-place/loop controls, cancellation and clear status. Real Walk / Run inference, playback and app FBX export passed on the 47-joint giraffe; UE 5.8.2 imports the AI Run clip with textures and centimeter scale.
- [x] UniMate typecheck, 12 focused unit tests and four Electron regressions; installer `2.0.0+20260930.221330`. Packaged AI playback/GLB/FBX export, installed runtime check, owned generation cancellation and status clear retain saved assets. UE AI clip reopened with changing shoulder rotations. Both packaged viewport screenshots inspected.
- [ ] Natural gait/foot-contact quality, human/other rig live cases, GPU 1 inference, longer/batched motion and automatic IK retargeting. Current model remains experimental; generic-bone giraffe legs need review.
- [ ] Human rig quality, multiple-clip FBX / new Interchange importer cases, full PBR shader reconstruction and automatic Unreal IK retargeting. Separate previous SkinTokens GPU / existing-skeleton cases remain open.

### Ref2VA attachment visibility (2026-09-30)
- [x] H3 Character/Reference pickers show managed thumbnails, selected states and active record-media counts. Properties lists the deduplicated attached media, source records and image/video/audio ordering; unavailable media and selected records without media are explicit. Uses existing canonical draft and approved-media fallback; workflow/compiler unchanged.
- [x] Typecheck/build, 15 focused workflow/readiness/record-media unit tests and 2 Electron attachment/Character Studio checks passed. Attachment deduplication, detach and restart persistence verified; screenshots inspected at 1440x900 and 1100x760. Mock UI checks do not establish a new live-generation milestone.

### Local runtime startup readiness (2026-09-30)
- [x] Normal app startup checks SkinTokens and UniMate in the background, using their existing main-owned check operations. No installation/download or generation is started. Window startup continues independently; mock UI tests retain explicit runtime operations. Existing shutdown/cancellation and worker locks remain active.
- [x] Typecheck, five focused unit tests and two Electron regressions passed; installer `2.0.0+20260930.232348` built. Real packaged startup and restart automatically verified both installed runtimes and detected both GPUs without opening Settings.

### Human Walk calibration (2026-09-30)
- [x] Diagnose the reported 52-joint black/red character with loop disabled; compare saved predicted features using FK and position IK. Add canonical IK/FK controls, conservative human anatomy/facing guidance, manual overrides and recognized 22-body-joint conditioning while preserving the full exported skeleton.
- [x] Real app inference, packaged playback/restart, GLB/FBX export and both viewport screenshots; typecheck, nine focused unit tests, five Python anatomy checks and two Electron regressions. Installer `2.0.0+20260930.235244`; UE5.8.2 imports the latest Walk with 52 bones, two-second clip, textures and source-matching 99.63454 cm height.
- [x] Revise Walk/Run movement prompts and research local human alternatives HY-Motion, MDM and GVHMR with hardware, retargeting and license constraints.
- [ ] Natural gait certification, grounded feet/foot locking, knee pole control and revised-prompt live quality comparisons. Reduced reconstruction error does not establish a universally fixed limp.
- [ ] Evaluate and integrate a human-specific alternative; HY-Motion is not installed, and automatic Unreal IK retargeting remains pending.

### Human deformation repair (2026-09-30)
- [x] Independently compare exported bone transforms with the reconstructed skeleton; isolate crossed/inverted leg targets and adjacent shoulder weight discontinuities on the reported 52-bone character.
- [x] Canonical Human IK reconstruction option with recognized Walk/Run limb constraints and safe ordinary-IK fallback; independent optional local weight smoothing with UV-seam consistency, four normalized influences and original asset retention.
- [x] Nine affected TypeScript checks, twelve Python motion checks, two Electron regressions, typecheck/build; real app-driven RTX 3090 Walk with both repairs, managed two-second GLB, restart playback and both viewport screenshot inspections. Sampled deformation improves substantially, but is not eliminated.
- [ ] Natural gait acceptance, full foot locking, temporal limb-twist control, new Run/other-rig live cases and game-ready weight acceptance. Existing animation clips must be regenerated to use the repairs; previous sources and clips are retained.
- [x] Installer `2.0.0+20261001.025646` built; packaged application reopens and plays the repaired 52-bone/two-second managed clip across fresh processes, retains both repair settings and checks the installed runtime. Production project assets remain untouched.

### All-model FBX export and UE5 refinement (2026-10-01)
- [x] Always-visible composer FBX button for viewed static, skeletal and animated models; canonical persisted UE5 inspector settings, bounded main-owned Blender conversion, source-preserving export.
- [x] Centimeter height, static-only polygon reduction, triangulation, optional normal recalculation and animation inclusion; bone-display helpers excluded from geometry and scale measurement.
- [x] Typecheck/build, 11 focused unit checks, four Electron checks and both actual viewport screenshots inspected. Real Blender reimport guards source mesh count, rest height, bones and animation omission.
- [x] Real app exports imported/reopened in UE5.8.2 with Interchange: 180 cm static mesh reduced from 12 to 6 triangles; 52-bone character with textures and two-second Walk; matching skeletal export without a clip.
- [ ] Collision presets, LOD chains, remeshing, full PBR material reconstruction, automatic Unreal IK retargeting and additional arbitrary-model/importer acceptance cases. Earlier animation/gait and Pixal3D gates remain open.
- [x] Installer `2.0.0+20261001.232402` built; packaged static, animated and rest skeletal FBX exports passed with both viewport screenshots inspected. Packaged Blender script matches source.

- [x] UE5 mannequin-height default: measured Manny rest height 180.543902 cm; default 180.544 cm in service/drafts, one-time migration of old zero defaults, custom/explicit source-scale persistence. Ten unit checks, three Electron checks and packaged export passed; real UE import/reopen matches within 0.0001 cm, retaining bones/clip. Installer 2.0.0+20261002.001042 built; both packaged viewport screenshots inspected.

### Manual size and FBX compatibility (2026-10-01)
- [x] Fractional manual height and source/mannequin reset actions; persisted UE5 / Unity / Blender profiles, auto / static / skeletal modes, 30/60 fps, embedded / portable external textures and UV-dependent tangents.
- [x] Main-owned preflight before save dialog; weighted skeleton, static reduction, UV/tangent and morph checks. Static conversion bakes rest geometry and strips bones/clips; safe modifier settings preserve morphs.
- [x] Eleven unit checks, three Electron checks, build/typecheck and packaged all-profile real exports passed. UE5 imported custom 211.75 cm / 52-bone / two-second character and 150.5 cm / 9,859-triangle static copy with external textures. Blender round-trip verifies Unity profile at 195.25 cm, 60 fps, bones, UVs, textures and two-second clip; real morph fixture preserved shapes at 163.25 cm. Both packaged viewport screenshots inspected.
- [ ] Native Unity Editor import acceptance: installed 6000.4.8f1 lacks valid Editor license / headless entitlement. Humanoid avatar mapping, automatic IK retargeting, universal morph-animation / PBR acceptance, collision and LOD tools remain open.
- [x] Installer 2.0.0+20261002.002944 built and packaged exports verified; production assets retained.

### Automated Modeling turnaround and reviewed multiview (2026-10-01)
- [x] Modeling inspector panel with canonical high-resolution LTX quality settings, automatic source-image use, main-owned exact-frame PNG extraction and resumable candidate lineage.
- [x] Manual video/frame selection and reviewed front/left/back/right inputs; true Pixal3D multiview conditioning with separate masked crop branches and duplicate/project/missing-input validation. Source changes clear previous view selections.
- [x] Twenty focused checks, build/typecheck and Electron automatic/manual extraction, selection and restart checks. Both Comfy MCP graph validations pass. Real app-driven 1024-square/four-second LTX video contains video/audio streams, 97 frames at 24 fps and twelve 1024-square candidates.
- [x] New app-driven multiview GLB: 19,964 triangles with embedded base color, packed ORM and normal textures at explicit test budgets (1024 shape, 256 remesh, 20k target, 1k texture). Video, model and choices reopen after restart; Comfy MCP confirms both completions. Both viewport screenshots inspected; packaged manual full-resolution extraction, GLB/FBX export and reopening pass. Existing cancelled front-only Pixal3D gate was not retried.
- [ ] Reliable full 360-degree orbit, character-case acceptance and multiview model-quality certification. The short live sample produced a partial orbit; back views were not fabricated or auto-approved. See docs/modeling-turnaround.md.
- [x] Installer 2.0.0+20261002.010651 built and packaged real-output reopen/manual extraction/GLB/FBX checks passed. Existing LTX Save 4 views now filters video outputs when a candidate image is selected; affected Electron regressions retain both routes.

### Modeling multiview wizard (2026-10-01)
- [x] Replace the long turnaround inspector panel with a Radix modal: source selection/import, turntable settings and generation, candidate review/manual extraction and view assignment, then mesh/texture review and Render model. Back/Next and Save & close retain canonical drafts; existing-image views can skip turntable generation.
- [x] Gate progression for missing/duplicate views, retain readiness and active-job submission guards, single-view mode and export controls. Typecheck/build, nine focused unit checks and two Electron regressions pass; saved settings/views survive restart, and screenshots inspected at 1440x900 and 1100x760.
- [ ] Existing reliable full-orbit, character and model-quality acceptance gates remain open. This UI change does not modify workflow compilation or establish a new live-generation milestone.

## Project and SQLite foundation — 2026-10-01

Tracked in [project-storage-audit.md](../docs/project-storage-audit.md).

- [x] Projects startup; explicit open/close/switch; flush drafts and reset transient tool state.
- [x] Project descriptions, search/recent ordering, media/job/shared-record counts and reversible archive/restore with active-work guards.
- [x] Separate project media/shared library; explicit copy with provenance and deduplication.
- [x] SQLite migration 7, project indexes, busy timeout, scoped snapshots and cross-project draft/job/script assertions.
- [x] Database health checks and online metadata backup; media packaging is explicitly separate.
- [ ] Complete shared-reference link/unlink lifecycle and every remaining route/access audit.
- [ ] Portable project export/import/restore, missing-media recovery and large-library checks.

Verification: typecheck/build and 104 unit tests passed; 29 enabled Electron checks passed across the full run and final script rerun. Projects screenshots at 1440x900 and 1100x760 captured and inspected. Four existing opt-in live checks were not enabled; no new live workflow acceptance is claimed.

## Bottom status bar VRAM control — 2026-10-01

- [x] Compact Clear VRAM button beside GPU meters, with progress/request feedback and refreshed connection/device statistics.
- [x] Named typed main/preload operation; verify the live queue is idle before POST /free with unload_models and free_memory. Preserve running/queued work; refuse active/uncertain local jobs and busy standalone workers.
- [x] Typecheck/build, 9 focused memory/lifecycle tests, mock/offline Electron interaction and project startup regression passed. Live Electron busy guard checked against running ComfyUI; no live unload was sent during its model render. Screenshots captured and inspected at 1440x900 and 1100x760.

ComfyUI endpoint provenance: https://github.com/Comfy-Org/ComfyUI/blob/master/server.py (post_free). ComfyUI applies the request asynchronously; feedback says requested, and other processes retain their own GPU allocations.

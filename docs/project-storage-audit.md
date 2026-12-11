# Project and storage audit

Started 2026-10-01. This is an implementation plan and audit record; unchecked items are not delivered.

## Intended behavior

Projects is the startup workspace. Open or create a project before using production tools. Each project owns its module drafts, imports, generated outputs, turntable videos and extracted frames, jobs, scripts and movie timelines. Switching projects clears transient selection and unmounts the previous workspace without stopping its jobs. Project media stays in managed storage under its project ID.

Preserve existing reusable Characters, Locations and Wardrobe libraries while the requested ownership policy is clarified. Shared records and media must be visibly distinguished from project-owned content; linking or copying shared items into a project must be explicit. Do not migrate shared media into an arbitrary project or remove existing assets.

SQLite is already embedded through better-sqlite3 in Electron main. Media remains in managed files; SQLite stores metadata, ownership, lineage and references. Renderer never receives SQL or filesystem operations.

## Initial findings

| Area | Finding | Action |
| --- | --- | --- |
| Startup | Renderer opens H3 and selects newest-created project automatically | Start on Projects; require opening a project |
| Project UI | Name-only records; weak switching and no lifecycle/overview | Description, activity/counts, last-opened ordering, archive/restore and database tools |
| Switching | Tabs and local component state survive a project ID change | Flush pending draft saves, reset tabs/selection, remount workspace and inspector |
| SQLite | WAL and foreign keys already enabled; migrations 1-6 exist | Versioned migration for metadata/indexes; busy timeout, integrity and online backup |
| Imports/outputs | Files already stored in media/projectId; jobs and drafts have project foreign keys | Retain and test ownership; reject cross-project draft asset references |
| Modeling turnaround | Draft, LTX jobs and generated frame lineage already project-bound | Test switching/restart isolation; retain wizard selections per project |
| Shared records | project_records exists but has no visible management; automatic draft links accumulate | Expose project links/counts; preserve history; document link lifecycle |
| Asset browser | Mixes all global media with project files by default | Separate project media and shared library explicitly |
| Job updates | Background completion can replace the current asset selection | Only select results for the open project |
| Bootstrap | Full database snapshot sent to renderer | Introduce scoped load path; retain compatibility while callers are migrated |
| Backup | No user-facing consistent SQLite backup or integrity operation | Main-owned online backup and integrity diagnostics |

## Delivery sequence

### 1. Project foundation
- [x] Projects startup, explicit open/close and project switch lifecycle.
- [x] Metadata, search, recent ordering, project asset/job/reference counts and archive/restore.
- [x] Separate project assets from reusable shared library media.
- [x] Database migration, ownership assertions, scoped snapshots and indexes.
- [x] SQLite diagnostics and consistent backup; document media backup requirements.
- [x] Migration and two-project isolation tests; Electron startup/turntable/restart tests; both required viewport inspections.

### 2. Reference and ownership policy
- [ ] Settle shared-library versus entirely project-owned Characters/Locations/Wardrobe.
- [ ] Explicit project-record/global-asset links with accurate add/remove semantics and migration of existing references.
- [ ] Audit every generator, handoff, frame/clip extraction, model rig/animation/export and script route against one main-owned access policy.
- [ ] Decide whether reusable references are copied, linked live or versioned snapshots; retain original media and provenance.

### 3. Resilience and scale
- [ ] Project package export/import including managed media, generation contexts and provenance.
- [ ] Transactional restore with schema compatibility, missing-media reporting and recovery rehearsal.
- [ ] Persist per-project workspace state and replace remaining full-library loads with scoped queries/pagination.
- [ ] Audit corruption/recovery, disk-full handling, interrupted import cleanup, retention and deletion policy.
- [ ] Profile large libraries before selecting additional indexes or pagination thresholds.

### 4. Route acceptance
- [ ] Follow the existing live-render/restart acceptance contract for any workflow changes arising from the audit.
- [ ] Retain all previously unchecked orbit, modeling quality, animation, importer and production-tool milestones.

## Foundation implementation notes

Schema 7 preserves existing project/media/draft/job data and adds normalized project metadata, indexed project lookups and copied-asset provenance. Startup loads project summaries without production drafts/assets/jobs. Opening a project loads its own state plus reusable global media; the compatibility full snapshot remains for existing callers while later phases remove it. Main rejects foreign-project asset IDs in saved/generation drafts and prevents moving existing jobs/scripts between projects. Archive guards active/uncertain Comfy jobs, standalone rigging/animation workers and in-flight imports; archive is reversible and retains all media.

Switching flushes queued draft saves, discards stale asynchronous loads, resets document tabs/selection and remounts workspace/composer/inspector state. Turntable import and generation callbacks retain their originating project ID. Workspace and composer keys are distinct to prevent stale preview nodes surviving navigation.

The SQLite backup is an online metadata backup, not a portable project export. Media files are separate; restoring a complete project package, detailed shared-reference lifecycle, remaining asynchronous routes and per-project workspace layouts remain unchecked above. No workflow compiler changed in this slice, and mock Electron checks do not certify live model quality or turntable orbit coverage.

Visual review: captured and inspected rtifacts/projects-home-1440.png and rtifacts/projects-home-1100.png after correcting workspace reconciliation. Projects occupies the full center workspace; project controls and the scrollable database inspector remain readable at both required sizes.

Verification: typecheck and build passed (2.0.0+20261002.040948). Unit suite passed 104 tests in 31 files. The final full Electron run passed 28 tests; its sole failing script test was updated to explicitly open the owning project after restart and passed on focused rerun, giving 29 enabled app checks passed. Four existing opt-in live-render/reopen checks were not enabled. No live render was submitted for this persistence/UI slice.

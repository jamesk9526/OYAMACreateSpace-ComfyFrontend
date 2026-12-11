import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type {
  Asset,
  AttachRecordImageRequest,
  Bootstrap,
  DatabaseStatus,
  Draft,
  Job,
  LibraryRecord,
  MediaProbe,
  Project,
  Settings,
} from '../../shared/domain';
import {
  draftSchema,
  livePreviewDefaults,
  recordSchema,
  settingsSchema,
} from '../../shared/domain';
import {
  continuationScriptSchema,
  reconcileScript,
  type ContinuationScript,
  type ContinuationScriptInput,
} from '../../shared/continuation';
import { continueSchema } from '../../src/modules/continue/definition';
import {
  emptyMovieTimeline,
  movieTimelineSchema,
  type MovieTimeline,
} from '../../shared/movie-timeline';

const mediaTypes: Record<string, [Asset['kind'], string]> = {
  '.glb': ['model', 'model/gltf-binary'],
  '.png': ['image', 'image/png'],
  '.jpg': ['image', 'image/jpeg'],
  '.jpeg': ['image', 'image/jpeg'],
  '.webp': ['image', 'image/webp'],
  '.mp4': ['video', 'video/mp4'],
  '.webm': ['video', 'video/webm'],
  '.mov': ['video', 'video/quicktime'],
  '.wav': ['audio', 'audio/wav'],
  '.mp3': ['audio', 'audio/mpeg'],
  '.flac': ['audio', 'audio/flac'],
  '.ogg': ['audio', 'audio/ogg'],
};
type JsonRow = { data: string };
export class Store {
  readonly db: Database.Database;
  constructor(readonly root: string) {
    mkdirSync(root, { recursive: true });
    this.db = new Database(path.join(root, 'createspace.sqlite'));
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    const version = this.db.pragma('user_version', { simple: true }) as number;
    if (version > 7) throw new Error('This library belongs to a newer CreateSpace version.');
    if (!version)
      this.db.transaction(() => {
        this.db.exec(`
        CREATE TABLE projects(id TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE assets(id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id), file TEXT NOT NULL, data TEXT NOT NULL);
        CREATE TABLE records(id TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE record_assets(record_id TEXT REFERENCES records(id) ON DELETE CASCADE, asset_id TEXT REFERENCES assets(id), PRIMARY KEY(record_id,asset_id));
        CREATE TABLE project_records(project_id TEXT REFERENCES projects(id), record_id TEXT REFERENCES records(id), PRIMARY KEY(project_id,record_id));
        CREATE TABLE drafts(project_id TEXT REFERENCES projects(id), module_id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(project_id,module_id));
        CREATE TABLE jobs(id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id), data TEXT NOT NULL);
        CREATE TABLE settings(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
        PRAGMA user_version=1;
      `);
      })();
    if (version < 2)
      this.db.transaction(() => {
        this.db.exec(`
        CREATE TABLE asset_derivations(
          asset_id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
          parent_asset_id TEXT NOT NULL REFERENCES assets(id),
          operation TEXT NOT NULL CHECK(operation IN ('frame','clip')),
          data TEXT NOT NULL
        );
        PRAGMA user_version=2;
      `);
      })();
    if (version < 3)
      this.db.transaction(() => {
        this.db.exec(`
          ALTER TABLE asset_derivations RENAME TO asset_derivations_v2;
          CREATE TABLE asset_derivations(
            asset_id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
            parent_asset_id TEXT NOT NULL REFERENCES assets(id),
            operation TEXT NOT NULL CHECK(operation IN ('frame','clip','continue')),
            data TEXT NOT NULL
          );
          INSERT INTO asset_derivations SELECT * FROM asset_derivations_v2;
          DROP TABLE asset_derivations_v2;
          PRAGMA user_version=3;
        `);
      })();
    if (version < 4)
      this.db.transaction(() => {
        this.db
          .exec(`CREATE TABLE continuation_scripts(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), data TEXT NOT NULL);
        CREATE TABLE continuation_beats(id TEXT NOT NULL, script_id TEXT NOT NULL REFERENCES continuation_scripts(id) ON DELETE CASCADE, position INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(script_id,id));
        PRAGMA user_version=4;`);
      })();
    if (version < 5)
      this.db.transaction(() => {
        this.db.exec(`
          ALTER TABLE asset_derivations RENAME TO asset_derivations_v4;
          CREATE TABLE asset_derivations(
            asset_id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
            parent_asset_id TEXT NOT NULL REFERENCES assets(id),
            operation TEXT NOT NULL CHECK(operation IN ('frame','clip','continue','ripple')),
            data TEXT NOT NULL
          );
          INSERT INTO asset_derivations SELECT * FROM asset_derivations_v4;
          DROP TABLE asset_derivations_v4;
          PRAGMA user_version=5;
        `);
      })();
    if (version < 6)
      this.db.transaction(() => {
        this.db.exec(`
          CREATE TABLE movie_timelines(
            project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
            data TEXT NOT NULL
          );
          PRAGMA user_version=6;
        `);
      })();
    if (version < 7)
      this.db.transaction(() => {
        this.db.exec(`
          CREATE TABLE project_metadata(
            project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
            description TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL,
            last_opened_at TEXT,
            archived_at TEXT
          );
          INSERT INTO project_metadata(project_id, updated_at)
            SELECT id, COALESCE(json_extract(data, '$.createdAt'), strftime('%Y-%m-%dT%H:%M:%fZ','now')) FROM projects;
          CREATE INDEX assets_project_id ON assets(project_id);
          CREATE INDEX jobs_project_id ON jobs(project_id);
          CREATE INDEX derivations_parent_operation ON asset_derivations(parent_asset_id, operation);
          CREATE INDEX scripts_project_id ON continuation_scripts(project_id);
          CREATE INDEX project_records_record_id ON project_records(record_id);
          CREATE TABLE asset_copies(
            asset_id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
            source_asset_id TEXT NOT NULL REFERENCES assets(id),
            project_id TEXT NOT NULL REFERENCES projects(id),
            UNIQUE(project_id, source_asset_id)
          );
          PRAGMA user_version=7;
        `);
      })();
    if (!this.db.prepare('SELECT id FROM projects LIMIT 1').get())
      this.createProject('Untitled Project');
    if (!this.db.prepare('SELECT id FROM settings').get())
      this.saveSettings({
        comfyUrl: 'http://127.0.0.1:8188',
        mockScenario: 'success',
        livePreview: livePreviewDefaults,
      });
  }
  private rows<T>(table: 'projects' | 'assets' | 'records' | 'drafts' | 'jobs'): T[] {
    return (
      this.db.prepare(`SELECT data FROM ${table} ORDER BY rowid DESC`).all() as JsonRow[]
    ).map((row) => JSON.parse(row.data) as T);
  }
  snapshot(version: string, mock: boolean, projectId?: string | null): Bootstrap {
    if (projectId) this.project(projectId);
    const scoped = <T>(table: 'assets' | 'drafts' | 'jobs'): T[] => {
      if (projectId === undefined) return this.rows<T>(table);
      if (projectId === null) return [];
      const query =
        table === 'assets'
          ? 'SELECT data FROM assets WHERE project_id=? OR project_id IS NULL ORDER BY rowid DESC'
          : `SELECT data FROM ${table} WHERE project_id=? ORDER BY rowid DESC`;
      return (this.db.prepare(query).all(projectId) as JsonRow[]).map(
        (row) => JSON.parse(row.data) as T,
      );
    };
    return {
      projects: this.projects(),
      assets: scoped<Asset>('assets').map((a) => ({
        ...a,
        ...(a.generationContext
          ? {
              generationContext: {
                ...a.generationContext,
                available: existsSync(this.contextFile(a.projectId, a.generationContext.jobId)),
              },
            }
          : {}),
        missing: !existsSync(this.assetPath(a.id)),
      })),
      records: this.rows<LibraryRecord>('records'),
      drafts: scoped<Draft>('drafts'),
      jobs: scoped<Job>('jobs'),
      settings: this.settings(),
      version,
      mock,
    };
  }
  continuationScripts(projectId: string): ContinuationScript[] {
    this.project(projectId);
    return (
      this.db
        .prepare('SELECT data FROM continuation_scripts WHERE project_id=? ORDER BY rowid DESC')
        .all(projectId) as JsonRow[]
    ).map((row) => JSON.parse(row.data) as ContinuationScript);
  }
  continuationScript(id: string): ContinuationScript {
    const row = this.db.prepare('SELECT data FROM continuation_scripts WHERE id=?').get(id) as
      JsonRow | undefined;
    if (!row) throw new Error('Continue script not found.');
    return JSON.parse(row.data) as ContinuationScript;
  }
  saveBeatResult(
    scriptId: string,
    beatId: string,
    beatRevision: number,
    result: { jobId: string; assetIds: string[]; deliveredDuration: number },
  ): ContinuationScript {
    return this.db.transaction(() => {
      const script = this.continuationScript(scriptId);
      const beat = script.beats.find((item) => item.id === beatId);
      if (!beat || beat.revision !== beatRevision) return script;
      beat.result = result;
      beat.stale = false;
      this.db
        .prepare('UPDATE continuation_scripts SET data=? WHERE id=?')
        .run(JSON.stringify(script), scriptId);
      this.db
        .prepare('UPDATE continuation_beats SET data=? WHERE script_id=? AND id=?')
        .run(JSON.stringify(beat), scriptId, beatId);
      return script;
    })();
  }
  saveContinuationScript(raw: ContinuationScriptInput): ContinuationScript {
    const input = continuationScriptSchema.parse(raw);
    this.writableProject(input.projectId);
    const source = this.asset(input.sourceVideo);
    if (
      source.kind !== 'video' ||
      source.missing ||
      (source.projectId && source.projectId !== input.projectId)
    )
      throw new Error('Choose a managed video from this project or global library.');
    for (const beat of input.beats) {
      for (const [field, kind] of [
        ['characterId', 'character'],
        ['locationId', 'location'],
        ['wardrobeId', 'wardrobe'],
      ] as const) {
        const id = beat.replacements?.[field];
        if (id && this.record(id).kind !== kind)
          throw new Error(`${beat.name}: replacement ${kind} has the wrong record type.`);
      }
      const wardrobeId = beat.replacements?.wardrobeId;
      if (wardrobeId) {
        const wardrobe = this.record(wardrobeId);
        const characterId = beat.replacements?.characterId;
        if (
          wardrobe.characterId &&
          characterId !== undefined &&
          characterId !== wardrobe.characterId
        )
          throw new Error(`${beat.name}: wardrobe is bound to a different character.`);
      }
    }
    const settings: Record<string, unknown> = continueSchema.parse({
      ...input.settings,
      prompt: '',
      sourceVideo: input.sourceVideo,
      firstFrame: null,
    });
    delete settings.dialoguePolicy;
    delete settings.audioCarry;
    delete settings.sourceBeatJobId;
    input.settings = settings;
    return this.db.transaction(() => {
      const row = this.db
        .prepare('SELECT data FROM continuation_scripts WHERE id=?')
        .get(input.id) as JsonRow | undefined;
      const previous = row ? (JSON.parse(row.data) as ContinuationScript) : undefined;
      if (previous && previous.projectId !== input.projectId)
        throw new Error('A script cannot move between projects.');
      const script = reconcileScript(previous, input);
      this.db
        .prepare(
          'INSERT INTO continuation_scripts VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
        )
        .run(script.id, script.projectId, JSON.stringify(script));
      this.db.prepare('DELETE FROM continuation_beats WHERE script_id=?').run(script.id);
      const insert = this.db.prepare('INSERT INTO continuation_beats VALUES(?,?,?,?)');
      script.beats.forEach((beat, index) =>
        insert.run(beat.id, script.id, index, JSON.stringify(beat)),
      );
      return script;
    })();
  }
  project(id: string): Project {
    const row = this.db.prepare('SELECT data FROM projects WHERE id=?').get(id) as
      JsonRow | undefined;
    if (!row) throw new Error('Project not found');
    const metadata = this.db
      .prepare(
        `SELECT description, updated_at AS updatedAt,
      last_opened_at AS lastOpenedAt, archived_at AS archivedAt FROM project_metadata WHERE project_id=?`,
      )
      .get(id);
    return { ...JSON.parse(row.data), ...(metadata as Partial<Project>) };
  }
  projects(): Project[] {
    const rows = this.db
      .prepare(
        `SELECT p.data, m.description, m.updated_at AS updatedAt,
      m.last_opened_at AS lastOpenedAt, m.archived_at AS archivedAt,
      (SELECT COUNT(*) FROM assets a WHERE a.project_id=p.id) AS assetCount,
      (SELECT COUNT(*) FROM jobs j WHERE j.project_id=p.id) AS jobCount,
      (SELECT COUNT(*) FROM jobs j WHERE j.project_id=p.id AND json_extract(j.data,'$.status')
        IN ('preparing','submitting','queued','running','recovering','unknown')) AS activeJobCount,
      (SELECT COUNT(*) FROM project_records r WHERE r.project_id=p.id) AS recordCount
      FROM projects p JOIN project_metadata m ON m.project_id=p.id
      ORDER BY m.archived_at IS NOT NULL, COALESCE(m.last_opened_at, m.updated_at) DESC, p.rowid DESC`,
      )
      .all() as (JsonRow & Partial<Project>)[];
    return rows.map(({ data, ...metadata }) => ({ ...JSON.parse(data), ...metadata }));
  }
  writableProject(id: string): Project {
    const project = this.project(id);
    if (project.archivedAt)
      throw new Error('Restore this archived project before editing or generating.');
    return project;
  }
  private touchProject(id: string) {
    this.db
      .prepare('UPDATE project_metadata SET updated_at=? WHERE project_id=?')
      .run(new Date().toISOString(), id);
  }
  openProject(id: string): Project {
    this.writableProject(id);
    this.db
      .prepare('UPDATE project_metadata SET last_opened_at=? WHERE project_id=?')
      .run(new Date().toISOString(), id);
    return this.project(id);
  }
  createProject(name: string): Project {
    name = name.trim();
    if (!name || name.length > 100)
      throw new Error('Project names must contain 1 to 100 characters.');
    const project = { id: randomUUID(), name, createdAt: new Date().toISOString() };
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO projects VALUES(?,?)').run(project.id, JSON.stringify(project));
      this.db
        .prepare('INSERT INTO project_metadata(project_id,updated_at) VALUES(?,?)')
        .run(project.id, project.createdAt);
    })();
    return this.project(project.id);
  }
  renameProject(id: string, name: string) {
    return this.updateProject(id, { name, description: this.project(id).description || '' });
  }
  updateProject(id: string, input: { name: string; description: string }): Project {
    const name = input.name.trim();
    if (!name || name.length > 100 || input.description.length > 4000)
      throw new Error(
        'Use a project name of 1 to 100 characters and a description up to 4000 characters.',
      );
    const project = { ...this.project(id), name };
    this.db.transaction(() => {
      this.db
        .prepare('UPDATE projects SET data=? WHERE id=?')
        .run(JSON.stringify({ id: project.id, name, createdAt: project.createdAt }), id);
      this.db
        .prepare('UPDATE project_metadata SET description=? WHERE project_id=?')
        .run(input.description, id);
      this.touchProject(id);
    })();
    return this.project(id);
  }
  archiveProject(id: string, archived: boolean): Project {
    this.project(id);
    if (archived && this.projectWork.has(id))
      throw new Error('Wait for project file operations to finish before archiving.');
    if (
      archived &&
      this.jobs().some(
        (job) =>
          job.projectId === id &&
          ['preparing', 'submitting', 'queued', 'running', 'recovering', 'unknown'].includes(
            job.status,
          ),
      )
    )
      throw new Error(
        'Wait for active jobs or resolve uncertain jobs before archiving this project.',
      );
    this.db
      .prepare('UPDATE project_metadata SET archived_at=? WHERE project_id=?')
      .run(archived ? new Date().toISOString() : null, id);
    return this.project(id);
  }
  databaseStatus(): DatabaseStatus {
    const count = (table: 'projects' | 'assets' | 'jobs') =>
      (this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    return {
      engine: `SQLite ${(this.db.prepare('SELECT sqlite_version() AS version').get() as { version: string }).version}`,
      schemaVersion: this.db.pragma('user_version', { simple: true }) as number,
      journalMode: String(this.db.pragma('journal_mode', { simple: true })),
      foreignKeys: this.db.pragma('foreign_keys', { simple: true }) === 1,
      integrity: (this.db.pragma('quick_check') as { quick_check: string }[]).map(
        (row) => row.quick_check,
      ),
      foreignKeyViolations: (this.db.pragma('foreign_key_check') as unknown[]).length,
      projectCount: count('projects'),
      assetCount: count('assets'),
      jobCount: count('jobs'),
    };
  }
  async backupDatabase(destination: string): Promise<void> {
    const target = path.resolve(destination);
    const root = path.resolve(this.root);
    if (target === root || target.toLowerCase().startsWith((root + path.sep).toLowerCase()))
      throw new Error('Save the database backup outside the managed application data directory.');
    await this.db.backup(target);
  }
  settings(): Settings {
    const row = this.db.prepare('SELECT data FROM settings WHERE id=1').get() as JsonRow;
    return settingsSchema.parse(JSON.parse(row.data));
  }
  saveSettings(value: Settings) {
    const data = settingsSchema.parse(value);
    this.db.prepare('INSERT OR REPLACE INTO settings VALUES(1,?)').run(JSON.stringify(data));
    return data;
  }
  saveDraft(value: Draft) {
    const draft = draftSchema.parse(value);
    this.writableProject(draft.projectId);
    this.validateDraftAssets(draft);
    this.db.transaction(() => {
      this.db
        .prepare('INSERT OR REPLACE INTO drafts VALUES(?,?,?)')
        .run(draft.projectId, draft.moduleId, JSON.stringify(draft));
      for (const [key, kind] of [
        ['characterIds', 'character'],
        ['locationIds', 'location'],
        ['wardrobeIds', 'wardrobe'],
      ] as const) {
        const ids = draft.values[key];
        if (!Array.isArray(ids)) continue;
        for (const id of ids) {
          if (typeof id !== 'string') throw new Error('Invalid attachment');
          if (this.record(id).kind !== kind)
            throw new Error(`Attached ${kind} has the wrong record type.`);
          this.db
            .prepare('INSERT OR IGNORE INTO project_records VALUES(?,?)')
            .run(draft.projectId, id);
        }
      }
      this.touchProject(draft.projectId);
    })();
  }
  validateDraftAssets(draft: Draft) {
    const visit = (value: unknown) => {
      if (typeof value === 'string') {
        const row = this.db.prepare('SELECT project_id FROM assets WHERE id=?').get(value) as
          { project_id: string | null } | undefined;
        if (row?.project_id && row.project_id !== draft.projectId)
          throw new Error(
            'Draft media belongs to another project. Import or copy it into this project first.',
          );
      } else if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') Object.values(value).forEach(visit);
    };
    visit(draft.values);
  }
  draft(projectId: string, moduleId: string): Draft | undefined {
    const row = this.db
      .prepare('SELECT data FROM drafts WHERE project_id=? AND module_id=?')
      .get(projectId, moduleId) as JsonRow | undefined;
    return row ? draftSchema.parse(JSON.parse(row.data)) : undefined;
  }
  movieTimeline(projectId: string): MovieTimeline {
    this.project(projectId);
    const row = this.db
      .prepare('SELECT data FROM movie_timelines WHERE project_id=?')
      .get(projectId) as JsonRow | undefined;
    return row ? movieTimelineSchema.parse(JSON.parse(row.data)) : emptyMovieTimeline(projectId);
  }
  saveMovieTimeline(value: MovieTimeline): MovieTimeline {
    const timeline = movieTimelineSchema.parse(value);
    this.writableProject(timeline.projectId);
    const ids = new Set<string>();
    for (const clip of timeline.clips) {
      if (ids.has(clip.id)) throw new Error('Timeline clip IDs must be unique.');
      ids.add(clip.id);
      const asset = this.asset(clip.assetId);
      if (asset.projectId !== timeline.projectId)
        throw new Error('Timeline media must belong to this project.');
      if (asset.kind === 'model')
        throw new Error('3D models cannot be placed on the movie timeline.');
      if ((asset.kind === 'audio') !== (clip.track === 'audio'))
        throw new Error('Place audio on Audio 1 and images or video on Video 1.');
      if (
        asset.kind !== 'image' &&
        asset.media?.duration &&
        clip.sourceStart + clip.duration > asset.media.duration + 1 / timeline.fps
      )
        throw new Error('Timeline trim exceeds source media duration.');
    }
    this.db
      .prepare(
        'INSERT INTO movie_timelines VALUES(?,?) ON CONFLICT(project_id) DO UPDATE SET data=excluded.data',
      )
      .run(timeline.projectId, JSON.stringify(timeline));
    return timeline;
  }
  record(id: string): LibraryRecord {
    const row = this.db.prepare('SELECT data FROM records WHERE id=?').get(id) as
      JsonRow | undefined;
    if (!row) throw new Error('Attached library record no longer exists');
    return recordSchema.parse(JSON.parse(row.data));
  }
  saveRecord(value: LibraryRecord) {
    const record = recordSchema.parse(value);
    const existing = this.db.prepare('SELECT data FROM records WHERE id=?').get(record.id) as
      JsonRow | undefined;
    if (existing && (JSON.parse(existing.data) as LibraryRecord).kind !== record.kind)
      throw new Error('A library record cannot change kind.');
    if (record.kind === 'wardrobe' && record.characterId) {
      if (record.characterId === record.id || this.record(record.characterId).kind !== 'character')
        throw new Error('Wardrobe must be bound to a character.');
    } else if (record.characterId) throw new Error('Only wardrobes can bind a character.');
    if (
      record.kind !== 'character' &&
      (record.masterAssetId || record.turntableAssetId || record.angleSamples?.length)
    )
      throw new Error('Character studio media belongs to character records.');
    if (record.angleSamples?.length && record.angleSamples.length !== 5)
      throw new Error('A turntable extraction needs exactly five angle frames.');
    if (
      record.angleSamples &&
      new Set(record.angleSamples.map((sample) => sample.assetId)).size !==
        record.angleSamples.length
    )
      throw new Error('Turntable angle frames must be distinct.');
    for (const id of [
      record.masterAssetId,
      record.turntableAssetId,
      ...(record.angleSamples || []).map((sample) => sample.assetId),
    ].filter((id): id is string => Boolean(id)))
      if (!record.assetIds.includes(id))
        throw new Error('Character studio media must be in the record reference list.');
    for (const id of record.approvedAssetIds || [])
      if (!record.assetIds.includes(id))
        throw new Error('Approved media must be in the record reference list.');
    if (record.coverAssetId) {
      if (!record.assetIds.includes(record.coverAssetId))
        throw new Error('Cover image must belong to the record.');
      const cover = this.asset(record.coverAssetId);
      if (
        cover.kind !== 'image' ||
        cover.projectId !== null ||
        !existsSync(this.assetPath(cover.id))
      )
        throw new Error('Cover image must be an available global image.');
    }
    for (const id of record.assetIds) {
      const media = this.asset(id);
      if (media.projectId !== null)
        throw new Error(
          'Reusable records need global library media. Import from this record editor.',
        );
      if (record.kind === 'wardrobe' && media.kind !== 'image')
        throw new Error('Wardrobe references must be images.');
      if (
        (id === record.masterAssetId ||
          record.angleSamples?.some((sample) => sample.assetId === id)) &&
        media.kind !== 'image'
      )
        throw new Error('Character master and angle references must be images.');
      if (id === record.turntableAssetId && media.kind !== 'video')
        throw new Error('Character turntable must be a video.');
    }
    this.db.transaction(() => {
      this.db
        .prepare('INSERT INTO records VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
        .run(record.id, JSON.stringify(record));
      this.db.prepare('DELETE FROM record_assets WHERE record_id=?').run(record.id);
      for (const id of record.assetIds)
        this.db.prepare('INSERT OR IGNORE INTO record_assets VALUES(?,?)').run(record.id, id);
    })();
    return record;
  }
  removeRecord(id: string) {
    for (const record of this.rows<LibraryRecord>('records'))
      if (record.characterId === id)
        throw new Error('Unbind this character from wardrobes before deleting it.');
    for (const row of this.db.prepare('SELECT data FROM continuation_scripts').all() as JsonRow[]) {
      const script = JSON.parse(row.data) as ContinuationScript;
      if (script.beats.some((beat) => Object.values(beat.replacements || {}).includes(id)))
        throw new Error('Remove this record from Continue script beats before deleting it.');
    }
    for (const draft of this.rows<Draft>('drafts')) {
      if (
        ['characterIds', 'locationIds', 'wardrobeIds'].some(
          (key) =>
            Array.isArray(draft.values[key]) && (draft.values[key] as unknown[]).includes(id),
        )
      )
        throw new Error('Detach this record from project drafts before deleting it.');
    }
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM project_records WHERE record_id=?').run(id);
      this.db.prepare('DELETE FROM records WHERE id=?').run(id);
    })();
  }
  asset(id: string): Asset {
    const row = this.db.prepare('SELECT data FROM assets WHERE id=?').get(id) as
      JsonRow | undefined;
    if (!row) throw new Error('Asset not found');
    const asset: Asset = JSON.parse(row.data);
    if (asset.generationContext)
      asset.generationContext.available = existsSync(
        this.contextFile(asset.projectId, asset.generationContext.jobId),
      );
    return asset;
  }
  private contextFile(projectId: string | null, jobId: string) {
    if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId) || !/^[0-9a-f-]{36}$/i.test(jobId))
      throw new Error('Invalid managed generation context.');
    return path.join(this.root, 'contexts', projectId, `${jobId}.safetensors`);
  }
  contextPath(assetId: string) {
    const asset = this.asset(assetId);
    if (!asset.generationContext?.available)
      throw new Error('Saved H3 context is missing. Use trailing frames or regenerate the source.');
    return this.contextFile(asset.projectId, asset.generationContext.jobId);
  }
  async saveGenerationContext(job: Job, assets: Asset[], source: string) {
    const target = this.contextFile(job.projectId, job.id);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(source, target);
    const context: NonNullable<Asset['generationContext']> = {
      format: 'h3-av/1',
      jobId: job.id,
      width: Number(job.snapshot.width),
      height: Number(job.snapshot.height),
      frames: Number(job.snapshot.renderFrames || job.snapshot.contextRenderFrames),
    };
    this.db.transaction(() => {
      for (const output of assets) {
        const asset = this.asset(output.id);
        if (asset.projectId !== job.projectId || asset.kind !== 'video')
          throw new Error('Context must belong to its generated video project.');
        this.db
          .prepare('UPDATE assets SET data=? WHERE id=?')
          .run(JSON.stringify({ ...asset, generationContext: context }), asset.id);
      }
    })();
  }
  saveMediaProbe(id: string, media: MediaProbe): Asset {
    const asset = { ...this.asset(id), media };
    this.db.prepare('UPDATE assets SET data=? WHERE id=?').run(JSON.stringify(asset), id);
    return asset;
  }
  saveImageDimensions(id: string, dimensions: { width: number; height: number }): Asset {
    const asset = { ...this.asset(id), dimensions };
    if (
      asset.kind !== 'image' ||
      ![dimensions.width, dimensions.height].every((value) => Number.isInteger(value) && value > 0)
    )
      throw new Error('Invalid image dimensions.');
    this.db.prepare('UPDATE assets SET data=? WHERE id=?').run(JSON.stringify(asset), id);
    return asset;
  }
  registerDerivation(
    childId: string,
    parentId: string,
    derivation: NonNullable<Asset['derivation']>,
  ): Asset {
    const child = this.asset(childId);
    const parent = this.asset(parentId);
    if (parent.projectId && child.projectId !== parent.projectId)
      throw new Error('Derived media must stay in the source project.');
    const asset = { ...child, parentAssetId: parentId, derivation };
    this.db.transaction(() => {
      this.db
        .prepare('INSERT INTO asset_derivations VALUES(?,?,?,?)')
        .run(childId, parentId, derivation.operation, JSON.stringify(derivation));
      this.db.prepare('UPDATE assets SET data=? WHERE id=?').run(JSON.stringify(asset), childId);
    })();
    return asset;
  }
  derivedFrames(parentId: string): Asset[] {
    return (
      this.db
        .prepare(
          "SELECT asset_id FROM asset_derivations WHERE parent_asset_id=? AND operation='frame'",
        )
        .all(parentId) as { asset_id: string }[]
    ).map((row) => ({
      ...this.asset(row.asset_id),
      missing: !existsSync(this.assetPath(row.asset_id)),
    }));
  }
  assetPath(id: string) {
    const row = this.db.prepare('SELECT file FROM assets WHERE id=?').get(id) as
      { file: string } | undefined;
    if (!row) throw new Error('Asset not found');
    const resolved = path.resolve(this.root, row.file);
    if (!resolved.startsWith(path.resolve(this.root) + path.sep))
      throw new Error('Invalid managed asset path');
    return resolved;
  }
  async importFile(
    source: string,
    projectId: string | null,
    displayName = path.basename(source),
  ): Promise<Asset> {
    if (!projectId) return this.importManagedFile(source, projectId, displayName);
    return this.withProjectWork(projectId, () =>
      this.importManagedFile(source, projectId, displayName),
    );
  }
  private projectWork = new Map<string, number>();
  async withProjectWork<T>(projectId: string, action: () => Promise<T>): Promise<T> {
    this.writableProject(projectId);
    this.projectWork.set(projectId, (this.projectWork.get(projectId) || 0) + 1);
    try {
      return await action();
    } finally {
      const remaining = (this.projectWork.get(projectId) || 1) - 1;
      if (remaining) this.projectWork.set(projectId, remaining);
      else this.projectWork.delete(projectId);
    }
  }
  private async importManagedFile(
    source: string,
    projectId: string | null,
    displayName = path.basename(source),
  ): Promise<Asset> {
    if (projectId) this.writableProject(projectId);
    const extension = path.extname(displayName).toLowerCase();
    const type = mediaTypes[extension];
    if (!type) throw new Error('Unsupported media type');
    const stat = await fs.stat(source);
    if (!stat.isFile() || stat.size > 4 * 1024 ** 3)
      throw new Error('Choose a media file smaller than 4 GB');
    const id = randomUUID();
    const relative = path.join('media', projectId || 'library', id + extension);
    const target = path.join(this.root, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(source, target);
    const asset: Asset = {
      id,
      projectId,
      name: displayName,
      kind: type[0],
      mime: type[1],
      url: `oyama://media/${id}`,
      createdAt: new Date().toISOString(),
    };
    try {
      this.db
        .prepare('INSERT INTO assets VALUES(?,?,?,?)')
        .run(id, projectId, relative, JSON.stringify(asset));
      if (projectId) this.touchProject(projectId);
    } catch (error) {
      await fs.unlink(target);
      throw error;
    }
    return asset;
  }
  async promoteAsset(id: string): Promise<Asset> {
    const asset = this.asset(id);
    if (asset.projectId === null) return asset;
    return this.importFile(this.assetPath(id), null, asset.name);
  }
  private copies = new Map<string, Promise<Asset>>();
  async copyAssetToProject(projectId: string, assetId: string): Promise<Asset> {
    this.writableProject(projectId);
    const source = this.asset(assetId);
    if (source.projectId === projectId) return source;
    const key = `${projectId}:${assetId}`;
    const pending = this.copies.get(key);
    if (pending) return pending;
    const copy = (async () => {
      const existing = this.db
        .prepare('SELECT asset_id FROM asset_copies WHERE project_id=? AND source_asset_id=?')
        .get(projectId, assetId) as { asset_id: string } | undefined;
      if (existing && existsSync(this.assetPath(existing.asset_id)))
        return this.asset(existing.asset_id);
      const imported = await this.importFile(this.assetPath(assetId), projectId, source.name);
      const asset = {
        ...imported,
        dimensions: source.dimensions,
        media: source.media,
        copiedFromAssetId: assetId,
      };
      this.db.transaction(() => {
        this.db
          .prepare(
            'INSERT INTO asset_copies VALUES(?,?,?) ON CONFLICT(project_id,source_asset_id) DO UPDATE SET asset_id=excluded.asset_id',
          )
          .run(asset.id, assetId, projectId);
        this.db.prepare('UPDATE assets SET data=? WHERE id=?').run(JSON.stringify(asset), asset.id);
      })();
      return asset;
    })();
    this.copies.set(key, copy);
    try {
      return await copy;
    } finally {
      this.copies.delete(key);
    }
  }
  async attachRecordImage(request: AttachRecordImageRequest): Promise<LibraryRecord> {
    const record = this.record(request.recordId);
    const source = this.asset(request.assetId);
    this.project(request.projectId);
    if (source.projectId !== null && source.projectId !== request.projectId)
      throw new Error('Image belongs to another project.');
    if (source.kind !== 'image' || !existsSync(this.assetPath(source.id)))
      throw new Error('Choose an available image.');
    if (request.purpose === 'master' && record.kind !== 'character')
      throw new Error('Only characters can have a master image.');
    if (!record.assetIds.includes(source.id) && record.assetIds.length >= 32)
      throw new Error('This record has reached its reference limit.');
    const approved = record.approvedAssetIds ?? record.assetIds;
    if (request.purpose === 'reference' && !approved.includes(source.id) && approved.length >= 16)
      throw new Error('This record has reached its approved reference limit.');
    const asset = await this.promoteAsset(source.id);
    return this.saveRecord({
      ...record,
      assetIds: [...new Set([...record.assetIds, asset.id])],
      approvedAssetIds:
        request.purpose === 'master' ? [asset.id] : [...new Set([...approved, asset.id])],
      ...(request.purpose === 'master' ? { masterAssetId: asset.id, angleSamples: undefined } : {}),
    });
  }
  async promoteAssetToRecord(
    id: string,
    kind: LibraryRecord['kind'],
  ): Promise<{ asset: Asset; record: LibraryRecord }> {
    const asset = await this.promoteAsset(id);
    const baseName = path.parse(asset.name).name.trim().slice(0, 100);
    const record: LibraryRecord = {
      id: randomUUID(),
      kind,
      name: baseName || (kind === 'character' ? 'New Character' : 'New Location'),
      description: '',
      assetIds: [asset.id],
    };
    return { asset, record: this.saveRecord(record) };
  }
  saveJob(job: Job) {
    this.project(job.projectId);
    const existing = this.db.prepare('SELECT project_id FROM jobs WHERE id=?').get(job.id) as
      { project_id: string } | undefined;
    if (existing && existing.project_id !== job.projectId)
      throw new Error('A job cannot move between projects.');
    const { preview: _preview, ...persisted } = job;
    this.db
      .prepare('INSERT INTO jobs VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
      .run(job.id, job.projectId, JSON.stringify(persisted));
  }
  jobs() {
    return this.rows<Job>('jobs');
  }
  close() {
    this.db.close();
  }
}

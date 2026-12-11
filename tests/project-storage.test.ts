import { expect, it } from 'vitest';
import { buildSync } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

it('migrates existing project data and enforces ownership, lifecycle, scoped queries and WAL backup', () => {
  const require = createRequire(import.meta.url);
  const root = path.resolve('artifacts/project-storage', randomUUID());
  fs.mkdirSync(root, { recursive: true });
  const bundle = path.join(root, 'database.cjs');
  buildSync({
    entryPoints: ['electron/main/database.ts'],
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['better-sqlite3'],
  });
  const script = `
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');
    const { randomUUID } = require('node:crypto');
    const Database = require('better-sqlite3');
    const { Store } = require(${JSON.stringify(bundle)});
    (async () => {
      const root = ${JSON.stringify(root)};
      let store = new Store(root);
      const first = store.projects()[0];
      const second = store.createProject('Second production');
      const source = await store.importFile(${JSON.stringify(path.resolve('public/mock/reference.png'))}, first.id);
      const shared = await store.promoteAsset(source.id);
      store.saveDraft({ projectId:first.id, moduleId:'modeling', values:{ sourceImage:source.id, turnaroundDirection:'clockwise' } });
      assert.throws(() => store.saveDraft({ projectId:second.id, moduleId:'modeling', values:{ viewImages:{ left:source.id } } }), /another project/);
      assert.equal(store.draft(second.id, 'modeling'), undefined);
      const copies = await Promise.all([store.copyAssetToProject(second.id, shared.id), store.copyAssetToProject(second.id, shared.id)]);
      assert.equal(copies[0].id, copies[1].id);
      assert.equal(copies[0].projectId, second.id);
      assert.equal(copies[0].copiedFromAssetId, shared.id);
      assert.deepEqual(fs.readFileSync(store.assetPath(copies[0].id)), fs.readFileSync(store.assetPath(shared.id)));
      store.saveDraft({ projectId:second.id, moduleId:'modeling', values:{ sourceImage:copies[0].id, turnaroundDirection:'counterclockwise' } });
      const job = { id:randomUUID(), projectId:first.id, moduleId:'ltx', status:'unknown', createdAt:new Date().toISOString(), assetIds:[], snapshot:{mode:'turnaround'}, progress:null, message:'Uncertain submission', endpoint:'http://localhost:8188', templateVersion:'test' };
      store.saveJob(job);
      assert.throws(() => store.archiveProject(first.id, true), /active jobs/);
      assert.throws(() => store.saveJob({...job, projectId:second.id}), /cannot move/);
      job.status='complete'; job.assetIds=[source.id]; store.saveJob(job);
      store.updateProject(first.id, {name:'First production', description:'Retained metadata'});
      store.openProject(first.id);
      store.openProject(second.id);
      assert.equal(store.projects()[0].id, second.id);
      const scoped = store.snapshot('test', false, second.id);
      assert.equal(scoped.assets.some(a => a.id === source.id), false);
      assert.equal(scoped.assets.some(a => a.id === shared.id), true);
      assert.equal(scoped.jobs.length, 0);
      assert.equal(scoped.drafts.length, 1);
      assert.equal(store.snapshot('test', false, null).assets.length, 0);
      assert.equal(store.snapshot('test', false, null).drafts.length, 0);
      await store.withProjectWork(first.id, async () => { assert.throws(() => store.archiveProject(first.id, true), /file operations/); });
      store.archiveProject(first.id, true);
      assert.throws(() => store.openProject(first.id), /Restore/);
      assert.throws(() => store.saveDraft({projectId:first.id,moduleId:'modeling',values:{}}), /Restore/);
      await assert.rejects(store.importFile(${JSON.stringify(path.resolve('public/mock/reference.png'))}, first.id), /Restore/);
      assert.equal(store.asset(source.id).projectId, first.id);
      store.archiveProject(first.id, false);
      assert.equal(store.draft(first.id,'modeling').values.turnaroundDirection, 'clockwise');
      assert.equal(store.project(first.id).name, 'First production');
      assert.equal(store.databaseStatus().foreignKeys, true);
      assert.deepEqual(store.databaseStatus().integrity, ['ok']);
      assert.equal(store.databaseStatus().foreignKeyViolations, 0);
      const backup = root + '-backup.sqlite';
      await assert.rejects(store.backupDatabase(path.join(root,'createspace.sqlite')), /outside/);
      await store.backupDatabase(backup);
      const db = new Database(backup, {readonly:true});
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assets').get().n, 3);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM drafts').get().n, 2);
      assert.deepEqual(db.pragma('quick_check'), [{quick_check:'ok'}]); db.close();
      // Recreate the pre-migration v6 layout while preserving its actual project media/drafts/jobs.
      store.db.exec('DROP TABLE asset_copies; DROP TABLE project_metadata; DROP INDEX assets_project_id; DROP INDEX jobs_project_id; DROP INDEX derivations_parent_operation; DROP INDEX scripts_project_id; DROP INDEX project_records_record_id; PRAGMA user_version=6;');
      store.close(); store = new Store(root);
      assert.equal(store.db.pragma('user_version',{simple:true}),7);
      assert.equal(store.projects().length,2);
      assert.equal(store.draft(first.id,'modeling').values.sourceImage,source.id);
      assert.equal(store.jobs()[0].id,job.id);
      assert.deepEqual(store.db.pragma('foreign_key_check'),[]);
      assert.equal(store.db.prepare('EXPLAIN QUERY PLAN SELECT * FROM assets WHERE project_id=?').all(first.id).some(r => r.detail.includes('assets_project_id')),true);
      store.close(); console.log('Project migration, isolation, copy, archive and backup passed');
    })().catch(error => {console.error(error);process.exitCode=1;});
  `;
  const output = execFileSync(require('electron'), ['-e', script], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    windowsHide: true,
  });
  expect(output).toContain('Project migration, isolation, copy, archive and backup passed');
});

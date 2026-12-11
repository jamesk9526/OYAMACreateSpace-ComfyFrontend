import { useEffect, useState } from 'react';
import { FolderOpen, Plus } from 'lucide-react';
import type { DatabaseStatus } from '../../../shared/domain';
import { flushDraftSaves, guarded, refreshLibrary, useLibrary, useShell } from '../../stores';
import { Empty, Field, Section } from '../../components/ui';
import './projects.css';

export function ProjectsWorkspace() {
  useEffect(() => {
    void guarded(refreshLibrary);
  }, []);
  const projects = useLibrary((s) => s.projects);
  const activeId = useShell((s) => s.projectId);
  const selectedId = useShell((s) => s.selectedProjectId);
  const switching = useShell((s) => s.switching);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  const visible = projects.filter(
    (p) =>
      Boolean(p.archivedAt) === archived &&
      `${p.name} ${p.description || ''}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="library-workspace projects-workspace" aria-label="Projects workspace">
      <header className="workspace-heading">
        <div>
          <h1>Projects</h1>
          <p>Open a production to work with its drafts, turntables, media and renders.</p>
        </div>
        {activeId && (
          <button
            className="smallbtn"
            disabled={switching}
            onClick={() => void guarded(() => useShell.getState().closeProject())}
          >
            Close project
          </button>
        )}
      </header>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          void guarded(async () => {
            try {
              const p = await window.oyama.createProject(name);
              await useShell.getState().setProject(p.id);
              setName('');
            } finally {
              setBusy(false);
            }
          });
        }}
      >
        <input
          aria-label="New project name"
          className="control"
          placeholder="New project name"
          maxLength={100}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="smallbtn" disabled={!name.trim() || busy || switching}>
          <Plus size={13} />
          Create project
        </button>
      </form>
      <div className="project-filter">
        <input
          className="control"
          aria-label="Search projects"
          placeholder="Search projects"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="smallbtn" aria-pressed={!archived} onClick={() => setArchived(false)}>
          Recent
        </button>
        <button className="smallbtn" aria-pressed={archived} onClick={() => setArchived(true)}>
          Archived
        </button>
      </div>
      <div className="record-list">
        {visible.map((p) => (
          <div className="project-row" key={p.id}>
            <button
              className={`record-row ${p.id === (selectedId || activeId) ? 'selected' : ''}`}
              onClick={() =>
                useShell.setState({ selectedProjectId: p.id, inspectorTab: 'Properties' })
              }
            >
              <FolderOpen size={20} />
              <span>
                <strong>{p.name}</strong>
                <small>
                  {p.assetCount || 0} assets / {p.jobCount || 0} jobs / {p.recordCount || 0} shared
                  records
                </small>
                <small>
                  {p.description ||
                    `Updated ${new Date(p.updatedAt || p.createdAt).toLocaleDateString()}`}
                </small>
              </span>
              {p.id === activeId && <span className="badge on">OPEN</span>}
              {!!p.activeJobCount && <span className="badge on">{p.activeJobCount} ACTIVE</span>}
            </button>
            {p.archivedAt ? (
              <button
                className="smallbtn"
                disabled={busy || switching}
                onClick={() =>
                  void guarded(async () => {
                    await window.oyama.archiveProject(p.id, false);
                    await refreshLibrary();
                  })
                }
              >
                Restore {p.name}
              </button>
            ) : (
              <button
                className="smallbtn project-open"
                aria-label={`Open project ${p.name}`}
                disabled={switching || busy}
                onClick={() => void guarded(() => useShell.getState().setProject(p.id))}
              >
                Open
              </button>
            )}
          </div>
        ))}
      </div>
      {!visible.length && (
        <Empty title={archived ? 'No archived projects' : 'No matching projects'}>
          Create a project or change the search.
        </Empty>
      )}
      <p className="muted">
        Project imports and outputs are stored together. Shared Characters, Locations and Wardrobe
        remain reusable library records.
      </p>
    </div>
  );
}

function ProjectDetails({ id }: { id: string }) {
  const project = useLibrary((s) => s.projects.find((p) => p.id === id))!;
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description || '');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Section title="Project details">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            void guarded(async () => {
              try {
                await window.oyama.updateProject(id, { name, description });
                await refreshLibrary();
              } finally {
                setBusy(false);
              }
            });
          }}
        >
          <Field label="Project name">
            <input
              className="control"
              aria-label="Project name"
              value={name}
              maxLength={100}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Project description">
            <textarea
              className="project-description"
              aria-label="Project description"
              value={description}
              maxLength={4000}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <button className="smallbtn" disabled={busy || !name.trim()}>
            Save project details
          </button>
        </form>
        <p className="muted">
          {project.assetCount || 0} assets / {project.jobCount || 0} jobs /{' '}
          {project.recordCount || 0} shared records
        </p>
        <p className="muted">
          Created {new Date(project.createdAt).toLocaleString()}
          <br />
          Last opened{' '}
          {project.lastOpenedAt ? new Date(project.lastOpenedAt).toLocaleString() : 'Never'}
        </p>
      </Section>
      <Section title="Project lifecycle">
        <p className="muted">
          Archiving hides a project from Recent and retains all files, drafts and history. Active or
          unresolved jobs must finish first.
        </p>
        <button
          className="smallbtn"
          disabled={busy || !!project.activeJobCount}
          onClick={() => {
            setBusy(true);
            void guarded(async () => {
              try {
                await flushDraftSaves();
                await window.oyama.archiveProject(id, !project.archivedAt);
                if (useShell.getState().projectId === id) await useShell.getState().closeProject();
                else await refreshLibrary();
              } finally {
                setBusy(false);
              }
            });
          }}
        >
          {project.archivedAt ? 'Restore project' : 'Archive project'}
        </button>
      </Section>
    </>
  );
}

export function ProjectsInspector() {
  const projects = useLibrary((s) => s.projects);
  const selectedId = useShell((s) => s.selectedProjectId);
  const activeId = useShell((s) => s.projectId);
  const selected = projects.find((p) => p.id === (selectedId || activeId)) || projects[0];
  const [status, setStatus] = useState<DatabaseStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const inspect = () => {
    setBusy(true);
    void guarded(async () => {
      try {
        setStatus(await window.oyama.databaseStatus());
      } finally {
        setBusy(false);
      }
    });
  };
  useEffect(() => {
    inspect();
  }, []);
  return (
    <>
      {selected && <ProjectDetails key={selected.id} id={selected.id} />}
      <Section title="Local database">
        <p className="muted">
          Projects, drafts, jobs, references and media metadata are saved in embedded SQLite.
        </p>
        {status && (
          <p className="muted" role="status">
            {status.engine} / schema {status.schemaVersion}
            <br />
            {status.journalMode.toUpperCase()} / foreign keys{' '}
            {status.foreignKeys ? 'enabled' : 'disabled'}
            <br />
            Integrity: {status.integrity.join(', ')} / {status.foreignKeyViolations} reference
            errors
          </p>
        )}
        <div className="row-actions">
          <button className="smallbtn" disabled={busy} onClick={inspect}>
            Check database
          </button>
          <button
            className="smallbtn"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setMessage('');
              void guarded(async () => {
                try {
                  setMessage(
                    (await window.oyama.backupDatabase())
                      ? 'Database backup saved.'
                      : 'Backup canceled.',
                  );
                } finally {
                  setBusy(false);
                }
              });
            }}
          >
            Back up database
          </button>
        </div>
        <p className="muted">
          This backup contains metadata. Managed media files must be backed up separately; a
          complete portable project package is planned.
        </p>
        {message && (
          <p className="muted" role="status">
            {message}
          </p>
        )}
      </Section>
    </>
  );
}

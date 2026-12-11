import { create } from 'zustand';
import { useEffect, useState } from 'react';
import type { Asset } from '../../../shared/domain';
import {
  UE5_MANNEQUIN_HEIGHT_CM,
  ue5DraftValues,
  ue5OptionsFromDraft,
  exportCompatibilityErrors,
  type ModelExportInfo,
} from '../../../shared/model-export';
import { Field, Section, Toggle } from '../../components/ui';
import { draftKey, patchDraft, useDrafts, useShell } from '../../stores';

const useExportStatus = create<{
  pending: boolean;
  assetId: string | null;
  message: string;
  error: boolean;
}>(() => ({ pending: false, assetId: null, message: '', error: false }));
function useExportDraft() {
  const projectId = useShell((state) => state.projectId);
  const values = useDrafts((state) => state.drafts[draftKey(projectId, 'modeling')]?.values);
  return { projectId, values: values ?? {}, settings: ue5DraftValues(values ?? {}) };
}
export function ModelFbxButton({ asset }: { asset?: Asset }) {
  const { projectId, values } = useExportDraft();
  const pending = useExportStatus((state) => state.pending);
  async function exportFbx() {
    if (!projectId || !asset || useExportStatus.getState().pending) return;
    useExportStatus.setState({
      pending: true,
      assetId: asset.id,
      message: 'Exporting FBX…',
      error: false,
    });
    try {
      const saved = await window.oyama.exportModelFbx({
        assetId: asset.id,
        projectId,
        options: ue5OptionsFromDraft(values),
      });
      const label =
        ue5OptionsFromDraft(values).profile === 'ue5'
          ? 'UE5'
          : ue5OptionsFromDraft(values).profile === 'unity'
            ? 'Unity'
            : 'Blender';
      useExportStatus.setState({
        message: saved ? `${label} FBX exported.` : 'FBX export cancelled.',
      });
    } catch (failure) {
      useExportStatus.setState({ error: true, message: String(failure) });
    } finally {
      useExportStatus.setState({ pending: false });
    }
  }
  return (
    <button
      className="smallbtn"
      disabled={!asset || asset.missing || pending}
      onClick={() => void exportFbx()}
    >
      {pending ? 'Exporting FBX…' : 'Export FBX'}
    </button>
  );
}
export function Ue5Export({ asset }: { asset?: Asset }) {
  const { settings, projectId, values } = useExportDraft();
  const status = useExportStatus();
  const [inspection, setInspection] = useState<{
    assetId: string;
    info?: ModelExportInfo;
    error?: string;
  }>();
  useEffect(() => {
    if (!asset || !projectId) return;
    let active = true;
    void window.oyama.inspectModelExport({ assetId: asset.id, projectId }).then(
      (info) => {
        if (active) setInspection({ assetId: asset.id, info });
      },
      (error) => {
        if (active) setInspection({ assetId: asset.id, error: String(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [asset?.id, projectId]);
  const current = inspection?.assetId === asset?.id ? inspection : undefined;
  const errors = current?.info
    ? exportCompatibilityErrors(current.info, ue5OptionsFromDraft(values))
    : [];
  const update = (patch: Record<string, unknown>) => {
    if (!status.pending) patchDraft(patch, 'modeling');
  };
  return (
    <Section title="FBX export · compatibility">
      <p className="muted">
        {asset
          ? `Export the viewed model: ${asset.name}`
          : 'Select or import a model. FBX supports static meshes, rigs and animation.'}
      </p>
      <Field label="Compatibility profile">
        <select
          className="control"
          aria-label="FBX compatibility profile"
          value={settings.fbxProfile}
          disabled={status.pending}
          onChange={(event) => update({ fbxProfile: event.target.value })}
        >
          <option value="ue5">Unreal Engine 5 · Z up</option>
          <option value="unity">Unity · Y up</option>
          <option value="blender">Blender · Z up</option>
        </select>
      </Field>
      <Field label="Export mesh type">
        <select
          className="control"
          aria-label="FBX mesh type"
          value={settings.fbxMeshType}
          disabled={status.pending}
          onChange={(event) => update({ fbxMeshType: event.target.value })}
        >
          <option value="auto">Auto · preserve source rig</option>
          <option value="static">Static mesh · bake rest geometry</option>
          <option value="skeletal">Skeletal mesh · require weights</option>
        </select>
      </Field>
      <Field label="Export height · cm (0 = source)">
        <input
          key={settings.ue5HeightCm}
          className="control"
          aria-label="UE5 export height"
          type="number"
          min={0}
          max={100000}
          step="any"
          defaultValue={settings.ue5HeightCm}
          disabled={status.pending}
          onBlur={(event) => {
            const value = Math.min(100000, Math.max(0, Number(event.target.value) || 0));
            event.target.value = String(value);
            patchDraft({ ue5HeightCm: value }, 'modeling');
          }}
        />
      </Field>
      <p className="muted">
        Default: UE5 Manny height · {UE5_MANNEQUIN_HEIGHT_CM} cm. Enter 0 to retain source scale.
      </p>
      <div>
        <button
          className="smallbtn"
          disabled={status.pending}
          onClick={() => update({ ue5HeightCm: UE5_MANNEQUIN_HEIGHT_CM })}
        >
          Mannequin height
        </button>{' '}
        <button
          className="smallbtn"
          disabled={status.pending}
          onClick={() => update({ ue5HeightCm: 0 })}
        >
          Source size
        </button>
      </div>
      <Field label="Static polygons to keep · %">
        <input
          key={settings.ue5KeepPercent}
          className="control"
          aria-label="UE5 static polygons to keep"
          type="number"
          min={10}
          max={100}
          step={1}
          defaultValue={settings.ue5KeepPercent}
          disabled={status.pending}
          onBlur={(event) => {
            const value = Math.min(
              100,
              Math.max(10, Math.round(Number(event.target.value) || 100)),
            );
            event.target.value = String(value);
            patchDraft({ ue5KeepPercent: value }, 'modeling');
          }}
        />
      </Field>
      <Toggle
        label="Triangulate for export"
        checked={settings.ue5Triangulate}
        onChange={(value) => update({ ue5Triangulate: value })}
      />
      <Toggle
        label="Recalculate export normals"
        checked={settings.ue5RecalculateNormals}
        onChange={(value) => update({ ue5RecalculateNormals: value })}
      />
      <Toggle
        label="Export animations"
        checked={settings.ue5IncludeAnimations}
        onChange={(value) => update({ ue5IncludeAnimations: value })}
      />
      <Field label="Animation bake rate">
        <select
          className="control"
          aria-label="FBX animation bake rate"
          value={settings.fbxBakeFps}
          disabled={status.pending}
          onChange={(event) => update({ fbxBakeFps: Number(event.target.value) })}
        >
          <option value={30}>30 fps</option>
          <option value={60}>60 fps</option>
        </select>
      </Field>
      <Field label="Texture delivery">
        <select
          className="control"
          aria-label="FBX texture delivery"
          value={settings.fbxTextureMode}
          disabled={status.pending}
          onChange={(event) => update({ fbxTextureMode: event.target.value })}
        >
          <option value="embedded">Embed connected textures</option>
          <option value="external">Alongside FBX · portable texture folder</option>
        </select>
      </Field>
      <Toggle
        label="Export tangents (requires UVs)"
        checked={settings.fbxExportTangents}
        onChange={(value) => update({ fbxExportTangents: value })}
      />
      {current?.info && (
        <p className="muted">
          Source: {current.info.skeletal ? `${current.info.joints} weighted joints` : 'static mesh'}{' '}
          · {current.info.clips} clips{current.info.morphTargets ? ' · morph targets' : ''}
          {current.info.missingUv ? ' · missing UVs' : ''}.
        </p>
      )}
      {current?.error && <p className="validation">{current.error}</p>}
      {errors.map((error) => (
        <p className="validation" key={error}>
          {error}
        </p>
      ))}
      {settings.fbxMeshType === 'static' && (
        <p className="muted">
          Static export bakes rest geometry and removes bones, clips and morph targets from the
          copy.
        </p>
      )}
      <p className="muted">
        Centimeter FBX units, preserved UVs / vertex colors and no extra leaf bones. Keep 100%
        polygons for skeletal meshes. Refinements affect the FBX copy; source retained.
      </p>
      <p className="muted">
        {settings.fbxProfile === 'unity'
          ? 'Unity: enable Convert Units, keep Scale Factor 1, and use Generic Rig for source bones. Humanoid requires avatar mapping.'
          : settings.fbxProfile === 'blender'
            ? 'Blender: import FBX with automatic unit and axis conversion. Height in centimeters becomes meters in the scene.'
            : 'UE5: import as Static or Skeletal to match the export. Use Import Normals and Tangents when exporting tangents; otherwise let UE compute tangents.'}
      </p>
      <p className="muted">
        Use Export FBX below. Requires installed Blender (4.5 preferred). Keep an external texture
        folder beside its FBX when moving it. Review PBR materials and retarget source rigs in the
        destination editor.
      </p>
      {status.assetId === asset?.id && status.message && (
        <p role="status" className={status.error ? 'validation' : 'muted'}>
          {status.message}
        </p>
      )}
    </Section>
  );
}

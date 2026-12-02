import { useMemo, useRef, useState } from 'react';
import { useCloStore } from '../../store/useCloStore';
import { useWorkspaceStore, workspaceRequest } from '../../store/useWorkspaceStore';
import { downloadFile } from '../../utils/download';
import { BUNKA_MEASUREMENT_FIELDS, BUNKA_SIZES, draftBunkaBlock, exportBunkaGradingSvg, type BunkaMeasurements } from '../../utils/patternDrafting';
import { createDefaultProject, normalizeProject } from '../../utils/projectData';
import type { CloProject } from '../../types/cad';
import { Dialog } from './Dialog';
import { Select } from './Select';

export function PatternDraftDialog({ onClose }: { onClose: () => void }) {
  const [size, setSize] = useState<keyof typeof BUNKA_SIZES | 'Custom'>('M');
  const [custom, setCustom] = useState<Partial<BunkaMeasurements>>({ ...BUNKA_SIZES.M });
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState<CloProject>();
  const [error, setError] = useState('');
  const owner = useRef(useWorkspaceStore.getState().user?.id);
  const measurements = size === 'Custom' ? custom : BUNKA_SIZES[size];
  const { block, measurementError } = useMemo(() => {
    try { return { block: draftBunkaBlock(measurements as BunkaMeasurements), measurementError: '' }; }
    catch (failure) { return { measurementError: (failure as Error).message }; }
  }, [measurements]);

  async function createDesign() {
    if (!block || busy) return;
    setBusy(true);
    setError('');
    try {
      if (useWorkspaceStore.getState().user?.id !== owner.current) throw new Error('Your account changed. Open drafting again.');
      if (useWorkspaceStore.getState().page === 'editor') {
        await useCloStore.getState().saveActiveProject();
        if (!useCloStore.getState().isSaved) throw new Error('Save your current edits before creating a block.');
      }
      if (useWorkspaceStore.getState().user?.id !== owner.current) throw new Error('Your account changed. Open drafting again.');
      const project = prepared ?? normalizeProject({
        ...createDefaultProject('tshirt', `Bunka block · ${size}`), id: crypto.randomUUID(), templateId: 'custom-pattern',
        pieces: block.pieces, seams: block.seams, avatar: block.avatar, decals: [], canvasViewMode: 'pieces',
      });
      setPrepared(project);
      try { await workspaceRequest('/projects/batch', 'POST', { upserts: [{ project, version: 0 }], deletes: [] }); }
      catch (failure) {
        const existing = await workspaceRequest<{ project: unknown }>('/projects/' + encodeURIComponent(project.id)).catch(() => null);
        if (!existing || normalizeProject(existing.project).id !== project.id) throw failure;
      }
      if (useWorkspaceStore.getState().user?.id !== owner.current) throw new Error('Open the saved block in its original workspace.');
      await useWorkspaceStore.getState().refreshDesigns();
      await useWorkspaceStore.getState().openDesign(project.id);
      if (useCloStore.getState().activeProjectId !== project.id) throw new Error('Block saved. Open it from your workspace when your connection is ready.');
      useCloStore.getState().setLayout(window.matchMedia('(max-width: 1023px)').matches ? 'pattern-only' : 'dual');
      onClose();
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  function exportGrading() {
    try {
      downloadFile(exportBunkaGradingSvg(size === 'Custom' ? custom as BunkaMeasurements : undefined), 'bunka-grading.svg', 'image/svg+xml;charset=utf-8');
    } catch (failure) { setError((failure as Error).message); }
  }

  return <Dialog open title="Draft a Bunka block" onClose={() => { if (!busy) onClose(); }}>
    <div className="space-y-4">
      <fieldset disabled={busy || !!prepared} className="space-y-4">
        <label className="block text-sm">Size
          <Select tone="light" className="account-input" value={size} onChange={(value) => setSize(value as typeof size)} options={[
            { value: 'S', label: 'S · Table 13' }, { value: 'M', label: 'M · Table 13' },
            { value: 'L', label: 'L · Table 13' }, { value: 'Custom', label: 'Custom measurements' },
          ]} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          {BUNKA_MEASUREMENT_FIELDS.map(([key, label, min, max]) => <label key={key} className="block text-sm">{label} (cm)
            <input type="number" min={min} max={max} step="any" readOnly={size !== 'Custom'} className="account-input"
              value={measurements[key] ?? ''} onChange={(event) => {
                const value = event.target.valueAsNumber;
                setCustom((current) => ({ ...current, [key]: Number.isFinite(value) ? value : undefined }));
              }} />
          </label>)}
        </div>
      </fieldset>
      {block && <dl aria-label="Draft dimensions" className="grid grid-cols-2 gap-2 rounded-lg border border-stone-200 bg-white p-3 text-sm">
        <div><dt className="text-stone-600">Half-bodice width</dt><dd>{block.dimensions.halfBust.toFixed(1)} cm</dd></div>
        <div><dt className="text-stone-600">Bust line depth</dt><dd>{block.dimensions.bustDepth.toFixed(1)} cm</dd></div>
        <div><dt className="text-stone-600">Sleeve cap height</dt><dd>{block.dimensions.capHeight.toFixed(1)} cm</dd></div>
        <div><dt className="text-stone-600">Panels</dt><dd>Front, back, two sleeves</dd></div>
      </dl>}
      {(error || measurementError) && <p role="alert" className="text-sm text-red-800">{error || measurementError}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!block || busy} onClick={() => { void createDesign(); }}
          className="rounded-lg bg-teal-800 px-4 py-2 text-sm text-white disabled:opacity-40">{busy ? 'Saving block…' : prepared ? 'Retry opening block' : 'Create block design'}</button>
        <button type="button" disabled={busy || !block} onClick={exportGrading}
          className="rounded-lg border border-stone-300 px-4 py-2 text-sm disabled:opacity-40">Export grading SVG</button>
      </div>
    </div>
  </Dialog>;
}

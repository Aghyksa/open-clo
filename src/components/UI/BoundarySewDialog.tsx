import React from 'react';
import type { PatternPiece, SeamEdge, StitchType } from '../../types/cad';
import { useCloStore } from '../../store/useCloStore';
import { getBoundaryChain, matchSeamChains, type BoundarySelection, type ChainSegment } from '../../utils/seamChains';
import { getPatternBounds, getPatternEdgeLength } from '../../utils/patternGeometry';
import { STITCH_PRESETS } from '../../utils/patternPresets';
import { Dialog } from './Dialog';

const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm disabled:opacity-50';
type BoundaryForm = { pieceId: string; start: string; end: string; direction: 'forward' | 'backward'; from: string; to: string };
const initialBoundary = (pieceId: string): BoundaryForm => ({ pieceId, start: '1', end: '1', direction: 'forward', from: '0', to: '100' });
const selection = (form: BoundaryForm): BoundarySelection => ({ pieceId: form.pieceId, startEdge: Number(form.start) - 1,
  endEdge: Number(form.end) - 1, direction: form.direction, startParam: Number(form.from) / 100, endParam: Number(form.to) / 100 });

function edgePath(piece: PatternPiece, edge: SeamEdge): string {
  const a = piece.points[edge.edgeIndex], b = piece.points[(edge.edgeIndex + 1) % piece.points.length];
  const from = edge.paramStart ?? 0, to = edge.paramEnd ?? 1, curve = piece.edgeCurvatures?.[edge.edgeIndex];
  if (!curve) return `M${a.x + (b.x - a.x) * from} ${a.y + (b.y - a.y) * from} L${a.x + (b.x - a.x) * to} ${a.y + (b.y - a.y) * to}`;
  const c = { x: (a.x + b.x) / 2 + curve.cpx, y: (a.y + b.y) / 2 + curve.cpy };
  const point = (t: number) => ({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
    y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * b.y });
  const start = point(from), end = point(to), span = to - from;
  const control = { x: start.x + span * ((1 - from) * (c.x - a.x) + from * (b.x - c.x)),
    y: start.y + span * ((1 - from) * (c.y - a.y) + from * (b.y - c.y)) };
  return `M${start.x} ${start.y} Q${control.x} ${control.y} ${end.x} ${end.y}`;
}

function BoundaryPreview({ piece, segments, showNumbers, onPick }: {
  piece: PatternPiece; segments: ChainSegment[]; showNumbers: boolean; onPick: (edge: number) => void;
}) {
  const bounds = getPatternBounds(piece), padding = Math.max(bounds.width, bounds.height) * .12 || 10;
  const size = Math.max(bounds.width, bounds.height) || 1;
  const selected = new Map(segments.map((segment) => [segment.edge.edgeIndex, segment.edge]));
  const firstEdge = segments[0]?.edge, lastEdge = segments.at(-1)?.edge;
  return <svg viewBox={`${bounds.minX - padding} ${bounds.minY - padding} ${bounds.width + padding * 2} ${bounds.height + padding * 2}`}
    aria-label={`${piece.name} boundary preview. Select an edge to choose it.`} className="w-full h-56 bg-white rounded-lg border border-stone-200">
    {piece.points.map((point, index) => {
      const next = piece.points[(index + 1) % piece.points.length];
      const curve = piece.edgeCurvatures?.[index];
      const center = { x: (point.x + next.x) / 2 + (curve?.cpx || 0) / 2, y: (point.y + next.y) / 2 + (curve?.cpy || 0) / 2 };
      const full = { pieceId: piece.id, edgeIndex: index };
      const labeled = showNumbers || index === firstEdge?.edgeIndex || index === lastEdge?.edgeIndex;
      return <g key={point.id}>
        <path d={edgePath(piece, full)} fill="none" stroke="#a8a29e" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        {selected.has(index) && <path d={edgePath(piece, selected.get(index)!)} fill="none" stroke="#0f766e" strokeWidth={4} vectorEffect="non-scaling-stroke" />}
        <path d={edgePath(piece, full)} fill="none" stroke="transparent" strokeWidth={14} vectorEffect="non-scaling-stroke"
          role="button" tabIndex={0} aria-label={`Choose edge ${index + 1}, ${getPatternEdgeLength(piece, index).toFixed(1)} cm`}
          onClick={() => onPick(index)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onPick(index); } }}
          className="cursor-pointer focus:stroke-amber-400 focus:outline-none" />
        {labeled && <text x={center.x} y={center.y} fontSize={size / 22} textAnchor="middle" dominantBaseline="middle"
          fill={selected.has(index) ? '#0f766e' : '#57534e'} stroke="white" strokeWidth={size / 110} paintOrder="stroke" pointerEvents="none">{index + 1}</text>}
      </g>;
    })}
    {firstEdge && <g><path d={edgePath(piece, { ...firstEdge, paramEnd: firstEdge.paramStart })} stroke="#b45309" strokeWidth={10}
      strokeLinecap="round" vectorEffect="non-scaling-stroke" /><title>Orange marker is the boundary start</title></g>}
  </svg>;
}

function BoundaryCard({ label, pieces, form, onChange, chain, error }: {
  label: string; pieces: PatternPiece[]; form: BoundaryForm; onChange: (form: BoundaryForm) => void;
  chain: { segments: ChainSegment[]; lengthCm: number } | null; error: string | null;
}) {
  const piece = pieces.find((item) => item.id === form.pieceId);
  const [showNumbers, setShowNumbers] = React.useState(false);
  const [picking, setPicking] = React.useState<'start' | 'end'>('start');
  const update = (values: Partial<BoundaryForm>) => onChange({ ...form, ...values });
  return <fieldset className="min-w-0 border border-stone-300 rounded-xl p-4 space-y-3">
    <legend className="px-2 font-semibold">{label}</legend>
    <label className="block text-sm space-y-1">Panel
      <select className={inputClass} value={form.pieceId} onChange={(event) => onChange(initialBoundary(event.currentTarget.value))} required>
        {pieces.map((item) => <option key={item.id} value={item.id} disabled={item.locked}>{item.name}{item.locked ? ' (locked)' : ''}</option>)}
      </select>
    </label>
    {piece && <>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span>Pick in preview</span>
        {(['start', 'end'] as const).map((target) => <button key={target} type="button" aria-pressed={picking === target}
          className={`rounded-md px-2 py-1 border ${picking === target ? 'border-teal-700 bg-teal-50 text-teal-800' : 'border-stone-300'}`}
          onClick={() => setPicking(target)}>{target === 'start' ? 'Start edge' : 'End edge'}</button>)}
        <button type="button" aria-pressed={showNumbers} onClick={() => setShowNumbers((value) => !value)}
          className="text-teal-800 underline ml-auto">{showNumbers ? 'Hide' : 'Show'} edge numbers</button>
      </div>
      <BoundaryPreview piece={piece} segments={chain?.segments || []} showNumbers={showNumbers}
        onPick={(index) => { update({ [picking]: String(index + 1) }); if (picking === 'start') setPicking('end'); }} />
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm space-y-1">Start edge
          <input type="number" min={1} max={piece.points.length} step={1} required value={form.start} className={inputClass}
            onChange={(event) => update({ start: event.currentTarget.value })} />
        </label>
        <label className="block text-sm space-y-1">End edge
          <input type="number" min={1} max={piece.points.length} step={1} required value={form.end} className={inputClass}
            onChange={(event) => update({ end: event.currentTarget.value })} />
        </label>
      </div>
      <label className="block text-sm space-y-1">Follow the edge numbers
        <select value={form.direction} className={inputClass} onChange={(event) => {
          const direction = event.currentTarget.value as BoundaryForm['direction'];
          update({ direction, from: direction === 'forward' ? '0' : '100', to: direction === 'forward' ? '100' : '0' });
        }}>
          <option value="forward">Forward (+1, wrap after the last edge)</option>
          <option value="backward">Backward (−1, wrap before edge 1)</option>
        </select>
      </label>
      <details className="text-sm"><summary className="cursor-pointer text-stone-600">Partial first / last edge</summary>
        <p className="text-xs text-stone-500 mt-2 mb-3">0% is an edge’s numbered start; 100% is its end. Backward boundaries start at 100% and finish at 0%.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">Start position (%)<input className={inputClass} type="number" min={0} max={100} step={.1} required value={form.from}
            onChange={(event) => update({ from: event.currentTarget.value })} /></label>
          <label className="block space-y-1">End position (%)<input className={inputClass} type="number" min={0} max={100} step={.1} required value={form.to}
            onChange={(event) => update({ to: event.currentTarget.value })} /></label>
        </div>
      </details>
    </>}
    {chain && <p className="text-sm font-medium text-teal-800">{chain.segments.length} edges · {chain.lengthCm.toFixed(1)} cm</p>}
    {error && <p className="text-xs text-red-700" role="status">{error}</p>}
  </fieldset>;
}

export function BoundarySewDialog({ onClose, onSewn }: { onClose: () => void; onSewn: (count: number) => void }) {
  const { pieces, selectedPieceId, stitchSettings, addBoundarySeam } = useCloStore();
  const first = pieces.find((piece) => piece.id === selectedPieceId && !piece.locked) || pieces.find((piece) => !piece.locked);
  const second = pieces.find((piece) => piece.id !== first?.id && !piece.locked) || first;
  const [formA, setFormA] = React.useState(() => initialBoundary(first?.id || ''));
  const [formB, setFormB] = React.useState(() => initialBoundary(second?.id || ''));
  const [stitch, setStitch] = React.useState<StitchType>(stitchSettings.defaultType || 'single-needle');
  const [error, setError] = React.useState<string | null>(null);
  const preview = React.useMemo(() => {
    const prepare = (form: BoundaryForm) => {
      const piece = pieces.find((item) => item.id === form.pieceId);
      try { if (!piece) throw new Error('Choose a panel.'); return { chain: getBoundaryChain(piece, selection(form)), error: null }; }
      catch (failure) { return { chain: null, error: failure instanceof Error ? failure.message : 'Choose a valid boundary.' }; }
    };
    const a = prepare(formA), b = prepare(formB);
    const count = a.chain && b.chain ? matchSeamChains('preview', a.chain.segments, b.chain.segments, { strength: 1 }).length : 0;
    return { a, b, count };
  }, [pieces, formA, formB]);
  const difference = preview.a.chain && preview.b.chain ? Math.abs(preview.a.chain.lengthCm - preview.b.chain.lengthCm) : 0;
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(null);
    try { const count = addBoundarySeam(selection(formA), selection(formB), stitch); onSewn(count); onClose(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not sew these boundaries.'); }
  };
  return <Dialog open onClose={onClose} title="Sew a continuous boundary" wide>
    <p className="text-sm text-stone-600 mb-5">Choose the panels, then pick the first and last edges of each seam. All edges between them are connected in one step. Orange start markers will meet; you can undo the whole seam once.</p>
    <form onSubmit={submit} className="space-y-5">
      <div className="grid md:grid-cols-2 gap-4">
        <BoundaryCard label="Panel A boundary" pieces={pieces} form={formA} onChange={(value) => { setFormA(value); setError(null); }} chain={preview.a.chain} error={preview.a.error} />
        <BoundaryCard label="Panel B boundary" pieces={pieces} form={formB} onChange={(value) => { setFormB(value); setError(null); }} chain={preview.b.chain} error={preview.b.error} />
      </div>
      {difference > .1 && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status">
        One boundary is {difference.toFixed(1)} cm longer. Check that this is intentional ease or gathering before sewing. The pattern dimensions stay the same.
      </p>}
      <label className="block text-sm space-y-1">Stitch type<select value={stitch} onChange={(event) => setStitch(event.currentTarget.value as StitchType)} className={inputClass}>
        {STITCH_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
      </select></label>
      {error && <p className="text-red-700 text-sm" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-3 justify-between items-center">
        <p className="text-xs text-stone-500">{preview.count ? `${preview.count} matching sewing segments` : 'Select valid boundaries to continue.'}</p>
        <button type="submit" disabled={!preview.count} className="rounded-lg bg-teal-800 text-white px-5 py-3 font-medium disabled:opacity-40">Sew boundaries</button>
      </div>
    </form>
  </Dialog>;
}

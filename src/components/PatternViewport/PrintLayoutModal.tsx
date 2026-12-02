import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Download, Image as ImageIcon, AlertTriangle, Printer } from 'lucide-react';
import type { PatternPiece } from '../../types/cad';
import {
  buildPrintLayout,
  computePngExportSize,
  exportPrintSheetToSvg,
  type PrintLayoutResult,
} from '../../utils/printLayout';
import { downloadFile } from '../../utils/download';

interface PrintLayoutModalProps {
  open: boolean;
  onClose: () => void;
  pieces: PatternPiece[];
  projectName: string;
}

function drawPieceOutline(ctx: CanvasRenderingContext2D, piece: PatternPiece, scale: number) {
  if (!piece.points.length) return;
  ctx.beginPath();
  ctx.moveTo(piece.points[0].x * scale, piece.points[0].y * scale);
  for (let i = 0; i < piece.points.length; i++) {
    const a = piece.points[i];
    const b = piece.points[(i + 1) % piece.points.length];
    const curve = piece.edgeCurvatures?.[i];
    if (curve) {
      const cpx = ((a.x + b.x) / 2 + curve.cpx) * scale;
      const cpy = ((a.y + b.y) / 2 + curve.cpy) * scale;
      ctx.quadraticCurveTo(cpx, cpy, b.x * scale, b.y * scale);
    } else {
      ctx.lineTo(b.x * scale, b.y * scale);
    }
  }
  ctx.closePath();
}

function loadImages(layout: PrintLayoutResult): Promise<Map<string, HTMLImageElement>> {
  const urls = new Set<string>();
  for (const pl of layout.placements) {
    for (const g of pl.piece.graphics || []) {
      if (g.type === 'image' && g.content) urls.add(g.content);
    }
  }
  const map = new Map<string, HTMLImageElement>();
  return Promise.all(
    [...urls].map(
      (url) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            map.set(url, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = url;
        })
    )
  ).then(() => map);
}

function renderPrintSheetToCanvas(
  ctx: CanvasRenderingContext2D,
  layout: PrintLayoutResult,
  images: Map<string, HTMLImageElement>,
  scale: number,
  includeCutLines: boolean,
  offsetX = 0,
  offsetY = 0
) {
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, layout.sheetWidthUnits * scale, layout.sheetHeightUnits * scale);

  for (const pl of layout.placements) {
    ctx.save();
    ctx.translate(pl.x * scale, pl.y * scale);

    drawPieceOutline(ctx, pl.piece, scale);
    ctx.fillStyle = pl.piece.fillColor || '#ffffff';
    ctx.fill();

    const graphics = pl.piece.graphics || [];
    if (graphics.length > 0) {
      ctx.save();
      drawPieceOutline(ctx, pl.piece, scale);
      ctx.clip();
      for (const g of graphics) {
        ctx.save();
        ctx.translate(g.x * scale, g.y * scale);
        ctx.rotate(g.rotation);
        if (g.flipX) ctx.scale(-1, 1);
        ctx.globalAlpha = g.opacity;
        if (g.type === 'image') {
          const img = images.get(g.content);
          if (img) {
            const gw = (g.width ?? 180) * g.scale * scale;
            const gh = (g.height ?? 180) * g.scale * scale;
            ctx.drawImage(img, -gw / 2, -gh / 2, gw, gh);
          }
        } else {
          ctx.font = `bold ${(g.fontSize || 12) * g.scale * scale}px sans-serif`;
          ctx.fillStyle = g.color;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(g.content, 0, 0);
        }
        ctx.restore();
      }
      ctx.restore();
    }

    if (includeCutLines) {
      drawPieceOutline(ctx, pl.piece, scale);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = Math.max(0.75, 0.4 * scale);
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

export const PrintLayoutModal: React.FC<PrintLayoutModalProps> = ({
  open,
  onClose,
  pieces,
  projectName,
}) => {
  const [fabricWidthCm, setFabricWidthCm] = useState(150);
  const [gapCm, setGapCm] = useState(1);
  const [includeCutLines, setIncludeCutLines] = useState(true);
  const [dpi, setDpi] = useState(150);
  const [exportingPng, setExportingPng] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const layout = useMemo(
    () => buildPrintLayout(pieces, { fabricWidthCm, gapCm }),
    [pieces, fabricWidthCm, gapCm]
  );

  const pngSize = useMemo(
    () => computePngExportSize(layout.fabricWidthCm, Math.max(1, layout.totalLengthCm), dpi),
    [layout.fabricWidthCm, layout.totalLengthCm, dpi]
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    loadImages(layout).then((images) => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const maxPreviewW = 680;
      const margin = 18;
      const sheetW = Math.max(1, layout.sheetWidthUnits);
      const sheetH = Math.max(1, layout.sheetHeightUnits);
      const scale = Math.min((maxPreviewW - margin * 2) / sheetW, 900 / Math.max(sheetH, 1));
      const drawW = Math.max(220, Math.round(sheetW * scale));
      const drawH = Math.max(120, Math.round(sheetH * scale));
      const totalW = drawW + margin * 2;
      const totalH = drawH + margin * 2 + 14;

      canvas.width = Math.round(totalW * dpr);
      canvas.height = Math.round(totalH * dpr);
      canvas.style.width = `${totalW}px`;
      canvas.style.height = `${totalH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = '#0f1219';
      ctx.fillRect(0, 0, totalW, totalH);

      renderPrintSheetToCanvas(ctx, layout, images, scale, includeCutLines, margin, margin + 14);

      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.strokeRect(margin, margin + 14, drawW, drawH);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`Fabric width: ${layout.fabricWidthCm} cm`, margin + drawW / 2, margin + 8);
    });
    return () => {
      cancelled = true;
    };
  }, [open, layout, includeCutLines]);

  if (!open) return null;

  const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pattern';

  const handleExportSvg = () => {
    setExportError(null);
    const svg = exportPrintSheetToSvg(layout, { includeCutLines });
    downloadFile(svg, `${slug}-print-${layout.fabricWidthCm}cm.svg`, 'image/svg+xml;charset=utf-8');
  };

  const handleExportPng = async () => {
    if (!layout.placements.length || layout.sheetHeightUnits <= 0) return;
    setExportingPng(true);
    setExportError(null);
    try {
      const images = await loadImages(layout);
      const offscreen = document.createElement('canvas');
      offscreen.width = pngSize.widthPx;
      offscreen.height = pngSize.heightPx;
      const ctx = offscreen.getContext('2d');
      if (!ctx) throw new Error('Could not create PNG export canvas.');
      const scale = pngSize.widthPx / Math.max(1, layout.sheetWidthUnits);
      renderPrintSheetToCanvas(ctx, layout, images, scale, includeCutLines);
      const blob = await new Promise<Blob | null>((resolve) => offscreen.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Browser could not encode PNG at this resolution.');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}-print-${layout.fabricWidthCm}cm-${pngSize.effectiveDpi}dpi.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'PNG export failed.');
    } finally {
      setExportingPng(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sublimation print layout"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-[#161922] border border-slate-700/90 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden text-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-teal-400" />
            <h2 className="font-semibold text-sm text-white">Print layout (Sublimation sheet)</h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close print layout"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-slate-800 bg-[#12151d] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs shrink-0">
          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Fabric width (cm)</span>
            <input
              type="number"
              min={20}
              max={500}
              step={5}
              value={fabricWidthCm}
              onChange={(e) => setFabricWidthCm(Math.max(20, Math.min(500, Number(e.target.value) || 150)))}
              className="bg-[#1c202c] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white text-xs outline-none focus:border-teal-500"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Gap between pieces (cm)</span>
            <input
              type="number"
              min={0}
              max={20}
              step={0.5}
              value={gapCm}
              onChange={(e) => setGapCm(Math.max(0, Math.min(20, Number(e.target.value) || 0)))}
              className="bg-[#1c202c] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white text-xs outline-none focus:border-teal-500"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-slate-400">PNG resolution (DPI)</span>
            <select
              value={dpi}
              onChange={(e) => setDpi(Number(e.target.value))}
              className="bg-[#1c202c] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white text-xs outline-none focus:border-teal-500"
            >
              <option value={72}>72 DPI (draft)</option>
              <option value={150}>150 DPI (standard)</option>
              <option value={300}>300 DPI (high detail)</option>
            </select>
          </label>
          <label className="flex items-center gap-2 self-end pb-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={includeCutLines}
              onChange={(e) => setIncludeCutLines(e.target.checked)}
              className="accent-teal-500 w-4 h-4"
            />
            <span className="text-slate-200">Include cut lines</span>
          </label>
        </div>

        <div className="px-5 py-2.5 bg-[#181c26] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              Total length:{' '}
              <strong className="text-teal-300 font-mono" data-testid="print-total-length">
                {layout.totalLengthCm.toFixed(1)} cm
              </strong>{' '}
              <span className="text-slate-400">({(layout.totalLengthCm / 100).toFixed(2)} m)</span>
            </span>
            <span>
              Copies: <strong className="text-white">{layout.totalCopies}</strong>
            </span>
            <span>
              Sheet fill: <strong className="text-white">{layout.utilizationPct}%</strong>
            </span>
          </div>
          <span className="text-[11px] text-slate-400 font-mono">
            PNG: {pngSize.widthPx} × {pngSize.heightPx} px ({pngSize.effectiveDpi} DPI)
          </span>
        </div>

        {(pngSize.capped || layout.warnings.length > 0 || exportError) && (
          <div className="px-5 py-2 bg-amber-950/50 border-b border-amber-700/40 text-amber-200 text-xs space-y-1 shrink-0">
            {pngSize.capped && (
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                <span>
                  PNG resolution was capped from {pngSize.requestedWidthPx}×{pngSize.requestedHeightPx} px to{' '}
                  {pngSize.widthPx}×{pngSize.heightPx} px ({pngSize.effectiveDpi} DPI) to keep browser memory safe. Use SVG for full vector scale.
                </span>
              </div>
            )}
            {layout.warnings.map((w, i) => (
              <div key={i} className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                <span>{w}</span>
              </div>
            ))}
            {exportError && <div className="text-rose-300">{exportError}</div>}
          </div>
        )}

        <div className="flex-1 overflow-auto p-4 bg-[#0d1016] flex justify-center items-start min-h-[220px]">
          {layout.placements.length > 0 ? (
            <canvas ref={canvasRef} className="rounded-lg shadow-lg max-w-full h-auto" />
          ) : (
            <div className="text-slate-400 text-sm py-16">No visible pattern pieces to lay out.</div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-800 bg-[#141720] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-slate-400">
            Even cut quantities are mirrored into left/right pairs. On-fold pieces are unfolded.
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={handleExportSvg}
              disabled={!layout.placements.length}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-medium disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" /> Export SVG
            </button>
            <button
              onClick={handleExportPng}
              disabled={!layout.placements.length || exportingPng}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-xs font-medium disabled:opacity-40"
            >
              <ImageIcon className="w-3.5 h-3.5" /> {exportingPng ? 'Rendering PNG…' : `Export PNG (${pngSize.effectiveDpi} DPI)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

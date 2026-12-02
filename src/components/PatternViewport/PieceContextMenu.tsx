import React from 'react';
import {
  Scissors,
  Copy,
  ClipboardPaste,
  CopyPlus,
  FlipHorizontal2,
  Trash2,
  ArrowUpToLine,
  ArrowDownToLine,
  EyeOff,
  Lock,
  Unlock,
  ImagePlus,
  Move,
  ImageOff,
  Palette,
} from 'lucide-react';
import type { PatternPiece, ReferenceImage } from '../../types/cad';
import { PIECE_BASE_COLOR_SWATCHES } from './artworkUtils';

interface PieceContextMenuProps {
  x: number;
  y: number;
  piece: PatternPiece | null;
  referenceImage?: ReferenceImage | null;
  canPaste: boolean;
  canDelete: boolean;
  onClose: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onDuplicate: () => void;
  onMirrorCopy: () => void;
  onDelete: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onHide: () => void;
  onToggleLock: () => void;
  onPlaceArtwork: () => void;
  onEditArtwork: () => void;
  onRemoveArtwork: () => void;
  onSetFillColor: (hex: string | null) => void;
  onToggleRefLock?: () => void;
  onDeleteRef?: () => void;
}

export const PieceContextMenu: React.FC<PieceContextMenuProps> = ({
  x,
  y,
  piece,
  referenceImage,
  canPaste,
  canDelete,
  onClose,
  onCut,
  onCopy,
  onPaste,
  onDuplicate,
  onMirrorCopy,
  onDelete,
  onBringToFront,
  onSendToBack,
  onHide,
  onToggleLock,
  onPlaceArtwork,
  onEditArtwork,
  onRemoveArtwork,
  onSetFillColor,
  onToggleRefLock,
  onDeleteRef,
}) => {
  const menuWidth = 236;
  const menuHeight = piece ? 515 : 120;
  const left = Math.max(8, Math.min(x, window.innerWidth - menuWidth - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - menuHeight - 8));

  const hasImageArtwork = Boolean(piece?.graphics?.some((g) => g.type === 'image'));
  const hasAnyArtwork = Boolean(piece?.graphics?.length);

  if (!piece && referenceImage) {
    return (
      <div
        role="menu"
        aria-label="Reference photo menu"
        className="fixed z-50 bg-[#1a1d26] border border-slate-600/80 rounded-xl shadow-2xl py-1.5 w-[220px] text-xs text-slate-200 backdrop-blur-md"
        style={{ left, top }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3 py-1.5 text-[10px] text-slate-400 uppercase tracking-wider font-bold border-b border-slate-700/80 mb-1 truncate">
          Ref: {referenceImage.name}
        </div>
        <button
          role="menuitem"
          onClick={() => { onToggleRefLock?.(); onClose(); }}
          className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center gap-2"
        >
          {referenceImage.locked ? <Unlock className="w-3.5 h-3.5 text-amber-400" /> : <Lock className="w-3.5 h-3.5 text-slate-400" />}
          <span>{referenceImage.locked ? 'Unlock reference' : 'Lock reference'}</span>
        </button>
        <button
          role="menuitem"
          onClick={() => { onDeleteRef?.(); onClose(); }}
          className="w-full text-left px-3 py-1.5 hover:bg-rose-950/40 text-rose-400 flex items-center gap-2"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Remove reference photo</span>
        </button>
      </div>
    );
  }

  if (!piece) {
    return (
      <div
        role="menu"
        aria-label="Canvas menu"
        className="fixed z-50 bg-[#1a1d26] border border-slate-600/80 rounded-xl shadow-2xl py-1.5 w-[200px] text-xs text-slate-200 backdrop-blur-md"
        style={{ left, top }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          role="menuitem"
          disabled={!canPaste}
          onClick={() => { onPaste(); onClose(); }}
          className="w-full text-left px-3 py-2 hover:bg-slate-700/60 flex items-center justify-between disabled:opacity-40"
        >
          <span className="flex items-center gap-2"><ClipboardPaste className="w-3.5 h-3.5" /> Paste</span>
          <span className="text-[10px] text-slate-500">⌘V</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="menu"
      aria-label={`Piece menu for ${piece.name}`}
      className="fixed z-50 bg-[#1a1d26] border border-slate-600/80 rounded-xl shadow-2xl py-1.5 w-[236px] max-h-[calc(100dvh-16px)] overflow-y-auto text-xs text-slate-200 backdrop-blur-md"
      style={{ left, top }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="px-3 py-1.5 text-[10px] text-slate-400 uppercase tracking-wider font-bold border-b border-slate-700/80 mb-1 truncate">
        {piece.name}
      </div>

      <button
        role="menuitem"
        disabled={!canDelete}
        onClick={() => { onCut(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center justify-between disabled:opacity-40"
      >
        <span className="flex items-center gap-2"><Scissors className="w-3.5 h-3.5 text-slate-400" /> Cut</span>
        <span className="text-[10px] text-slate-500">⌘X</span>
      </button>
      <button
        role="menuitem"
        onClick={() => { onCopy(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center justify-between"
      >
        <span className="flex items-center gap-2"><Copy className="w-3.5 h-3.5 text-slate-400" /> Copy</span>
        <span className="text-[10px] text-slate-500">⌘C</span>
      </button>
      <button
        role="menuitem"
        disabled={!canPaste}
        onClick={() => { onPaste(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center justify-between disabled:opacity-40"
      >
        <span className="flex items-center gap-2"><ClipboardPaste className="w-3.5 h-3.5 text-slate-400" /> Paste</span>
        <span className="text-[10px] text-slate-500">⌘V</span>
      </button>
      <button
        role="menuitem"
        onClick={() => { onDuplicate(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center justify-between"
      >
        <span className="flex items-center gap-2"><CopyPlus className="w-3.5 h-3.5 text-slate-400" /> Duplicate</span>
        <span className="text-[10px] text-slate-500">⌘D</span>
      </button>
      <button
        role="menuitem"
        onClick={() => { onMirrorCopy(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center gap-2"
      >
        <FlipHorizontal2 className="w-3.5 h-3.5 text-slate-400" />
        <span>Mirror copy</span>
      </button>
      <button
        role="menuitem"
        disabled={!canDelete}
        onClick={() => { onDelete(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-rose-950/40 text-rose-400 flex items-center gap-2 disabled:opacity-40"
      >
        <Trash2 className="w-3.5 h-3.5" />
        <span>Delete</span>
      </button>

      <div className="my-1 border-t border-slate-700/80" />

      <button
        role="menuitem"
        onClick={() => { onBringToFront(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center gap-2"
      >
        <ArrowUpToLine className="w-3.5 h-3.5 text-slate-400" />
        <span>Bring to front</span>
      </button>
      <button
        role="menuitem"
        onClick={() => { onSendToBack(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center gap-2"
      >
        <ArrowDownToLine className="w-3.5 h-3.5 text-slate-400" />
        <span>Send to back</span>
      </button>
      <button
        role="menuitem"
        onClick={() => { onHide(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center gap-2"
      >
        <EyeOff className="w-3.5 h-3.5 text-slate-400" />
        <span>Hide</span>
      </button>
      <button
        role="menuitem"
        onClick={() => { onToggleLock(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center gap-2"
      >
        {piece.locked ? <Unlock className="w-3.5 h-3.5 text-amber-400" /> : <Lock className="w-3.5 h-3.5 text-slate-400" />}
        <span>{piece.locked ? 'Unlock' : 'Lock'}</span>
      </button>

      <div className="my-1 border-t border-slate-700/80" />

      <button
        role="menuitem"
        disabled={piece.locked}
        onClick={() => { onPlaceArtwork(); onClose(); }}
        className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center gap-2 disabled:opacity-40"
      >
        <ImagePlus className="w-3.5 h-3.5 text-teal-400" />
        <span>Place artwork inside…</span>
      </button>
      {hasImageArtwork && (
        <button
          role="menuitem"
          disabled={piece.locked}
          onClick={() => { onEditArtwork(); onClose(); }}
          className="w-full text-left px-3 py-1.5 hover:bg-slate-700/60 flex items-center gap-2 disabled:opacity-40"
        >
          <Move className="w-3.5 h-3.5 text-blue-400" />
          <span>Edit artwork</span>
        </button>
      )}
      {hasAnyArtwork && (
        <button
          role="menuitem"
          disabled={piece.locked}
          onClick={() => { onRemoveArtwork(); onClose(); }}
          className="w-full text-left px-3 py-1.5 hover:bg-rose-950/40 text-rose-400 flex items-center gap-2 disabled:opacity-40"
        >
          <ImageOff className="w-3.5 h-3.5" />
          <span>Remove artwork</span>
        </button>
      )}

      <div className="my-1 border-t border-slate-700/80" />

      <div className="px-3 py-1.5 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-slate-300">
          <span className="flex items-center gap-1.5"><Palette className="w-3.5 h-3.5 text-slate-400" /> Base colour</span>
          {piece.fillColor && (
            <button
              onClick={() => { onSetFillColor(null); onClose(); }}
              className="text-[10px] text-slate-400 hover:text-white underline"
            >
              Clear
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {PIECE_BASE_COLOR_SWATCHES.map((swatch) => (
            <button
              key={swatch.hex}
              disabled={piece.locked}
              title={swatch.name}
              aria-label={`Set base colour ${swatch.name}`}
              onClick={() => { onSetFillColor(swatch.hex); onClose(); }}
              className={`w-5 h-5 rounded-md border transition-transform hover:scale-110 disabled:opacity-40 ${
                piece.fillColor?.toLowerCase() === swatch.hex.toLowerCase()
                  ? 'border-white ring-1 ring-teal-400'
                  : 'border-slate-500/80'
              }`}
              style={{ backgroundColor: swatch.hex }}
            />
          ))}
          <label
            title="Custom base colour"
            className="w-5 h-5 rounded-md border border-dashed border-slate-400 flex items-center justify-center cursor-pointer hover:border-white text-[10px] text-slate-300 overflow-hidden relative"
          >
            <span>+</span>
            <input
              type="color"
              disabled={piece.locked}
              value={piece.fillColor || '#B1472A'}
              onChange={(e) => onSetFillColor(e.target.value)}
              className="opacity-0 absolute inset-0 cursor-pointer"
            />
          </label>
        </div>
      </div>
    </div>
  );
};

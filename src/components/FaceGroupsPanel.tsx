import React, { useState } from 'react';
import {
  Lock,
  Minus,
  MousePointerClick,
  Plus,
  Trash2,
  Unlock,
} from 'lucide-react';
import { FaceGroup } from '../engine/types';
import { FACE_GROUP_PALETTE, getFaceGroupColor } from '../engine/faceGroups';

interface FaceGroupsPanelProps {
  faceGroups: FaceGroup[];
  selectedFaceCount: number;
  onCreateFaceGroup: (name: string, color?: string) => void;
  onUpdateFaceGroup: (groupId: string, patch: Partial<FaceGroup>) => void;
  onDeleteFaceGroup: (groupId: string) => void;
  onAssignSelectedFaces: (groupId: string) => void;
  onRemoveSelectedFaces: (groupId: string) => void;
  onSelectGroupFaces: (groupId: string) => void;
}

export const FaceGroupsPanel: React.FC<FaceGroupsPanelProps> = ({
  faceGroups,
  selectedFaceCount,
  onCreateFaceGroup,
  onUpdateFaceGroup,
  onDeleteFaceGroup,
  onAssignSelectedFaces,
  onRemoveSelectedFaces,
  onSelectGroupFaces,
}) => {
  const [newGroupName, setNewGroupName] = useState('Face Group');
  const [newColor, setNewColor] = useState<string>(
    FACE_GROUP_PALETTE[faceGroups.length % FACE_GROUP_PALETTE.length]
  );

  const handleCreate = () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    onCreateFaceGroup(trimmed, newColor);
    setNewGroupName('Face Group');
    setNewColor(FACE_GROUP_PALETTE[(faceGroups.length + 1) % FACE_GROUP_PALETTE.length]);
  };

  const cycleColor = (group: FaceGroup) => {
    const current = getFaceGroupColor(group);
    const idx = FACE_GROUP_PALETTE.indexOf(current);
    const next = FACE_GROUP_PALETTE[(idx + 1) % FACE_GROUP_PALETTE.length];
    onUpdateFaceGroup(group.id, { color: next });
  };

  return (
    <div className="space-y-2.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-200">Face Groups</span>
        <span className="text-[10px] text-slate-400">{selectedFaceCount} face dipilih</span>
      </div>

      {/* Create Face Group */}
      <div className="space-y-1.5 rounded-xl bg-[#11151d] border border-white/10 p-2">
        <div className="flex gap-2">
          <input
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="Nama face group"
            className="min-w-0 flex-1 h-8 px-2.5 rounded-lg bg-[#181d27] border border-white/10 text-xs text-slate-100 placeholder:text-slate-500"
          />
          <button
            type="button"
            disabled={!newGroupName.trim()}
            onClick={handleCreate}
            className="min-h-8 px-3 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold disabled:opacity-40 shrink-0"
          >
            Buat + Assign
          </button>
        </div>
        <div className="flex items-center gap-1.5 px-0.5">
          <span className="text-[10px] text-slate-400 mr-1">Warna:</span>
          {FACE_GROUP_PALETTE.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => setNewColor(hex)}
              aria-label={`Pilih warna ${hex}`}
              className={`w-5 h-5 rounded-full border transition-transform ${
                newColor === hex
                  ? 'border-white scale-110 ring-1 ring-white/60'
                  : 'border-white/20 opacity-75 hover:opacity-100'
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      </div>

      {/* Face Group List */}
      <div className="space-y-1.5 max-h-52 overflow-y-auto overscroll-contain pr-0.5">
        {faceGroups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-[#11151d]/60 px-3 py-4 text-center text-[11px] text-slate-400">
            Belum ada Face Group. Pilih beberapa face lalu tekan{' '}
            <span className="text-amber-300 font-semibold">Buat + Assign</span>.
          </div>
        ) : (
          faceGroups.map((group) => {
            const swatch = getFaceGroupColor(group);
            const isLocked = Boolean(group.locked);

            return (
              <div
                key={group.id}
                className="rounded-xl border border-white/10 bg-[#11151d] p-2 space-y-1.5"
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => cycleColor(group)}
                    className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/30 disabled:opacity-60"
                    style={{ backgroundColor: swatch }}
                    title="Ketuk untuk ganti warna highlight"
                    aria-label={`Ganti warna ${group.name}`}
                  />
                  <input
                    value={group.name}
                    onChange={(e) => onUpdateFaceGroup(group.id, { name: e.target.value })}
                    disabled={isLocked}
                    aria-label="Nama face group"
                    className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-slate-100 focus:outline-none focus:bg-[#1a202c] rounded px-1 py-0.5 truncate disabled:opacity-70"
                  />
                  <span className="text-[10px] text-slate-400 font-mono-num shrink-0">
                    {group.faceIds.length}f
                  </span>

                  <button
                    type="button"
                    disabled={group.faceIds.length === 0}
                    onClick={() => onSelectGroupFaces(group.id)}
                    title="Pilih semua face di group ini"
                    className="w-7 h-7 rounded-md bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 flex items-center justify-center disabled:opacity-35 shrink-0"
                  >
                    <MousePointerClick className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isLocked || selectedFaceCount === 0}
                    onClick={() => onAssignSelectedFaces(group.id)}
                    title="Tambahkan face terpilih ke group ini"
                    className="w-7 h-7 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 flex items-center justify-center disabled:opacity-35 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isLocked || selectedFaceCount === 0}
                    onClick={() => onRemoveSelectedFaces(group.id)}
                    title="Hapus face terpilih dari group ini"
                    className="w-7 h-7 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center disabled:opacity-35 shrink-0"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateFaceGroup(group.id, { locked: !isLocked })}
                    aria-label={isLocked ? `Buka kunci ${group.name}` : `Kunci ${group.name}`}
                    aria-pressed={isLocked}
                    title={isLocked ? 'Buka kunci group' : 'Kunci group'}
                    className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
                      isLocked
                        ? 'bg-orange-500/20 text-orange-300'
                        : 'bg-white/5 text-slate-500 hover:text-slate-200'
                    }`}
                  >
                    {isLocked ? (
                      <Lock className="w-3.5 h-3.5" />
                    ) : (
                      <Unlock className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => onDeleteFaceGroup(group.id)}
                    aria-label={`Hapus ${group.name}`}
                    title="Hapus face group"
                    className="w-7 h-7 rounded-md bg-red-500/15 hover:bg-red-500/25 text-red-300 flex items-center justify-center disabled:opacity-35 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-3 pl-5 text-[11px]">
                  <label className="flex items-center gap-1.5 cursor-pointer select-none text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(group.highlight)}
                      onChange={(e) =>
                        onUpdateFaceGroup(group.id, { highlight: e.target.checked })
                      }
                      className="w-3.5 h-3.5 rounded accent-violet-400"
                    />
                    <span>Highlight face</span>
                  </label>
                </div>
              </div>
            );
          })
        )}
      </div>

      <p className="text-[10px] text-slate-500">
        Ketuk titik warna pada group untuk mengganti warna highlight face di viewport.
      </p>
    </div>
  );
};

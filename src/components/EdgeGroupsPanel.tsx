import React, { useState } from 'react';
import {
  Lock,
  Minus,
  MousePointerClick,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import { EdgeGroup } from '../engine/types';
import { getEdgeGroupColor } from '../engine/edgeGroups';

interface EdgeGroupsPanelProps {
  edgeGroups: EdgeGroup[];
  selectedEdgeCount: number;
  onCreateEdgeGroup: (name: string, options?: { markSeam?: boolean; markCrease?: boolean }) => void;
  onUpdateEdgeGroup: (groupId: string, patch: Partial<EdgeGroup>) => void;
  onDeleteEdgeGroup: (groupId: string) => void;
  onAssignSelectedEdges: (groupId: string) => void;
  onRemoveSelectedEdges: (groupId: string) => void;
  onSelectGroupEdges: (groupId: string) => void;
  onRunUvUnwrap: () => void;
}

export const EdgeGroupsPanel: React.FC<EdgeGroupsPanelProps> = ({
  edgeGroups,
  selectedEdgeCount,
  onCreateEdgeGroup,
  onUpdateEdgeGroup,
  onDeleteEdgeGroup,
  onAssignSelectedEdges,
  onRemoveSelectedEdges,
  onSelectGroupEdges,
  onRunUvUnwrap,
}) => {
  const [newGroupName, setNewGroupName] = useState('Edge Group');
  const [newAsSeam, setNewAsSeam] = useState(false);
  const [newAsCrease, setNewAsCrease] = useState(false);

  const hasSeamGroups = edgeGroups.some((g) => g.markSeam && g.edgeKeys.length > 0);

  const handleCreate = () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    onCreateEdgeGroup(trimmed, {
      markSeam: newAsSeam,
      markCrease: newAsCrease,
    });
    setNewGroupName('Edge Group');
  };

  return (
    <div className="space-y-2.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-200">Edge Groups</span>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-slate-400">{selectedEdgeCount} edge dipilih</span>
          <button
            type="button"
            onClick={onRunUvUnwrap}
            title={
              hasSeamGroups
                ? 'Jalankan UV Wrap menggunakan edge group yang ditandai Mark Seam'
                : 'Jalankan Auto UV Wrap (tandai Mark Seam agar potongan UV rapi)'
            }
            className={`min-h-[28px] px-2 rounded-lg text-[10px] font-semibold flex items-center gap-1 border transition-colors ${
              hasSeamGroups
                ? 'bg-rose-500/20 border-rose-400/60 text-rose-200 hover:bg-rose-500/30'
                : 'bg-[#262b38] border-white/10 text-slate-200 hover:bg-[#313849]'
            }`}
          >
            <Scissors className="w-3 h-3" />
            <span>{hasSeamGroups ? 'UV Wrap (Seam)' : 'Auto UV Wrap'}</span>
          </button>
        </div>
      </div>

      {/* Create Edge Group */}
      <div className="space-y-1.5 rounded-xl bg-[#11151d] border border-white/10 p-2">
        <div className="flex gap-2">
          <input
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreate();
            }}
            placeholder="Nama edge group"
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
        <div className="flex flex-wrap items-center gap-3 px-0.5 text-[11px] text-slate-300">
          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={newAsSeam}
              onChange={(e) => setNewAsSeam(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-rose-500"
            />
            <span className="text-rose-300">Mark Seam</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={newAsCrease}
              onChange={(e) => setNewAsCrease(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-fuchsia-500"
            />
            <span className="text-fuchsia-300">Mark Crease</span>
          </label>
        </div>
      </div>

      {/* Edge Group List */}
      <div className="space-y-1.5 max-h-52 overflow-y-auto overscroll-contain pr-0.5">
        {edgeGroups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-[#11151d]/60 px-3 py-4 text-center text-[11px] text-slate-400">
            Belum ada Edge Group. Pilih beberapa edge lalu tekan <span className="text-amber-300 font-semibold">Buat + Assign</span>.
          </div>
        ) : (
          edgeGroups.map((group) => {
            const swatch = getEdgeGroupColor(group);
            const isLocked = Boolean(group.locked);
            const isSeam = Boolean(group.markSeam);
            const isCrease = Boolean(group.markCrease);
            const creaseWeight = group.creaseWeight ?? 1;

            return (
              <div
                key={group.id}
                className="rounded-xl border border-white/10 bg-[#11151d] p-2 space-y-2"
              >
                {/* Top row: swatch, name, count, actions */}
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                    style={{ backgroundColor: swatch }}
                    title={`Warna highlight: ${swatch}`}
                  />
                  <input
                    value={group.name}
                    onChange={(e) => onUpdateEdgeGroup(group.id, { name: e.target.value })}
                    disabled={isLocked}
                    aria-label="Nama edge group"
                    className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-slate-100 focus:outline-none focus:bg-[#1a202c] rounded px-1 py-0.5 truncate disabled:opacity-70"
                  />
                  <span className="text-[10px] text-slate-400 font-mono-num shrink-0">
                    {group.edgeKeys.length}e
                  </span>

                  <button
                    type="button"
                    disabled={group.edgeKeys.length === 0}
                    onClick={() => onSelectGroupEdges(group.id)}
                    title="Pilih semua edge di group ini"
                    className="w-7 h-7 rounded-md bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 flex items-center justify-center disabled:opacity-35 shrink-0"
                  >
                    <MousePointerClick className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isLocked || selectedEdgeCount === 0}
                    onClick={() => onAssignSelectedEdges(group.id)}
                    title="Tambahkan edge terpilih ke group ini"
                    className="w-7 h-7 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 flex items-center justify-center disabled:opacity-35 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isLocked || selectedEdgeCount === 0}
                    onClick={() => onRemoveSelectedEdges(group.id)}
                    title="Hapus edge terpilih dari group ini"
                    className="w-7 h-7 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center disabled:opacity-35 shrink-0"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateEdgeGroup(group.id, { locked: !isLocked })}
                    aria-label={isLocked ? `Buka kunci ${group.name}` : `Kunci ${group.name}`}
                    aria-pressed={isLocked}
                    title={isLocked ? 'Buka kunci group' : 'Kunci group'}
                    className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
                      isLocked ? 'bg-orange-500/20 text-orange-300' : 'bg-white/5 text-slate-500 hover:text-slate-200'
                    }`}
                  >
                    {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => onDeleteEdgeGroup(group.id)}
                    aria-label={`Hapus ${group.name}`}
                    title="Hapus edge group"
                    className="w-7 h-7 rounded-md bg-red-500/15 hover:bg-red-500/25 text-red-300 flex items-center justify-center disabled:opacity-35 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Checkboxes row */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-4 text-[11px]">
                  <label className="flex items-center gap-1.5 cursor-pointer select-none text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(group.highlight)}
                      onChange={(e) =>
                        onUpdateEdgeGroup(group.id, { highlight: e.target.checked })
                      }
                      className="w-3.5 h-3.5 rounded accent-cyan-400"
                    />
                    <span>Highlight edge</span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer select-none text-rose-300">
                    <input
                      type="checkbox"
                      checked={isSeam}
                      onChange={(e) =>
                        onUpdateEdgeGroup(group.id, {
                          markSeam: e.target.checked,
                          highlight: e.target.checked ? true : group.highlight,
                        })
                      }
                      className="w-3.5 h-3.5 rounded accent-rose-500"
                    />
                    <Scissors className="w-3 h-3" />
                    <span>Mark seam</span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer select-none text-fuchsia-300">
                    <input
                      type="checkbox"
                      checked={isCrease}
                      onChange={(e) =>
                        onUpdateEdgeGroup(group.id, {
                          markCrease: e.target.checked,
                          highlight: e.target.checked ? true : group.highlight,
                          creaseWeight: group.creaseWeight ?? 1,
                        })
                      }
                      className="w-3.5 h-3.5 rounded accent-fuchsia-500"
                    />
                    <Sparkles className="w-3 h-3" />
                    <span>Mark crease</span>
                  </label>
                </div>

                {/* Optional crease weight slider when Mark Crease is active */}
                {isCrease && (
                  <label className="flex items-center gap-2 pl-4 pt-0.5 text-[10px] text-fuchsia-200">
                    <span className="w-20 shrink-0">Crease Weight</span>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={creaseWeight}
                      disabled={isLocked}
                      onChange={(e) =>
                        onUpdateEdgeGroup(group.id, { creaseWeight: parseFloat(e.target.value) })
                      }
                      className="touch-slider flex-1"
                    />
                    <span className="w-8 text-right font-mono-num">
                      {creaseWeight.toFixed(2)}
                    </span>
                  </label>
                )}
              </div>
            );
          })
        )}
      </div>

      <p className="text-[10px] text-slate-500">
        <span className="text-rose-300">Mark seam</span> (merah) memotong UV island saat UV Wrap.{' '}
        <span className="text-fuchsia-300">Mark crease</span> (magenta) menjaga ketajaman sudut pada Subdivide modifier (Catmull-Clark).
      </p>
    </div>
  );
};

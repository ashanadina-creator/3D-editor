import React, { useState } from 'react';
import { Heart, Sparkles } from 'lucide-react';
import { EditorAddonContext } from '../types';
import { generateAnimeGirlParts } from './animeGirlEngine';

export const AnimeGirlGeneratorPanel: React.FC<{ ctx: EditorAddonContext }> = ({ ctx }) => {
  const saved = ctx.getSettings<{ color?: string }>();
  const [color,setColor] = useState(saved?.color ?? '#f7dacb');
  const [busy,setBusy] = useState(false);
  const [lastCount,setLastCount] = useState(0);

  const generate = () => {
    if (busy) return;
    setBusy(true);
    window.setTimeout(() => {
      try {
        const parts = generateAnimeGirlParts({color});
        const payloads = parts.map((part,index) => ({
          name:`Anime Girl v2 · ${part.name}`,
          mesh:part.mesh,
          color:part.color,
          roughness:.68,
          metalness:0,
          smoothShading:true,
          sourceAddonId:'anime-girl-generator',
          selectAfter:index===parts.length-1,
          toastMessage:'Anime Girl v2 berhasil dibuat',
        }));
        if(ctx.batchCreateOrUpdateObjects) ctx.batchCreateOrUpdateObjects(payloads);
        else payloads.forEach(payload=>ctx.createOrUpdateObject(payload));
        setLastCount(parts.length);
        ctx.notify(`Anime Girl v2 dibuat: ${parts.length} objek`);
      } catch(error) {
        console.error('Anime Girl Generator v2:',error);
        ctx.notify('Gagal membuat Anime Girl v2. Periksa runtime report.');
      } finally {
        setBusy(false);
      }
    },30);
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-pink-400/20 bg-[#201d29] p-3">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-pink-300/20 bg-pink-400/10 text-pink-200">
            <Heart className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100">Anime Girl Generator v2</div>
            <div className="text-[10px] text-slate-400">Profile-based mesh · Three.js · Editor-native geometry</div>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-300">
          Membuat base mesh karakter anime dengan siluet kepala V-shape, leher, torso, kaki, lengan,
          tangan, dan sepatu. Mesh langsung dikonversi menjadi geometri native Zeliya3D.
        </p>
      </div>

      <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#171c26] px-3 py-2">
        <span className="text-xs font-medium text-slate-200">Warna dasar kulit</span>
        <input type="color" value={color} onChange={event=>{
          const next=event.target.value;
          setColor(next);
          ctx.setSettings({color:next});
        }} className="h-9 w-12 cursor-pointer rounded-md border-0 bg-transparent" />
      </label>

      <button type="button" onClick={generate} disabled={busy}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-pink-300/30 bg-pink-500/15 px-4 text-xs font-semibold text-pink-100 active:scale-[.99] disabled:opacity-50">
        <Sparkles className={`h-4 w-4 ${busy?'animate-pulse':''}`} />
        {busy?'Membuat mesh…':'Generate Anime Girl v2'}
      </button>
      <div className="rounded-lg border border-white/10 bg-[#171c26] px-3 py-2 text-[10px] text-slate-400">
        {lastCount?`Terakhir dibuat: ${lastCount} objek mesh.`:'Karakter akan ditambahkan sebagai satu objek mesh yang dapat diedit di Edit Mode.'}
      </div>
    </div>
  );
};

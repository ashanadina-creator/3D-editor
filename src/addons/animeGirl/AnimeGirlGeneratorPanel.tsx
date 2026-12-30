import React, { useState } from 'react';
import { Heart, Sparkles } from 'lucide-react';
import { EditorAddonContext } from '../types';
import { generateAnimeGirlParts } from './animeGirlEngine';

export const AnimeGirlGeneratorPanel: React.FC<{ ctx: EditorAddonContext }> = ({ ctx }) => {
  const [busy, setBusy] = useState(false);
  const [lastCount, setLastCount] = useState(0);
  const generate = () => {
    if (busy) return;
    setBusy(true);
    // Keep the expensive SDF + marching-tetrahedra pass off the immediate click paint.
    window.setTimeout(() => {
      try {
        const parts = generateAnimeGirlParts();
        const payloads = parts.map((part, index) => ({
          name: `Anime Girl · ${part.name}`,
          mesh: part.mesh,
          color: part.color,
          roughness: part.name === 'hair' ? 0.48 : 0.82,
          metalness: 0,
          smoothShading: true,
          sourceAddonId: 'anime-girl-generator',
          selectAfter: index === parts.length - 1,
          toastMessage: 'Anime Girl berhasil dibuat',
        }));
        if (ctx.batchCreateOrUpdateObjects) ctx.batchCreateOrUpdateObjects(payloads);
        else payloads.forEach((payload) => ctx.createOrUpdateObject(payload));
        setLastCount(parts.length);
        ctx.notify(`Anime Girl dibuat: ${parts.length} bagian material`);
      } catch (error) {
        console.error('Anime Girl Generator:', error);
        ctx.notify('Gagal membuat Anime Girl. Periksa runtime report.');
      } finally {
        setBusy(false);
      }
    }, 30);
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-pink-400/20 bg-[#201d29] p-3">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-pink-300/20 bg-pink-400/10 text-pink-200">
            <Heart className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100">Anime Girl Generator</div>
            <div className="text-[10px] text-slate-400">SDF · Marching Tetrahedra · Taubin smoothing</div>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-300">
          Membuat karakter anime dewasa dengan rambut, wajah, pakaian, tangan, kaki, dan sepatu.
          Geometri dihasilkan langsung sebagai objek scene Zeliya3D.
        </p>
      </div>
      <button type="button" onClick={generate} disabled={busy}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-pink-300/30 bg-pink-500/15 px-4 text-xs font-semibold text-pink-100 active:scale-[.99] disabled:opacity-50">
        <Sparkles className={`h-4 w-4 ${busy ? 'animate-pulse' : ''}`} />
        {busy ? 'Membuat mesh…' : 'Generate Anime Girl'}
      </button>
      <div className="rounded-lg border border-white/10 bg-[#171c26] px-3 py-2 text-[10px] text-slate-400">
        {lastCount ? `Terakhir dibuat: ${lastCount} objek material. Generate ulang akan membuat karakter baru.` : 'Hasil akan ditambahkan ke scene sebagai bagian-bagian material terpisah.'}
      </div>
    </div>
  );
};

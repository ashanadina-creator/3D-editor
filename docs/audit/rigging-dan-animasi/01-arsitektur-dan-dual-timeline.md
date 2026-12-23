# Arsitektur & Dual Timeline (Audit Developer)

Dokumen ini khusus untuk developer untuk menelusuri penyebab adanya dua timeline terpisah pada sistem Rigging dan Animasi.

## Akar Masalah

- **`RigPanel.tsx`** dibuat lebih dulu dengan pemutar klip tulang lokal: `rigTime` & `rigPlaying` (`src/App.tsx:525–526`), langsung membaca/menulis `ArmatureData.animations` (`SkeletalAnimationClip[]`).
- **`AnimationPanel.tsx`** ditambahkan belakangan di atas **Scene Animation Engine** (`src/engine/animationEngine.ts`) dengan jam global terpisah: `sceneAnimTime` & `sceneAnimPlaying` (`src/App.tsx:551–552`).

```text
+-----------------------------------+      +----------------------------------------+
| Tab Rig (RigPanel.tsx)            |      | Tab Anim (AnimationPanel.tsx)          |
| Jam lokal: rigTime / rigPlaying   |      | Jam global: sceneAnimTime /            |
|                                   |      |             sceneAnimPlaying           |
| ArmatureData.animations[]         | <--- | Armature track (referensi clipId)      |
| (Menulis pose langsung saat stop) |      | Object/Material/Modifier/Camera/Prop   |
|                                   |      | (Preview-only via viewportRef)         |
+-----------------------------------+      +----------------------------------------+
```

## Ketidaksinkronan Utama

- `rigTime` ≠ `sceneAnimTime`, `rigPlaying` ≠ `sceneAnimPlaying`.
- Memulai `sceneAnimPlaying` mematikan `rigPlaying` (`App.tsx:3677`), tetapi memulai `rigPlaying` **tidak** mematikan `sceneAnimPlaying`.
- Menghentikan playback di Rig **menimpa** `poseRotation` dasar (`App.tsx:3185–3242`); Scene Anim playback bersifat **preview-only** (`App.tsx:3632–3674`).
- `Auto-Key` di Tab Anim ikut memengaruhi `handleCommitArmatureChange` di Tab Rig dengan target waktu `sceneAnimTimeRef.current || rigTime` (`App.tsx:3259`).

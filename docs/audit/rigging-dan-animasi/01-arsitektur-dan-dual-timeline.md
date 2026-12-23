# Arsitektur Terpadu Rig, Animasi & Driver (Audit Developer)

Dokumen ini khusus untuk developer dan mencatat arsitektur **terpadu** setelah sinkronisasi sistem Rigging, Animation, dan Driver.

## Arsitektur Saat Ini (Single Source of Truth)

```text
+-----------------------------------+      +----------------------------------------+
| Tab Rig (RigPanel.tsx)            |      | Tab Anim (AnimationPanel.tsx)          |
| Jam TUNGGAL: sceneAnimTime /      | <==> | Jam TUNGGAL: sceneAnimTime /           |
|              sceneAnimPlaying     |      |              sceneAnimPlaying          |
| ArmatureData.animations[]         |      | Armature track (referensi clipId)      |
| (Preview-only via viewportRef)    |      | Object/Material/Modifier/Camera/Prop   |
+-----------------------------------+      +----------------------------------------+
                                                            |
                                                            v
                  evaluateSceneAnimation() — Pipeline Deterministik (Preview-only)
                  1. Base State (objects, armatures, custom properties)
                  2. Keyframe Animation (tracks + skeletal clip sampling)
                  3. Driver Evaluation (object.customProperties + sceneCustomProperties)
                     - Membaca channel objek teranimasi (objectOverrides) + time & frame
                     - Menulis target: transform, material, visible, modifier, shapeKeyValue
                  4. Viewport Preview (tanpa memutasi data dasar)
```

## Perubahan Sinkronisasi Utama

- State/clock duplikat (`rigTime`, `rigPlaying`, `rigPlaybackBaseRef`, `rigLastSampledRef`) dan RAF loop yang menimpa `poseRotation` di `src/App.tsx` telah **dihapus**.
- Semua playback (baik dari `Tab Rig` maupun `Tab Anim`) memakai `sceneAnimPlaying` / `sceneAnimTime` secara **preview-only** dan tetap berjalan mulus saat berpindah antara `Rig` dan `Anim`.
- Auto-fallback armature di `animationEngine.ts` telah **dihapus** sehingga Timeline 100% jujur: menghapus atau me-mute track `armature` benar-benar menghentikan pemutaran klip tersebut.
- Aksi `Auto-Key`, `Rig + Key Pose`, `Rig Play`, `Pilih Klip`, dan `+ Clip` otomatis memastikan track `armature` terdaftar di `sceneAnimation.tracks`.
- Driver (`src/engine/driverEngine.ts`) kini disinkronkan penuh dengan `evaluateSceneAnimation`: menerima `objects`, `objectOverrides` dari keyframe, `sceneCustomProperties`, serta variabel built-in `time` & `frame`.

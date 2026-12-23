# Checklist Review & Keputusan Refactor (Audit Developer)

Konfirmasi poin-poin berikut sebelum melakukan perubahan pada kode Rigging & Animasi:

- [ ] **1. Penyatuan Timeline:** Hapus timeline/jam lokal di `Tab Rig > Anim` dan pusatkan pemutaran + keyframe di **Tab Anim**?
- [ ] **2. Perilaku Playback:** Pastikan semua playback bersifat *preview-only* (tidak menimpa pose dasar tulang saat dihentikan)?
- [ ] **3. Perbaikan `+ Key Objek` (Bug):** Perbaiki agar merekam posisi, rotasi, dan skala aktual objek?
- [ ] **4. Cakupan `+ Key Modifier`:** Perluas dukungan keyframe modifier lainnya, atau beri label sementara untuk properti yang didukung?
- [ ] **5. Penyederhanaan Preset:** Rapikan tombol preset mannequin yang duplikat di 3 tempat menjadi 1 lokasi utama?
- [ ] **6. Fallback Armature Track:** Ubah agar armature hanya diputar jika memiliki track aktif (tidak mute) di Timeline?
- [ ] **7. Easing Klip Skeletal:** Samakan sistem interpolasi tulang dengan 7 mode di `Tab Anim > Kurva`?
- [ ] **8. Auto-Key:** Pastikan indikator dan target waktu `Auto` selalu mengikuti satu playhead global yang jelas?

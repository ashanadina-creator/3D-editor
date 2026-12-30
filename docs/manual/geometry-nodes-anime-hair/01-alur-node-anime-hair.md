# Alur Kerja Preset Anime Hair

Panduan ini hanya membahas node-node yang digunakan oleh preset **Prosedural Anime Hair** di Geometry Node Editor.

## Ringkasan Alur

```text
Base Geometry (Kepala)
  ├─► Select Face Group (Area Rambut)
  │       └─► Bezier Surface Path (Belahan Rambut)
  │               └─► Curve Viewer: Belahan (Cyan)
  │                       └─► Curve to Points (9 Titik Start)
  │                               └─► Points to Curves (Arah -Y)
  │                                       └─► Shrinkwrap Curve ◄── Base Geometry
  │                                               └─► Curve Viewer: Helai (Kuning)
  │                                                       └─► Curve to Mesh (Helai Anime)
  │                                                               ├─► Join Geometry (B)
  │                                                               └─► Group Output (Secondary)
  └─► Join Geometry (A)
          └─► Group Output (Geometry)
```

## Urutan Tahap

1. **Siapkan area rambut**: **Base Geometry** masuk ke **Select Face Group** untuk membatasi area belahan rambut. Jika belum ada Face Group, seluruh permukaan kepala dipakai otomatis.
2. **Buat garis belahan**: **Bezier Surface Path** menarik satu kurva Bezier dari titik awal dan akhir acak di area Face Group.
3. **Cek belahan**: **Viewer: Belahan (Cyan)** menampilkan garis belahan, titik anchor, dan handle Bezier langsung di viewport tanpa menjadikannya mesh.
4. **Sebar titik pangkal**: **Curve to Points** mengambil 8–10 titik merata di sepanjang garis belahan (default `9`).
5. **Tarik helai ke bawah**: **Points to Curves** membuat satu kurva Bezier baru dari setiap titik pangkal mengarah ke gravitasi `[0, -1, 0]`.
6. **Tempelkan ke kepala**: **Shrinkwrap Curve** mengalirkan setiap helai mengikuti permukaan **Base Geometry** supaya tidak menembus masuk ke tengah kepala.
7. **Cek helai**: **Viewer: Helai (Kuning)** menampilkan hasil tempelan semua helai sebelum diubah menjadi mesh.
8. **Bentuk & gabungkan mesh**: **Curve to Mesh** mengubah kurva helai menjadi potongan rambut pipih yang meruncing, lalu **Join Geometry** menggabungkannya dengan kepala sebelum dikirim ke **Group Output**.

## Tips Debugging Cepat

- Matikan sementara tombol mata di **Viewer: Helai** atau **Viewer: Belahan** saat ingin melihat bentuk mesh tanpa garis bantu.
- Jika posisi belahan rambut kurang cocok, ubah **Seed** pada **Bezier Surface Path** atau ketuk tombol acak seed di header Geometry Node Editor.
- Jika ingin hanya menampilkan rambut tanpa kepala, putuskan kabel **Base Geometry → Join Geometry**, atau sambungkan **Curve to Mesh** langsung ke **Group Output → Geometry**.

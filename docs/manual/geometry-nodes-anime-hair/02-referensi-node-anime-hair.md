# Referensi Node Anime Hair

Daftar lengkap setiap node yang dipakai di dalam preset **Prosedural Anime Hair** (10 jenis node unik; **Curve Viewer** dipasang dua kali).

---

## 1. Base Geometry
- **Kategori**: Input
- **Input**: *(tidak ada)*
- **Output**: `Geometry` (mesh dasar objek aktif)
- **Fungsi**: Mengambil mesh kepala asli sebagai bahan untuk pemilihan Face Group, target tempelan **Shrinkwrap Curve**, dan gabungan akhir di **Join Geometry**.

---

## 2. Select Face Group
- **Kategori**: Geometry & Math
- **Input**: `Geometry`
- **Output**: `Geometry` (sub-mesh berisi face di dalam grup terpilih)
- **Parameter**:
  - **Dropdown Face Group**: Pilih grup face area rambut. Jika `Semua Face (Auto)` dipilih atau objek belum memiliki Face Group, node otomatis meneruskan seluruh permukaan mesh.
- **Fungsi**: Membatasi area mana saja yang boleh dipakai untuk menggambar kurva belahan rambut.

---

## 3. Bezier Surface Path
- **Kategori**: Curve
- **Input**: `Surface` (`geometry`), `Seed` (`number`)
- **Output**: `Curve` (1 kurva Bezier di permukaan)
- **Parameter**:
  - **Seed** (`1–9999`, default `1042`): Mengacak titik start dan end di atas permukaan.
  - **Points** (`2–12`, default `5`): Jumlah titik anchor sepanjang kurva belahan.
  - **Span** (`0.2–1.0`, default `0.85`): Seberapa jauh jarak minimum antara start dan end relatif terhadap ukuran area.
  - **Curve Bow** (`0–1.0`, default `0.3`): Besar lengkungan kurva menyamping agar belahan terlihat natural.
  - **Offset** (`0–0.2`, default `0.015`): Jarak angkat kurva dari permukaan mesh.
- **Fungsi**: Menggambar satu kurva Bezier belahan rambut yang menempel di area Face Group.

---

## 4. Curve Viewer (Debug)
- **Kategori**: Curve
- **Input**: `Curve`
- **Output**: `Curve` *(passthrough — meneruskan data kurva tanpa mengubahnya)*
- **Parameter**:
  - **Tampil di Viewport / Tersembunyi**: Menyalakan atau mematikan garis bantu tanpa memutus kabel.
  - **Warna**: Pilihan warna cepat (`Cyan`, `Kuning`, `Magenta`, `Hijau`, `Oranye`).
  - **Titik anchor**: Menampilkan titik control point kurva.
  - **Handle Bezier**: Menampilkan lengan tangent `handleIn` / `handleOut` Bezier.
  - **Selalu di atas mesh (X-Ray)**: Jika aktif, garis tetap terlihat meski tertutup atau masuk sedikit ke dalam mesh.
- **Fungsi**: Menampilkan kurva langsung di viewport sebagai overlay garis tanpa mengonversinya ke mesh. Preset Anime Hair memakai dua viewer:
  - **Viewer: Belahan (Cyan)** — handle Bezier aktif untuk mengecek garis belahan.
  - **Viewer: Helai (Kuning)** — untuk mengecek semua helai setelah di-shrinkwrap.

---

## 5. Curve to Points
- **Kategori**: Points
- **Input**: `Curve`, `Count` (`number`), `Offset` (`number`), `Seed` (`number`)
- **Output**: `Points`
- **Parameter**:
  - **Count** (`1–24`, default preset `9`): Jumlah titik pangkal helai rambut (umumnya `8–10`).
  - **Ring N** & **Ring Off**: Dipakai untuk kurva batang pohon; pada kurva Bezier rambut titik disebar langsung di sepanjang garis belahan dari pangkal (`0`) sampai ujung (`1`).
- **Fungsi**: Mengambil titik start merata di sepanjang kurva belahan beserta arah tangent dan normal permukaan.

---

## 6. Points to Curves
- **Kategori**: Curve
- **Input**: `Points`, `Seed` (`number`)
- **Output**: `Curves` (kumpulan kurva Bezier)
- **Parameter**:
  - **Length** (`0.1–4.0`, default `0.95`): Panjang dasar tiap helai rambut.
  - **Points** (`2–16`, default `6`): Jumlah titik anchor per helai.
  - **Dir X / Dir Y / Dir Z** (`-1–1`, default `0, -1, 0`): Arah aliran kurva; `Y = -1` berarti gravitasi ke bawah.
  - **Random** (`0–1.0`, default `0.25`): Variasi panjang dan sedikit sebaran menyamping antar-helai.
  - **Seed** (`1–9999`, default `1042`): Pengacak variasi helai.
- **Fungsi**: Membuat satu kurva Bezier baru dari setiap titik pangkal pada garis belahan.

---

## 7. Shrinkwrap Curve
- **Kategori**: Curve
- **Input**: `Curve`, `Target Surface` (`geometry`)
- **Output**: `Curve` (kurva Bezier yang sudah menempel ke permukaan)
- **Parameter**:
  - **Offset** (`0–0.25`, default `0.02`): Jarak aman kurva di atas permukaan mesh target.
- **Fungsi**: Mengalirkan tiap segmen helai mengikuti bidang tangent permukaan kepala agar kurva meluncur rapi di luar kepala dan tidak tertarik ke tengah bola.

---

## 8. Curve to Mesh
- **Kategori**: Mesh
- **Input**: `Curve`
- **Output**: `Geometry`
- **Parameter**:
  - **Profil**: Bentuk penampang helai — `Flat (Hair Lock)` *(default)*, `Ribbon`, `Plane`, `Round (Tube)`, atau `Square`.
  - **Width** (`0–0.4`, default `0.07`): Lebar helai rambut.
  - **Depth** (`0.005–0.2`, default `0.025`): Ketebalan penampang helai.
  - **Tip Taper** (`0.02–1`, default `0.08`): Peruncingan ujung rambut (semakin kecil semakin lancip).
  - **Resolusi** (`2–24`, default `8`): Kehalusan pembagian di antara titik anchor Bezier.
  - **Sides** (`4–12`, default preset `6`): Jumlah sisi profil (terutama terlihat di profil `Round`).
  - **Tutup alas bawah**: Menutup ujung awal/akhir penampang kurva.
- **Fungsi**: Mengubah setiap kurva Bezier helai menjadi mesh 3D lalu menggabungkannya dengan ID vertex/face yang unik.

---

## 9. Join Geometry
- **Kategori**: Geometry & Math
- **Input**: `Geometry A` (kepala), `Geometry B` (rambut)
- **Output**: `Geometry`
- **Parameter**: *(tidak ada)*
- **Fungsi**: Menggabungkan dua aliran mesh menjadi satu tanpa menimpa ID vertex atau face sehingga bentuk kepala dasar tetap utuh.

---

## 10. Group Output
- **Kategori**: Output
- **Input**:
  - `Geometry`: Hasil akhir utama yang ditampilkan di viewport (preset: kepala + rambut).
  - `Secondary`: Hasil sekunder (preset: mesh rambut saja).
- **Output**: *(tidak ada)*
- **Parameter**: *(tidak ada)*
- **Fungsi**: Titik keluaran akhir grafik Geometry Nodes.

# Tab Rig: Bones & IK `[WIP]`

Gunakan sub-tab **Bones** dan **IK** untuk membentuk pose karakter.

## Sub-tab `Bones`

Menampilkan daftar hierarki tulang dengan penanda sisi **`L`** (kiri) atau **`R`** (kanan).

Saat satu tulang dipilih:
- **Child** — Menambahkan tulang baru di bawah tulang terpilih.
- **Reset** — Mengembalikan posisi dan rotasi tulang terpilih ke nilai netral.
- **Slider Rot X / Y / Z** — Memutar sendi tulang dari `-160°` hingga `+160°`.

## Sub-tab `IK` (Inverse Kinematics)

IK memudahkan Anda menggerakkan ujung anggota tubuh (tangan atau kaki) sehingga sendi di belakangnya ikut menekuk otomatis.

| Kontrol | Fungsi |
| :--- | :--- |
| **Target** | Memilih titik kontrol ujung untuk digeser di viewport. |
| **Pole** | Memilih titik pengarah tekukan sendi (seperti lutut atau siku). |
| **ON / OFF** | Mengaktifkan atau mematikan pengaruh IK. |
| **Weight (`0–100%`)** | Mengatur kekuatan sendi mengikuti target IK. |
| **Chain (`1–4`)** | Menentukan jumlah tulang yang ikut terpengaruh oleh target IK. |

# Tab Anim: Transport & Timeline `[WIP]`

**Tab Anim** adalah panel utama untuk mengatur waktu, keyframe, dan pemutaran animasi seluruh scene.

## Header Transport

| Kontrol | Fungsi |
| :--- | :--- |
| **Skip Back / Forward** | Melompat ke awal (`0s`) atau akhir timeline. |
| **Play / Pause** | Memutar atau menjeda animasi seluruh scene. |
| **Reset Preview** | Mengembalikan tampilan viewport ke kondisi dasar. |
| **Loop: ON / OFF** | Mengulang pemutaran keseluruhan scene. |
| **Kecepatan (`0.25x–2x`)** | Mengatur kecepatan pemutaran. |
| **FPS (`12 / 24 / 30 / 60`)** | Mengatur hitungan frame yang ditampilkan. |
| **`Auto`** | Merekam keyframe otomatis setiap kali nilai atau pose diubah. `[EXPERIMENTAL: Pastikan dimatikan saat hanya merapikan pose dasar.]` |
| **Scrubber & `Durasi`** | Menggeser waktu dan memilih panjang animasi (`1.5s` hingga `12s`). |

## Sub-tab `Timeline` (Dope Sheet)

### Tombol `+ Key` Cepat

| Tombol | Fungsi | Status |
| :--- | :--- | :--- |
| **`+ Key Pose`** | Menyimpan pose tulang aktif pada waktu saat ini dan memasukkannya ke Timeline. | `[OK]` |
| **`+ Key Objek`** | Menyimpan posisi, rotasi, skala, dan visibilitas objek aktif. | `[BROKEN: Saat ini baru menyimpan status tampil/sembunyi objek.]` |
| **`+ Key Material`** | Menyimpan warna, transparansi, kekasaran, dan sifat logam material. | `[OK]` |
| **`+ Key Modifier`** | Menyimpan perubahan nilai modifier pada objek aktif. | `[PARTIAL: Baru mendukung sebagian parameter modifier.]` |
| **`+ Key Kamera`** | Menyimpan posisi dan arah bidik kamera saat ini. | `[OK]` |
| **`Nilai Kustom`** | Membuat animasi untuk properti angka, teks, warna, atau sakelar. | `[EXPERIMENTAL]` |

### Kontrol Daftar Track
- Ketuk **tanda berlian** pada track untuk melompat ke keyframe tersebut.
- Track tulang ditampilkan sebagai **batang kuning solid** berisi nama klip dan kecepatannya.
- **Mute / Unmute** — Mematikan sementara pengaruh track tanpa menghapusnya.
- **Hapus Track** — Menghapus track dari Timeline.
- Saat playhead berada tepat di keyframe, panel bawah menampilkan detail dan tombol **Hapus Key**.

### Arti Warna Berlian di Sebelah Nilai
- **Abu-abu berongga** — Properti belum dianimasikan.
- **Biru cyan** — Properti sudah dianimasikan, tetapi belum ada keyframe di waktu ini.
- **Kuning amber** — Ada keyframe tepat di posisi waktu ini.

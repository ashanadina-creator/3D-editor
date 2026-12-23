# Tab Anim: Transport & Timeline `[OK]`

**Tab Anim** adalah panel utama untuk mengatur waktu, keyframe, driver, dan pemutaran pratinjau animasi seluruh scene.

## Header Transport

| Kontrol | Fungsi |
| :--- | :--- |
| **Skip Back / Forward** | Melompat ke awal (`0s`) atau akhir timeline. |
| **Play / Pause** | Memutar atau menjeda animasi seluruh scene (pratinjau saja, pose dasar tetap aman). |
| **Reset Preview** | Mengembalikan tampilan viewport ke kondisi dasar. |
| **Loop: ON / OFF** | Mengulang pemutaran keseluruhan scene. |
| **Kecepatan (`0.25x–2x`)** | Mengatur kecepatan pemutaran. |
| **FPS (`12 / 24 / 30 / 60`)** | Mengatur hitungan frame yang ditampilkan. |
| **`Auto`** | Merekam keyframe otomatis ke waktu saat ini setiap kali nilai atau pose diubah. `[EXPERIMENTAL: Pastikan dimatikan saat hanya merapikan pose dasar.]` |
| **Scrubber & `Durasi`** | Menggeser waktu dan memilih panjang animasi (`1.5s` hingga `12s`). |

## Sub-tab `Timeline` (Dope Sheet)

### Tombol `+ Key` Cepat

| Tombol | Fungsi | Status |
| :--- | :--- | :--- |
| **`+ Key Pose`** | Menyimpan pose tulang aktif pada waktu saat ini dan memasukkannya ke Timeline. | `[OK]` |
| **`+ Key Objek`** | Menyimpan perpindahan posisi (`origin`) dan status tampil/sembunyi objek aktif. | `[OK]` |
| **`+ Key Material`** | Menyimpan warna, transparansi, kekasaran, dan sifat logam material. | `[OK]` |
| **`+ Key Modifier`** | Menyimpan perubahan nilai modifier (`smoothFactor`, `shrinkwrapOffset`). | `[PARTIAL: Baru mendukung Smooth dan Shrinkwrap.]` |
| **`+ Key Kamera`** | Menyimpan posisi dan arah bidik kamera saat ini. | `[OK]` |
| **`Nilai Kustom`** | Membuat animasi untuk properti angka, teks, warna, atau sakelar (termasuk ekspresi driver `time` & `frame`). | `[EXPERIMENTAL]` |

### Kontrol Daftar Track
- Ketuk **tanda berlian** pada track untuk melompat ke keyframe tersebut.
- Track tulang ditampilkan sebagai **batang kuning solid** berisi nama klip dan kecepatannya. Klip tulang hanya diputar jika track-nya ada dan tidak di-mute.
- **Mute / Unmute** — Mematikan sementara pengaruh track tanpa menghapusnya.
- **Hapus Track** — Menghapus track dari Timeline (menghentikan pemutaran track tersebut).
- Saat playhead berada tepat di keyframe, panel bawah menampilkan detail dan tombol **Hapus Key**.

### Arti Warna Berlian di Sebelah Nilai
- **Abu-abu berongga** — Properti belum dianimasikan.
- **Biru cyan** — Properti sudah dianimasikan, tetapi belum ada keyframe di waktu ini.
- **Kuning amber** — Ada keyframe tepat di posisi waktu ini.

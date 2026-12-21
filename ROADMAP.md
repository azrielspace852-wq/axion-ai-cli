# ROADMAP: Perbaikan Bug & Fitur Baru AXION AI CLI (Versi 1.1.4 → 1.1.6-beta)

Tanggal: 2026-01-15  
Sumber: Audit statis menyeluruh tanpa perubahan kode (melihat `AUDIT.md` dan `package.json` 1.1.4).

---

## Daftar Isi
1. [Critical — 2 Issue](#critical--2-issue) — Segera / sebelum rilis
2. [High — 2 Issue](#high--2-issue) — Dalam satu sprint
3. [Medium — 4 Issue](#medium--4-issue) — Rilis berikutnya / triase
4. [Backlog — 1 Issue](#backlog--1-issue) — Investigasi lanjutan
5. [Urutan Pengerjaan (1.1.5)](#urutan-pengerjaan-115)
6. [Cara Verifikasi Setiap Fix](#cara-verifikasi-setiap-fix)
7. [Fitur Baru di Versi Selanjutnya (1.1.6-beta)](#fitur-baru-di-versi-selanjutnya-116-beta)

---

## Critical — 2 Issue (Segera / sebelum rilis)
| Issue | Judul | Lokasi | Dampak | Langkah Perbaikan |
|-------|-------|--------|--------|-------------------|
| #3 | `conversation --del` selalu melaporkan sukses meski gagal | `src/index.ts`, jalur flag CLI | Pengguna berpengaluan bahwa percakapan terhapus padahal file masih ada | Periksa nilai kembalian `store.delete()`; cetak "Delete failed." saat false; kembalikan `ok` ke `handlers.ts` |
| #4 | Pesan pengguna hilang saat belum ada API key | `src/repl/REPL.ts`, `sendToAgent()` | Pesan yang diketik hilang permanen dari riwayat | Pindahkan `bufferMessage('user', text)` sebelum `return` pengecekan API key; atau minimal tampilkan pesan "Pesan tidak tersimpan karena belum ada API key" |

---

## High — 2 Issue (Sprint ini)
| Issue | Judul | Lokasi | Dampak | Langkah Perbaikan |
|-------|-------|--------|--------|-------------------|
| #5 | `/projects` Close project tidak melepaskan proyek sesi | `src/commands/handlers.ts`, aksi 4 | Sesi tetap terlampir ke proyek lama; isolasi gagal | Tambahkan `ctx.activeProject = null` setelah print konfirmasi; beri tahu user perlu restart CLI untuk detach total |
| #6 | `/projects` Open project di chat tidak melampirkan proyek ke sesi | `src/commands/handlers.ts`, aksi 0 | Sesi chat tetap di cakupan sebelumnya | Tambahkan `ctx.activeProject = meta` (atau set flag `projectSlug`) setelah `refreshStructure`; atau jelaskan bahwa perubahan cakupan memerlukan restart CLI dengan `--open <slug>` |

---

## Medium — 4 Issue (Rilis berikutnya / triase)
| Issue | Judul | Lokasi | Dampak | Langkah Perbaikan |
|-------|-------|--------|--------|-------------------|
| #7 | Idle watchdog stream 60 detik dapat membatalkan thinking lama | `src/agent/providers/streamHelper.ts`, `IDLE_TIMEOUT_MS` | Permintaan thinking gagal terlambat meski total timeout 120s masih ada | Tambahkan konfigurasi `idleTimeoutMs` di config; atur default >= total request timeout (misal 180s); atau buat sinyal abort hanya setelah total timeout lewat |
| #8 | Respons error Google AI kehilangkan pesan asli dari provider | `src/agent/providers/GoogleAIProvider.ts`, mode non-stream JSON | Debugging sulit karena pesan error Google AI disembunyikan | Tambahkan `data.error.message` ke pesan error yang dilempar; fallback ke "Unknown error" jika tidak ada |
| #9 | Timeout axios hardcode 120 detik mengabaikan cfg.requestTimeout | `GoogleAIProvider.ts` & `OpenAICompatProvider.ts`, `axios.post` | Pengaturan `/timeout` user tidak sepenuhnya dihormati | Ganti `timeout: 120000` dengan `timeout: cfg.requestTimeout` (atau default 120s jika tidak ada); pastikan `Agent.chat` race condition + abort sinyal menyebar ke stream |
| #10 | `localizeUiText()` penggantian string berurutan risiko terbalikan | `src/i18n/index.ts`, `localizeUiText()` | Terjemahan terbalik atau tidak konsisten | Urutkan kunci berdasarkan panjang **terjemahan** (bukan Inggris); atau gunakan peta `Map` untuk lookup langsung tanpa iterasi ganti ganti; atau beri catatan bahwa kamus saat ini cukup kecil untuk tidak mempengaruhi |

---

## Backlog — 1 Issue (Investigasi lanjutan)
| Issue | Judul | Status | Catatan |
|-------|-------|--------|---------|
| #2 | Provider returns 'canceled' error spontaneously tanpa user cancellation | Open | Error 'canceled' muncul sendirian di tengah request. Perlukan investigasi mengenai `AbortController`/`signal` handling di seluruh provider (`GoogleAIProvider`, `OpenAICompatProvider`, custom). Periksa apakah ada clean-up yang tidak sinkron di `streamHelper.ts` atau di `Agent.chat`. |

---

## Urutan Pengerjaan (1.1.5)
1. **Critical dulu** — #3 dan #4 (mengganggu alur kerja fundamental: hapus percakapan + input user).
2. **High berikutnya** — #5 dan #6 (mengganggu konfirmasi konteks proyek; kedua bug terkait `/projects`).
3. **Medium bertahap** — #7, #8, #9, #10 (semua menengah; bisa di-issue dalam satu sprint atau dibagi per modul).
4. **Backlog** — #2 (investigasi setelah critical/high selesai; kemungkinan terkait AbortController di stream).

**Detail langkah:**
- **Langkah 1**: Perbaiki #3 (`conversation --del`) — pastikan `store.delete()` mengembalikan nilai benar/salah, dan cetak pesan error jika gagal.
- **Langkah 2**: Perbaiki #4 (pesan hilang tanpa API key) — pindahkan `bufferMessage('user', text)` sebelum return pengecekan API key.
- **Langkah 3**: Perbaiki #5 (Close project tidak melepaskan sesi) — tambahkan `ctx.activeProject = null` setelah konfirmasi close.
- **Langkah 4**: Perbaiki #6 (Open project tidak melampirkan ke sesi) — tambahkan `ctx.activeProject = meta` setelah `refreshStructure`.
- **Langkah 5**: Perbaiki #7 (Idle watchdog 60s membatalkan thinking) — tambahkan konfigurasi `idleTimeoutMs` di config.
- **Langkah 6**: Perbaiki #8 (error Google AI kehilangan pesan asli) — tambahkan `data.error.message` ke pesan error.
- **Langkah 7**: Perbaiki #9 (timeout axios hardcode 120s) — ganti dengan `timeout: cfg.requestTimeout`.
- **Langkah 8**: Perbaiki #10 (`localizeUiText()` risiko terbalik) — gunakan `Map` untuk lookup langsung.
- **Langkah 9**: Investigasi #2 (provider returns 'canceled' error) — periksa `AbortController`/`signal` handling di seluruh provider.

---

## Cara Verifikasi Setiap Fix
- `npm run build` atau `tsc --noEmit` — pastikan tidak ada error TypeScript baru.
- `CI=1 npm test` — pastikan tes exististing tetap lolos (khususnya tes REPL, perintah `/projects`, dan provider chat).
- Uji manual: `axion-ai-cli conversation --list`, `axion-ai-cli conversation --del <id>`, `/projects open <slug>`, `/projects close`, dan kirim pesan tanpa API key terisi.

---
*Roadmap dihasilkan dari audit versi 1.1.4. Setiap issue merujuk ke GitHub Issues #2 s.d. #10 dan dokumentasi di `AUDIT.md`.*

---

# Fitur Baru di Versi Selanjutnya (1.1.6-beta)

Fitur-fitur ini dirancang untuk meningkatkan pengalaman pengguna, antarmuka, dan kemampuan AXION AI CLI di versi mendatang. Semua fitur ini akan diimplementasi setelah kritis/dihigh priority selesai, dan akan diliput di release catatan versi terbaru.

## 1. Sistem Skils (`/skils` & `@`)
- Pengguna dapat membuat skils melalui perintah `/skils`, dengan opsi menulis manual atau memilih file `.md`.
- Skils dapat ditambahkan lebih dari satu, ditetapkan sebagai default (selalu aktif/digunakan), atau dimatikan default.
- Skils bersifat global (tersedia di seluruh sesi, bukan hanya project tertentu).
- Saat pengguna mengetik `@`, akan muncul dropdown pilihan skils, file, atau folder.
- Penomoran/penyaring memastikan nama yang dimasukkan tidak sesuai dengan skils/file/folder dianggap sebagai teks biasa (bukan perintah panggil).

## 2. Render Markdown di Chat
- Output AI (markdown) akan dirender/display dengan format yang terbaca di chat.
- Menyediakan pembacaan yang lebih baik daripada markup mentah.
- Menggunakan library rendering markdown yang ringan (misalnya `marked` atau `markdown-it`) tanpa menambah dependency besar.

## 3. Komentar AI sebelum Tindakan
- AI harus memberikan komentar/alasan terlebih dahulu sebelum melakukan tindakan tertentu.
- Meningkatkan transparansi dan mempermudah pengguna memahami alasan keputusan model.

## 4. Custom Confirm untuk Perintah Berbahaya
- Pengguna dapat mengatur daftar perintah yang memerlukan konfirmasi sebelum dieksekusi.
- Atau daftar perintah yang dilarang (malicious commands policy).
- Menambah lapisan keamanan pengguna terhadap perintah yang tidak disengaja.

## 5. Test Provider & Models
- Perintah `/test=<nama-provider>` untuk test semua model dari provider yang terdaftar.
- Atau `/test=<nama-provider/model>` untuk test model tertentu.
- Memvalidasi API key, endpoint, dan konektivitas sebelum digunakan dalam percakapan.
- Menampilkan hasil test (berhasil/gagal) beserta pesan error dari provider jika ada.

## 6. Auto-Fetch Model dari Endpoint
- Daftar model akan di-fetch langsung dari endpoint provider saat startup.
- Pengguna tetap bisa menambahkan model custom atau menghapus model yang tidak digunakan.
- Mengurangi konfigurasi manual dan memastikan daftar model selalu up-to-date.

## 7. Peningkatan UI/UX (Styling Codex-like, Versi AXION AI)
- Desain antarmuka yang lebih rapih dan profesional.
- Inspired oleh Codex CLI, tetapi dengan gaya visual AXION AI.
- Perbaikan responsivitas, navigasi, dan presentasi informasi.

## 8. Dokumentasi dan Panduan yang Rapih
- Dokumentasi lebih terstruktur dan terlihat profesional.
- Panduan (Guide) tersedia di `GUIDE.md`, `/help`, atau opsi `--help` untuk bantuan shell.
- Membantu pengguna baru memahami fitur dan cara penggunaan CLI.

## 9. Loading Spinner Vektor Neural Network
- Ganti spinner loading yang ada dengan animasi vektor/neural network yang bergerak.
- Desain yang kecil dan nyaman, tidak memenuhi layar.
- Menampilkan selama pengiriman request AI atau operasi yang memakan waktu.

## 10. Stream Output
- Output AI akan ditampilkan secara streaming (real-time) saat model menghasilkan respons.
- Pengguna tidak perlu menunggu seluruh respons selesai untuk mulai membaca.
- Meningkatkan responsivitas dan pengalaman pengguna yang lebih natural.

## 11. Thinking di Chat
- Pengguna bisa melihat reasoning AI (jika diaktifkan) langsung di chat.
- Di perintah `/thinking` akan ditambahkan opsi baru: **automatic folding of thoughts on/off**.
  - **On**: Pemikiran akan dilipat (disembunyikan, bukan dihapus) secara otomatis setelah reasoning selesai.
  - **Off**: Pemikiran tetap terbuka penuh.
- Reasoning hanya ditampilkan maksimal **8 baris** (baik folding on maupun off).
- Untuk melihat seluruh reasoning, tersedia tombol **"View All"** di kanan atas blok reasoning.

---
*Catatan: Semua fitur di bawah ini adalah rencana masa depan dan akan di-prioritaskan setelah semua bug kritis/dihigh dari audit 1.1.4 selesai diperbaiki. Progress setiap fitur bisa dilacak melalui GitHub Projects.*
# ROADMAP: Perbaikan Bug & Fitur Baru AXION AI CLI (Versi 1.1.4 → 1.1.5-beta)

Tanggal: 2026-01-15  
Sumber: Audit statis menyeluruh tanpa perubahan kode (melihat `AUDIT.md` dan `package.json` 1.1.4).

---

## Daftar Isi
1. [Critical — 2 Issue (FIXED)](#critical--2-issue-fixed) — Segera / sebelum rilis
2. [High — 2 Issue (FIXED)](#high--2-issue-fixed) — Dalam satu sprint
3. [Medium — 4 Issue (FIXED)](#medium--4-issue-fixed) — Rilis berikutnya / triase
4. [Backlog — 1 Issue (FIXED)](#backlog--1-issue-fixed) — Investigasi lanjutan
5. [Urutan Pengerjaan (1.1.5) — SELESAI](#urutan-pengerjaan-115--selesai)
6. [Cara Verifikasi Setiap Fix](#cara-verifikasi-setiap-fix)
7. [Fitur Baru di Versi Selanjutnya (1.1.6-beta)](#fitur-baru-di-versi-selanjutnya-116-beta)

---

## Critical — 2 Issue (FIXED)
| Issue | Judul | Lokasi | Status | Commit |
|-------|-------|--------|--------|--------|
| #3 | `conversation --del` selalu melaporkan sukses meski gagal | `src/index.ts` | ✅ FIXED | `607b3a4` |
| #4 | Pesan pengguna hilang saat belum ada API key | `src/repl/REPL.ts` | ✅ FIXED | `607b3a4` |

**Detail perbaikan:**
- **#3**: `store.delete()` return value sekarang dicek; cetak "Delete failed." (terlokalisasi) + `exit(1)` saat gagal.
- **#4**: `bufferMessage('user', text)` dipindah **sebelum** gate API key di `sendToAgent()` + langsung di-flush.

---

## High — 2 Issue (FIXED)
| Issue | Judul | Lokasi | Status | Commit |
|-------|-------|--------|--------|--------|
| #5 | `/projects close` tidak melepaskan proyek sesi | `src/commands/handlers.ts` | ✅ FIXED | `a934ebe` |
| #6 | `/projects open` di chat tidak melampirkan proyek | `src/commands/handlers.ts` | ✅ FIXED | `a934ebe` |

**Detail perbaikan:**
- **Root cause**: `CommandContext` dibangun ulang per perintah dari `REPL.activeProject` privat — mutasi `ctx.activeProject` di handler tidak persisten.
- **Fix**: Tambah `openProject(meta)` / `closeProject()` ke interface `ReplLike`; implementasi di `REPL.ts`; handler memanggil `repl.closeProject()` / `repl.openProject(meta)` + flush conversation + sync `ctx.activeProject`.

---

## Medium — 4 Issue (FIXED)
| Issue | Judul | Lokasi | Status | Commit |
|-------|-------|--------|--------|--------|
| #7 | Idle watchdog 60s membatalkan thinking lama | `src/agent/providers/streamHelper.ts` | ✅ FIXED | `708fa9a` |
| #8 | Error Google AI kehilangan pesan asli | `src/agent/providers/GoogleAIProvider.ts` | ✅ FIXED | `708fa9a` |
| #9 | Timeout axios hardcode 120s abaikan config | `GoogleAIProvider.ts`, `OpenAICompatProvider.ts` | ✅ FIXED | `708fa9a` |
| #10 | `localizeUiText()` risiko terbalik | `src/i18n/index.ts` | ✅ FIXED | `708fa9a` |

**Detail perbaikan:**
- **#7**: Config `idleTimeoutMs` (default 180s > 120s requestTimeout); `getIdleTimeoutMs(cfg)` di `streamHelper`; provider lewatkan `{ idleTimeoutMs }`.
- **#8**: `consumeResponseStream` baca body error penuh untuk HTTP ≥ 400, ekstrak `error.message` / `errors[].message`.
- **#9**: Kedua provider pakai `opts.requestTimeout ?? 120000`; tipe `ProviderChatOptions` diperluas.
- **#10**: `localizeUiText()` pakai `Map` exact-match lookup (O(1), aman dari reversed-match), fallback split/join.

---

## Backlog — 1 Issue (FIXED)
| Issue | Judul | Status | Commit |
|-------|-------|--------|--------|
| #2 | Provider return 'canceled' error spontan | ✅ FIXED | `708fa9a` (termasuk di Medium commit) |

**Detail perbaikan:**
- `Agent.chat()` wrap `provider.chat()` dengan `.catch()` yang menangkap error "canceled"/"aborted" dari abort signal dan mengubahnya ke error timeout yang deskriptif, memastikan timeout error selalu menang `Promise.race`.

---

## Urutan Pengerjaan (1.1.5) — SELESAI
Semua langkah 1-9 sudah selesai di branch `development`:

1. ✅ **Langkah 1**: Perbaiki #3 (`conversation --del`) — `store.delete()` return value dicek.
2. ✅ **Langkah 2**: Perbaiki #4 (pesan hilang tanpa API key) — `bufferMessage` sebelum gate API key.
3. ✅ **Langkah 3**: Perbaiki #5 (Close project) — `repl.closeProject()` + flush + sync.
4. ✅ **Langkah 4**: Perbaiki #6 (Open project) — `repl.openProject(meta)` + flush + sync.
5. ✅ **Langkah 5**: Perbaiki #7 (Idle watchdog) — config `idleTimeoutMs` + `getIdleTimeoutMs()`.
6. ✅ **Langkah 6**: Perbaiki #8 (Error Google AI) — baca body error penuh, ekstrak `error.message`.
7. ✅ **Langkah 7**: Perbaiki #9 (Timeout axios) — `opts.requestTimeout ?? 120000`.
8. ✅ **Langkah 8**: Perbaiki #10 (`localizeUiText`) — `Map` lookup.
9. ✅ **Langkah 9**: Perbaiki #2 (Canceled error) — wrap provider.chat catch "canceled"/"aborted".

---

## Cara Verifikasi Setiap Fix
- `npm run build` atau `tsc --noEmit` — pastikan tidak ada error TypeScript baru.
- `CI=1 npm test` — **53/53 test pass** (termasuk tes REPL, perintah `/projects`, provider chat).
- Uji manual: `axion-ai-cli conversation --list`, `axion-ai-cli conversation --del <id>`, `/projects open <slug>`, `/projects close`, kirim pesan tanpa API key terisi.

---
*Roadmap dihasilkan dari audit versi 1.1.4. Setiap issue merujuk ke GitHub Issues #2 s.d. #10 dan dokumentasi di `AUDIT.md`. Semua bug audit 1.1.4 sudah diperbaiki di branch `development` (versi 1.1.5-beta).*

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
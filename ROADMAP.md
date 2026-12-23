# ROADMAP: Perbaikan Bug & Fitur Baru AXION AI CLI (Versi 1.1.4 → 1.1.5-beta)

Tanggal: 2026-01-15  
Sumber: Audit statis menyeluruh tanpa perubahan kode (melihat `AUDIT.md` dan `package.json` 1.1.4).

---

## Daftar Isi
1. [Critical — 2 Issue (FIXED)](#critical--2-issue-fixed) — Segera / sebelum rilis
2. [High — 2 Issue (FIXED)](#high--2-issue-fixed) — Dalam satu sprint
3. [Medium — 4 Issue (FIXED)](#medium--4-issue-fixed) — Rilis berikutnya / triase
4. [Backlog — 1 Issue (FIXED)](#backlog--1-issue-fixed) — Investigasi lanjutan
5. [Cara Verifikasi Setiap Fix](#cara-verifikasi-setiap-fix)
6. [Fitur Baru di Versi Selanjutnya (1.1.6-beta)](#fitur-baru-di-versi-selanjutnya-116-beta)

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
  - **Catatan triase**: `AUDIT.md` (§3.5) mencantumkan #7 sebagai Tinggi; di sini diprioritaskan Medium karena default `idleTimeoutMs` 180s sudah lebih besar dari requestTimeout 120s, sehingga celahnya tertutup tanpa memblokir thinking normal.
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

## Cara Verifikasi Setiap Fix
- `npm run build` atau `tsc --noEmit` — pastikan tidak ada error TypeScript baru.
- `CI=1 npm test` — **53/53 test pass** (termasuk tes REPL, perintah `/projects`, provider chat).
- Uji manual: `axion-ai-cli conversation --list`, `axion-ai-cli conversation --del <id>`, `/projects open <slug>`, `/projects close`, kirim pesan tanpa API key terisi.

---
*Roadmap dihasilkan dari audit versi 1.1.4. Setiap issue merujuk ke GitHub Issues #2 s.d. #10 dan dokumentasi di `AUDIT.md`. Semua bug audit 1.1.4 sudah diperbaiki di branch `development` (versi 1.1.5-beta).*

---

# Fitur Baru di Versi Selanjutnya (1.1.6-beta)

Fitur-fitur ini dirancang untuk meningkatkan pengalaman pengguna, antarmuka, dan kemampuan AXION AI CLI di versi mendatang. Semua fitur ini akan diimplementasi setelah kritis/dihigh priority selesai, dan akan diliput di release catatan versi terbaru.

## 1. Sistem Skils (`/skils`, otomatis oleh agen)
- Skils disimpan di `~/.axn-cli/skills/<nama-skills>/` (global, tersedia di seluruh sesi dan semua project).
- Setiap skill folder berisi:
  - `SKILL.md` — dokumen keterampilan agen (instruksi, konteks, dan cara penggunaan skill).
  - `manifest.json` — metadata skill: nama, deskripsi, versi, dan properti lain.
- **Skils dipanggil secara otomatis oleh agen**, bukan manual oleh user melalui `@`.
  - Agen menentukan sendiri apakah suatu skill diperlukan saat memproses permintaan pengguna.
  - Perintah `@` untuk memanggil skill secara manual **dihapus**.
- Skils tetap bersifat **global** — tidak terikat pada project tertentu.
- Perintah `/skils` digunakan untuk manajemen skill (daftar, lihat detail, enable/disable, dll), bukan untuk memanggil skill saat chat.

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

## 12. Agent File-Read Cache / Memoization
- **Masalah**: Agent membaca file yang sama berulang kali (hingga 10× dalam satu sesi) karena tidak ada cache/memoisasi pada `read_file` tool calls.
- **Solusi**: Implementasikan in-memory cache (Map<filepath, {content, mtime, timestamp}>) di sisi agent/tool layer:
  - Cache key: path file absolut + mtime (atau hash konten) untuk invalidasi otomatis saat file berubah.
  - TTL default: sesi (clear saat restart) atau konfigurasi `fileReadCacheTtlMs`.
  - Tool `read_file` cek cache dulu → hit = return cached, miss = baca disk → simpan ke cache.
  - Opsional: CLI flag `--no-file-cache` untuk bypass cache saat debugging.
- **Manfaat**: Mengurangi I/O disk berulang, mempercepat respons agent, menghemat token konteks (file tidak dibaca ulang), dan menghindari rate-limit filesystem di lingkungan sandbox.
- **Lokasi implementasi**: di dalam handler `read_file` (`src/agent/tools/FileSystemTools.ts`, tool `read_file`), supaya cache ikut membatasi ukuran hasil dan hanya menyimpan yang sukses. Wrapper di agent layer tidak diperlukan.

## 13. Agent Tool-Call Memory / Execution History (Anti-Loop)
- **Masalah**: Model AI sering memanggil tool/perintah yang sama berulang kali dalam satu sesi (mis. `read_file` file yang sama 10×, `list_dir` direktori yang sama, `run_shell` dengan perintah `grep` yang sama) karena tidak memiliki memori tentang tool calls yang sudah dieksekusi.
- **Solusi**: Tambahkan **execution history buffer** di sisi agent (bukan di tool layer) yang melacak:
  - `toolName + normalizedArgs` → `{count, lastResultSummary, timestamp}`
  - Normalisasi argumen: path absolut, query string, flags standar
  - Buffer ukuran terbatas (mis. 50 entri terakhir, FIFO)
- **Integrasi ke System Prompt**: Sebelum setiap turn, inject ringkasan execution history ke system prompt:
  ```
  [Execution History - recent tool calls]
  - read_file("/src/agent/Agent.ts") × 3 → last: 2.1KB, 15s ago
  - list_dir("/src/agent/providers") × 1 → 12 files, 45s ago
  - run_shell("grep -n \"timeout\" *.ts") × 2 → 8 matches, 2m ago
  ```
- **Behavior**:
  - Memberi konteks ke model: bisa memutuskan "sudah baca file ini, pakai versi cached" atau "expand scope".
  - **Bukan pengganti guard loop**: `MAX_IDENTICAL_CALLS = 2` di `Agent.ts` sudah mem-block pemanggilan ke-3 dengan signature identik dan menghentikan loop. Kalau #13 dipaksakan non-blocking, guard harus diubah/dilemahkan — jangan keduanya.
  - Opsional: config `executionHistory.maxEntries` (default 50), `executionHistory.enabled` (default true).
- **Manfaat**: Mencegah loop tool calls berulang, menghemat token & latency, mempercepat penyelesaian task kompleks.
- **Lokasi implementasi**: `Agent.ts` (buffer di instance Agent) + system prompt injection di `chat()` loop.

**Catatan interaksi #12 & #13:**

- #12 menghemat token/I/O dengan menyimpan hasil `read_file` (key: path absolut + mtime + size, hanya hasil sukses); #13 memberi konteks ke model lewat history tool call. Keduanya menargetkan kebiasaan membaca ulang, tapi di layer berbeda: cache di tool, history di `Agent`.
- Jangan digabung jadi satu buffer 50 entri: FIFO akan meng-evict file yang masih dipakai, sehingga manfaat #12 hilang. Cache dan hitungan signature harus terpisah.
- Inject ringkasan di setiap turn menambah token, jadi bisa membatalkan penghematan #12. Saran: inject hanya saat signature berulang, dengan batas baris kecil.
- Nama tool yang benar: `list_dir` (bukan `list_files`); `grep` lewat `run_shell`, bukan tool terpisah.
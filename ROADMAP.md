# ROADMAP: Perbaikan Bug AXION AI CLI (Versi 1.1.4)

Tanggal: 2026-01-15
Sumber: Audit statis menyeluruh tanpa perubahan kode (melihat `AUDIT.md` dan `package.json` 1.1.4).

---

## Daftar Isi
1. [Critical](#critical--2-issue) — Fix sekarang
2. [High](#high--2-issue) — Fix dalam satu sprint
3. [Medium](#medium--4-issue) — Fix dalam rilis berikutnya
4. [Backlog](#backlog--1-issue) — Investigasi lanjutan
5. [Prioritas Jalan Jalan](#prioritas-jalan-jalan)

---

## Critical — 2 Issue (Segera / sebelum rilis)
| Issue | Judul | Lokasi | Dampak | Langkah Perbaikan |
|------|-------|--------|--------|-------------------|
| #3 | `conversation --del` selalu melaporkan sukses meski gagal | `src/index.ts`, jalur flag CLI | Pengguna berpengaluan bahwa percakapan terhapus padahal file masih ada | Periksa nilai kembalian `store.delete()`; cetak "Delete failed." saat false; kembalikan `ok` ke `handlers.ts` |
| #4 | Pesan pengguna hilang saat belum ada API key | `src/repl/REPL.ts`, `sendToAgent()` | Pesan yang diketik hilang permanen dari riwayat | Pindahkan `bufferMessage('user', text)` sebelum `return` pengecekan API key; atau minimal tampilkan pesan "Pesan tidak tersimpan karena belum ada API key" |

---

## High — 2 Issue (Sprint ini)
| Issue | Judul | Lokasi | Dampak | Langkah Perbaikan |
|------|-------|--------|--------|-------------------|
| #5 | `/projects` Close project tidak melepaskan proyek sesi | `src/commands/handlers.ts`, aksi 4 | Sesi tetap terlampir ke proyek lama; isolasi gagal | Tambahkan `ctx.activeProject = null` setelah print konfirmasi; beri tahu user perlu restart CLI untuk detach total |
| #6 | `/projects` Open project di chat tidak melampirkan proyek ke sesi | `src/commands/handlers.ts`, aksi 0 | Sesi chat tetap di cakupan sebelumnya | Tambahkan `ctx.activeProject = meta` (atau set flag `projectSlug`) setelah `refreshStructure`; atau jelaskan bahwa perubahan cakupan memerlukan restart CLI dengan `--open <slug>` |

---

## Medium — 4 Issue (Rilis berikutnya / triase)
| Issue | Judul | Lokasi | Dampak | Langkah Perbaikan |
|------|-------|--------|--------|-------------------|
| #7 | Idle watchdog stream 60 detik dapat membatalkan thinking lama | `src/agent/providers/streamHelper.ts`, `IDLE_TIMEOUT_MS` | Permintah thinking gagal terlambat meski total timeout 120s masih ada | Tambahkan konfigurasi `idleTimeoutMs` di config; atur default >= total request timeout (misal 180s); atau buat sinyal abort hanya setelah total timeout lewat |
| #8 | Respons error Google AI kehilangkan pesan asli dari provider | `src/agent/providers/GoogleAIProvider.ts`, mode non-stream JSON | Debugging sulit karena pesan error Google AI disembunyikan | Tambahkan `data.error.message` ke pesan error yang dilempar; fallback ke "Unknown error" jika tidak ada |
| #9 | Timeout axios hardcode 120 detik mengabaikan cfg.requestTimeout | `GoogleAIProvider.ts` & `OpenAICompatProvider.ts`, `axios.post` | Pengaturan `/timeout` user tidak sepenuhnya dihormati | Ganti `timeout: 120000` dengan `timeout: cfg.requestTimeout` (atau default 120s jika tidak ada); pastikan `Agent.chat` race condition + abort sinyal menyebar ke stream |
| #10 | `localizeUiText()` penggantian string berurutan risiko terbalikan | `src/i18n/index.ts`, `localizeUiText()` | Terjemahan terbalik atau tidak konsisten | Urutkan kunci berdasarkan panjang **terjemahan** (bukan Inggris); atau gunakan peta `Map` untuk lookup langsung tanpa iterasi ganti ganti; atau beri catatan bahwa kamus saat ini cukup kecil untuk tidak mempengaruhi |

---

## Backlog — 1 Issue (Investigasi lanjutan)
| Issue | Judul | Status | Catatan |
|------|-------|--------|---------|
| #2 | Provider returns 'canceled' error spontaneously tanpa user cancellation | Open | Error 'canceled' muncul sendirian di tengah request. Perlukan investigasi mengenai `AbortController`/`signal` handling di seluruh provider (`GoogleAIProvider`, `OpenAICompatProvider`, custom). Periksa apakah ada clean-up yang tidak sinkron di `streamHelper.ts` atau di `Agent.chat`. |

---

## Prioritas Jalan Jalan
1. **Critical dulu** — #3 dan #4 (mengganggu alur kerja fundamental: hapus percakapan + input user).
2. **High berikutnya** — #5 dan #6 (menggangkonfirmasi konteks proyek; kedua bug terkait `/projects`).
3. **Medium bertahap** — #7, #8, #9, #10 (semua menengah; bisa di-issue dalam satu sprint atau dibagi per modul).
4. **Backlog** — #2 (investigasi setelah critical/high selesai; kemungkinan terkait AbortController di stream).

---

## Cara Verifikasi Setiap Fix
- `npm run build` atau `tsc --noEmit` — pastikan tidak ada error TypeScript baru.
- `CI=1 npm test` — pastikan tes exististing tetap lolos (khususnya tes REPL, perintah `/projects`, dan provider chat).
- Uji manual: `axion-ai-cli conversation --list`, `axion-ai-cli conversation --del <id>`, `/projects open <slug>`, `/projects close`, dan kirim pesan tanpa API key terisi.

---
*Roadmap dihasilkan dari audit versi 1.1.4. Setiap issue merujuk ke GitHub Issues #2 s.d. #10 dan dokumentasi di `AUDIT.md`.*
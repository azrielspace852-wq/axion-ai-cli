# AXION AI Agents CLI — Audit Keamanan & Keandalan (Versi 1.1.4)

## Identitas Release

- Paket: `@axion-neuralis/axion-ai-cli`
- Versi: `1.1.4` (src/banner.ts, package.json)
- Perintah kanonis: `axion-ai-cli`
- Kompatibilitas: `axion-cli`, `axn-cli`
- Tanggal audit: hasil audit statis terhadap semua file sumber di `src/` tanpa perubahan kode.

---

## 1. Ringkasan Eksekutif

Audit dilakukan terhadap **semua kode sumber** TypeScript di `src/` (agent, commands, config, i18n, repl, storage, utils, types) beserta `package.json`, `tsconfig.json`, dan berkas `bin/`. Tidak ada perubahan kode yang dilakukan — ini adalah audit read-only.

Hasil audit untuk versi `1.1.4`:

| Tingkat | Jumlah | Status |
|---|---|---|
| Kritis | 2 | Belum diperbaiki |
| Tinggi | 3 | Belum diperbaiki |
| Sedang | 4 | Belum diperbaiki |
| Rendah / Desain sengaja | 5 | Dokumentasi (bukan bug kode) |

Selain itu, tercatat **8 bug dari versi 1.1.2 yang sudah diperbaiki** (dokumentasi historis di bagian 6).

### Temuan paling menarik

1. **Kritis** — Jalur flag CLI `conversation --del` di `src/index.ts` selalu mencetak "Conversation deleted" meskipun `ConversationStore.delete()` gagal atau mengembalikan `false` (nilai kembalian diabaikan). Ini adalah sisa dari bug yang sudah diperbaiki di `src/commands/handlers.ts` tapi **tidak disalurkan ke jalur CLI flag**.
2. **Kritis** — `REPL.sendToAgent()` membuang pesan pengguna saat tidak ada API key: pengecekan `hasApiKey()` mengembalikan awal sebelum pesan ditambahkan ke riwayat percakapan, sehingga input pengguna hilang permanen.
3. **Tinggi** — `/projects` → "Close project" dan "Open project" di dalam chat tidak sebenarnya mengubah `ctx.activeProject` sesi REPL yang berjalan (label "Opened/Closed" menyesatkan).
4. **Tinggi** — Idle watchdog stream sebesar 60 detik dapat membatalkan permintaan dengan mode thinking lama (Gemini high/max) sebelum total request timeout (120 detik) tercapai.

---

## 2. Metode Audit

- Baca statis seluruh file di `src/` (Agent, provider, tools, storage, commands, REPL, config, i18n, types, utils).
- Periksa alur data percakapan, memori, proyek, dan panggilan provider untuk loss data, race condition, penanganan kesalahan yang diam-diam, dan kebocoran isolasi.
- Verifikasi konsistensi antara jalur perintah dalam chat (`/...` di `handlers.ts`) dan jalur flag CLI (`index.ts`).
- Tidak ada kompilasi/build dijalankan karena `node_modules` belum terpasang di lingkungan audit; tidak ada kode yang diubah.

---

## 3. Daftar Bug Baru (Belum Diperbaiki)

### 3.1 KRITIS — `conversation --del` di CLI selalu melaporkan sukses

**Lokasi:** `src/index.ts`, blok `p0 === 'conversation' && args.del` (sekitar baris 464–472).

**Kode bermasalah:**
```typescript
store.delete(conv['conversation-id']);
console.log(chalk.green(`${localizeUiText('Conversation deleted:')} "${name}"`));
```

**Penyebab:** Nilai kembalian `boolean` dari `ConversationStore.delete()` diabaikan. Pemanggilan selalu mencetak "Conversation deleted" meskipun file tidak ditemukan, terkunci, atau gagal dihapus karena masalah izin.

**Dampak:** pengguna mendapat indikasi palsu bahwa percakapan telah dihapus, padahal file masih ada di disk.

**Catatan:** Bug serupa sudah diperbaiki di `src/commands/handlers.ts` (`handleConversation`, baris 534–535 memeriksa `ok`), tetapi perbaikan itu **tidak disalurkan ke jalur flag CLI** di `src/index.ts`.

---

### 3.2 KRITIS — Pesan pengguna hilang saat tidak ada API key

**Lokasi:** `src/repl/REPL.ts`, `sendToAgent()` (sekitar baris 76–86).

**Kode bermasalah:**
```typescript
private async sendToAgent(text: string): Promise<void> {
  if (!this.agent.hasApiKey()) {
    this.print(chalk.red(t('err.noApiKey')));
    return; // <-- kembali SEBELUM bufferMessage('user', text)
  }
  this.bufferMessage('user', text);
  this.history.push({ role: 'user', content: text });
  ...
```

**Penyebab:** Saat belum ada API key yang dikonfigurasi, fungsi mengembalikan awal sebelum pesan pengguna ditambahkan ke `this.history` dan sebelum `flushConversation()` dijalankan di blok `finally`.

**Dampak:** Pesan yang diketik pengguna tidak tersimpan sama sekali ke file percakapan — hilang permanen meskipun pengguna kemudian mengonfigurasi API key.

---

### 3.3 TINGGI — `/projects` "Close project" tidak melepaskan proyek sesi

**Lokasi:** `src/commands/handlers.ts`, `handleProjects()`, aksi `4` (sekitar baris 828–832).

**Kode bermasalah:**
```typescript
if (action === 4) {
  if (!ctx.activeProject) { ctx.repl.print('No active project to close.'); continue; }
  ctx.repl.print(`Closed project "${ctx.activeProject.name}". Returned to global scope. (Restart the CLI to fully detach.)`);
  continue;
}
```

**Penyebab:** `ctx.activeProject` tidak pernah diatur ke `null`. Sesi REPL yang berjalan tetap terlampir ke proyek lama; hanya pesan yang dicetak.

**Dampak:** Pengguna yang memilih "Close project" tetap berada di cakupan proyek yang sama; isolasi proyek tidak ditepati sampai CLI di-restart. Label menu menyesatkan.

---

### 3.4 TINGGI — `/projects` "Open project" di dalam chat tidak melampirkan proyek

**Lokasi:** `src/commands/handlers.ts`, `handleProjects()`, aksi `0` (sekitar baris 837–841).

**Kode bermasalah:**
```typescript
if (action === 0) {
  ctx.projects.refreshStructure(meta);
  ctx.repl.print(`Opened project "${meta.name}". Structure refreshed. ...`);
  continue;
}
```

**Penyebab:** Hanya memanggil `refreshStructure` dan mencetak "Opened project". `ctx.activeProject` tidak diperbarui, sehingga sesi REPL tetap di cakupan sebelumnya (global atau proyek lain).

**Dampak:** Perintah "Open project" di dalam chat tidak berpengaruh pada konteks chat yang sedang berjalan; pengguna harus restart CLI dengan `--open <slug>` untuk melampirkan proyek sepenuhnya.

---

### 3.5 TINGGI — Idle watchdog stream 60 detik dapat membatalkan thinking lama

**Lokasi:** `src/agent/providers/streamHelper.ts`, `IDLE_TIMEOUT_MS` (baris 4).

**Kode bermasalah:**
```typescript
export const IDLE_TIMEOUT_MS = Number(process.env.AXION_IDLE_TIMEOUT) || 60_000;
```

**Penyebab:** Watchdog idle membatalkan aliran jika tidak ada chunk yang tiba selama 60 detik. Dengan mode thinking Gemini (high/max), model dapat membutuhkan lebih dari 60 detik sebelum menghasilkan token pertama, padahal total request timeout (default 120 detik melalui `cfg.requestTimeout` + `Promise.race` di `Agent.ts`) belum tercapai.

**Dampak:** Permintaan thinking lama gagal dengan "Model tidak merespons: tidak ada data selama 60s" meskipun model masih sedang memproses.

---

### 3.6 SEDANG — Respons error Google AI kehilangkan pesan asli dari provider

**Lokasi:** `src/agent/providers/GoogleAIProvider.ts`, `request()` (bagian non-stream / mode JSON, sekitar baris 130–145).

**Penyebab:** Badan JSON error non-stream dari Google AI (HTTP ≥ 400) ditangani oleh `consumeResponseStream` ke dalam `result.mode === 'json'`. Di `GoogleAIProvider.request`, jika tidak ada `candidate`, fungsi melempar `"Google AI API returned no candidate response."` tanpa menyertakan pesan error sebenarnya dari `data.error.message`.

**Dampak:** Debugging kesalahan provider sulit karena pesan error asli dari Google AI disembunyikan.

---

### 3.7 SEDANG — Timeout axios hardcode 120 detik mengabaikan `cfg.requestTimeout`

**Lokasi:** `src/agent/providers/GoogleAIProvider.ts` dan `src/agent/providers/OpenAICompatProvider.ts`, opsi `timeout: 120000` pada `axios.post`.

**Penyebab:** Keduanya menetapkan `timeout: 120000` secara statis. `Agent.chat` membungkus pemanggilan dengan `Promise.race([provider.chat(...), timeoutPromise])` berdasarkan `cfg.requestTimeout` dan memanggil `abort()`, tetapi ada jendela di mana timeout axios 120 detik masih berlaku jika sinyal abort tidak segera menyebarkan ke stream yang aktif.

**Dampak:** Pengaturan `/timeout` pengguna mungkin tidak dihormati sepenuhnya pada transport HTTP bawahnya.

---

### 3.8 SEDANG — `localizeUiText` penggantian string berurutan risiko terbalikan

**Lokasi:** `src/i18n/index.ts`, `localizeUiText()` (baris 536–543).

**Penyebab:** Fungsi mengganti setiap frasa Inggris dengan terjemahan Indonesia, diurutkan berdasarkan panjang Inggris menurun. Jika sebuah terjemahan Indonesia mengandung substring yang cocok dengan kunci Inggris lain, substring itu bisa diganti kembali secara tidak sengaja selama iterasi berikutnya.

**Dampak:** Risiko terjemahan yang tidak konsisten atau "terbalik" pada frasa tertentu. Berisiko rendah karena kamus saat ini relatif terpisah, tetapi layak diwaspadai saat menambahkan frasa baru.

---

## 4. Masalah Desain / Oleh Perancangan (Bukan Bug Kode)

Berikut adalah perilaku yang sengaja dan telah diungkapkan, bukan kesalahan implementasi — tetapi layak diketahui oleh pengelola dan pengguna:

| # | Masalah | Lokasi | Keterangan |
|---|---|---|---|
| D1 | API key disimpan sebagai teks biasa di `config.json` (mode 0600) | `src/config/ConfigManager.ts`, `src/utils/jsonFile.ts` | Tidak ada enkripsi end-to-end atau integrasi OS keychain. Diungkapkan di `/privacy-policy`. |
| D2 | Shell berjalan dengan hak akses pengguna OS; "workspace scope" adalah kebijakan agen, bukan sandbox | `src/agent/tools/ShellTool.ts`, `src/agent/tools/FileSystemTools.ts` | Perintah seperti `cat /etc/passwd` dapat berjalan jika `shellExec` aktif. Diungkapkan di `/privacy-policy`. |
| D3 | `axion-ai-cli update` memasang paket terbaru dari npm registry | `src/index.ts`, `runUpdate()` | Provenansi paket perlu ditinjau pengguna. Diungkapkan di `/privacy-policy`. |
| D4 | Riwayat percakapan disimpan dalam JSON teks biasa | `src/storage/ConversationStore.ts` | Dapat berisi teks sensitif; dapat dihapus melalui `/conversation` atau menghapus direktori data. |
| D5 | Estimasi token menggunakan karakter/4 (tidak ada tokenizer bawaan) | `src/agent/Agent.ts`, `src/commands/handlers.ts` (`handleMaxToken`) | Batas input adalah perkiraan, bukan hitungan token aktual. |

---

## 5. Rekomendasi Prioritas Perbaikan

1. **Segera:** Perbaiki `src/index.ts` jalur `conversation --del` untuk memeriksa nilai kembalian `store.delete()` dan mencetak "Delete failed." saat gagal (mirip `handlers.ts`).
2. **Segera:** Perbaiki `src/repl/REPL.ts` `sendToAgent()` agar pesan pengguna tetap ditambahkan ke riwayat dan diflush bahkan saat belum ada API key (atau minimal memberi peringatan bahwa pesan tidak tersimpan).
3. **Segera:** Perbaiki `src/commands/handlers.ts` `handleProjects()`: aksi "Close project" harus mengatur `ctx.activeProject = null`; aksi "Open project" harus melampirkan `meta` ke `ctx.activeProject` (atau menyampaikan bahwa perubahan cakupan memerlukan restart CLI).
4. **Menengah:** Tinjau `IDLE_TIMEOUT_MS` di `streamHelper.ts` agar tidak lebih pendek dari total request timeout, atau buatnya dapat dikonfigurasi dan lebih panjang untuk mode thinking.
5. **Menengah:** Perbaiki pelaporan error Google AI non-stream agar menyertakan `data.error.message` dari provider.
6. **Rendah:** Tinjau penggunaan `localizeUiText` untuk menghindari penggantian substring yang saling overlap.

---

## 6. Dokumentasi Historis: Bug yang Sudah Diperbaiki (Versi 1.1.2)

Berikut adalah bug yang dicatat dalam AUDIT.md versi sebelumnya (1.1.2) dan telah ditindaklanjuti dalam kode versi 1.1.4. Ditaulkan untuk referensi agar tidak dianggap sebagai temuan baru.

| # | Tingkat | Bug | Lokasi | Status |
|---|---|---|---|---|
| H1 | Kritis | `resetContext()` mengosongkan percakapan di memori tanpa flush, lalu `exit()` menimpa disk dengan state kosong | `src/repl/REPL.ts` | ✅ FIXED — `resetContext()` sekarang memanggil `flushConversation()` sebelum mengosongkan konteks |
| H2 | Kritis | Tidak ada auto-flush setelah setiap pertukaran pesan | `src/repl/REPL.ts` `sendToAgent()` `finally` | ✅ FIXED — `flushConversation()` dipanggil di akhir setiap blok `try/finally` |
| H3 | Tinggi | `MemoryStore` tidak mengisolasi memori antar-proyek | `src/storage/MemoryStore.ts`, `src/index.ts` (`buildStoresForProject`) | ✅ FIXED — `baseDir` diturunkan dari slug proyek saat `useGlobalMemory === false` |
| H4 | Tinggi | `ConversationStore` tidak scoping percakapan per-proyek | `src/storage/ConversationStore.ts`, `src/index.ts` | ✅ FIXED — sama seperti H3, direktori berbasis slug proyek |
| H5 | Sedang | `VectorMemoryStore` duplikasi entri antara VectoriaDB dan JSON (tidak transaksional) | `src/storage/VectorMemoryStore.ts` `add()` | ✅ FIXED — JSON disimpan terlebih dahulu sebagai sumber kebenaran, baru VectoriaDB |
| H6 | Sedang | `MemoryStore.clear()` menghapus semua file `.json` tanpa filter UUID | `src/storage/MemoryStore.ts` `clear()` | ✅ FIXED — sekarang hanya menghapus file yang cocok pola UUID |
| H7 | Sedang | `ConversationStore.delete()` menyembunyikan error secara diam-diam | `src/storage/ConversationStore.ts` `delete()` | ✅ FIXED — sekarang mengembalikan `boolean`; caller di `handlers.ts` mencetak pesan yang sesuai |
| H8 | Sedang | `resetContext()` membersihkan pesan tanpa mempertahankan konsistensi disk | `src/repl/REPL.ts` | ✅ FIXED — tercover oleh perbaikan H1 |

Catatan: Masalah "chat terjebak di status 'sending request'" dari audit 1.1.2 sudah diatasi dengan penambahan `requestTimeout` (default 120.000 ms) di `src/types.ts` dan `Agent.chat()` (`src/agent/Agent.ts`, baris 223).

---

## 7. Cara Verifikasi (Tanpa Mengubah Kode)

1. Pastikan Node.js terpasang (`node --version`, `npm --version`).
2. Di direktori `/workspace/axion-ai-cli`, pasang dependensi:
   ```
   npm install --no-audit --no-fund --fetch-retries=3
   ```
3. Jalankan pemeriksaan tipe TypeScript (tidak memutar aplikasi):
   ```
   npx tsc --noEmit -p tsconfig.json
   ```
4. Jalankan tes suite (mode non-interaktif):
   ```
   CI=1 npm test
   ```
5. Untuk memeriksa perilaku runtime secara manual, jalankan build lalu entri CLI:
   ```
   npm run build && node dist/index.js --help
   ```

---

## 8. Catatan Akhir

Audit ini bersifat read-only dan tidak mencakup perubahan kode. Semua temuan di bagian 3 adalah **belum diperbaiki** pada versi `1.1.4` dan direkomendasikan untuk ditindaklanjuti sebelum rilis produksi berikutnya. File ini (`AUDIT.md`) harus diperbarui setelah setiap perbaikan diterapkan agar tidak tercantum dua kali.

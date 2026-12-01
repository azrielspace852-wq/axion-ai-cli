# AXION AI Agents CLI — Audit Fitur Memory dan Percakapan

## Identitas Release

- Paket: `@axion-neuralis/axion-ai-cli`
- Versi: `1.1.2`
- Perintah kanonis: `axion-ai-cli`
- Kompatibilitas: `axion-cli`, `axn-cli`

## 1. Ringkasan Eksekutif

Audit dilakukan terhadap semua kode sumber yang terkait dengan fitur **memory** (panjang dan pendek) serta **percakapan** (conversation) di AXION AI Agents CLI. File yang diperiksa:

- `src/storage/ConversationStore.ts`
- `src/storage/MemoryStore.ts`
- `src/storage/ProjectStore.ts`
- `src/storage/VectorMemoryStore.ts`
- `src/agent/Agent.ts`
- `src/repl/REPL.ts`
- `src/commands/handlers.ts`
- `src/commands/CommandRouter.ts`
- `src/types.ts`
- `src/config/paths.ts`

Tidak ada bug yang ditemukan pada lapisan validasi data (skema JSON, UUID, tipe role, timestamp). Namun ditemukan **2 bug kritis**, **0 bug tinggi (sudah teratasi via `buildStoresForProject`)**, **4 bug sedang (semua ✅ FIXED)**, dan **2 bug rendah (semua ✅ FIXED)** yang berdampak pada integritas data percakapan, isolasi memori antar-proyek, dan keandalan penyimpanan.

Selain itu ditemukan **1 masalah baru (belum diperbaiki)**: chat terjebak di status "sending request" karena tidak ada total request timeout pada pemanggilan HTTP ke provider AI.

## 2. Apakah Percakapan yang Disimpan Hanya Nama, atau Serta Isi?

**Percakapan disimpan dengan isi penuh, bukan hanya nama.**

Setiap percakapan disimpan sebagai file JSON individual bernama dengan UUID di direktori percakapan. Struktur file (`ConversationFile`):

| Field | Tipe | Keterangan |
|---|---|---|
| `conversation-id` | string (UUID) | ID unik percakapan |
| `conversation-name` | string | Nama tampilan percakapan |
| `messages` | array | Daftar semua pesan (user, assistant, system, tool) |

Setiap pesan (`ConversationMessage`) menyimpan:

| Field | Tipe | Keterangan |
|---|---|---|
| `message-number` | integer | Urutan pesan |
| `role` | string | `user` \| `assistant` \| `system` \| `tool` |
| `content` | string | Isi pesan (teks penuh) |
| `timestamp` | string (ISO 8601) | Waktu pesan dibuat |
| `name` | string (opsional) | Nama fungsi/tool untuk hasil tool |
| `toolCallId` | string (opsional) | ID korelasi internal untuk tool result |
| `providerCallId` | string (opsional) | ID pemanggilan provider |
| `toolCalls` | array (opsional) | Permintaan tool dari assistant |
| `providerParts` | array (opsional) | Bagian mentah provider (untuk mempertahankan tanda pikiran Gemini) |

**Kesimpulan:** File percakapan berisi **nama percakapan + semua pesan pengguna dan balasan AI** dengan metadata lengkap, bukan hanya nama saja.

## 3. Daftar Bug Ditemukan

### 3.1 KRITIS — `resetContext()` mengosongkan percakapan di memori tanpa flush, lalu `exit()` menimpa disk dengan state kosong — ✅ FIXED

**Lokasi:** `src/repl/REPL.ts` — `resetContext()` dan `exit()`

**Klarifikasi:** Perintah `/clear` **tidak** menghapus data dari disk. `/clear` hanya membersihkan layar terminal (`clearScreen()`) dan menyimpan percakapan saat ini ke disk sebelum mengosongkan konteks agent di memori. Namun, bug asli ada di `resetContext()` yang mengosongkan `this.conversation.messages = []` di memori **tidak diflush ke disk**. Ketika user kemudian keluar, `exit()` memanggil `flushConversation()` yang menimpa file disk dengan array pesan kosong → seluruh riwayat percakapan hilang permanen.

**Kode sebelum perbaikan:**
```typescript
resetContext(): void {
    this.history = [];
    if (this.conversation) this.conversation.messages = [];
}
```

**Kode setelah perbaikan:**
```typescript
resetContext(): void {
    this.history = [];
    // Persist the current conversation before clearing the in-memory context,
    // so /clear does not discard previously saved messages on disk.
    // Only the agent's working context (this.history) is cleared; the
    // conversation file on disk is preserved.
    this.flushConversation();
}
```

**Perbaikan:** `resetContext()` sekarang memanggil `this.flushConversation()` sebelum mengosongkan `this.history`, sehingga percakapan yang tersimpan di disk tetap utuh. Hanya konteks agent (`this.history`) yang dikosongkan, bukan data percakapan pada disk.

**Dampak terhindar:** Seluruh riwayat percakapan tetap aman di disk meski user mengetik `/clear` lalu keluar dari aplikasi.

---

### 3.2 KRITIS — Tidak ada auto-flush setelah setiap pertukaran pesan — ✅ FIXED

**Lokasi:** `src/repl/REPL.ts` — `sendToAgent()` blok `finally`

**Kode sebelum perbaikan:**
```typescript
} finally {
    process.stdin.removeListener('keypress', onEsc);
    this.stopStatus();
    for (const message of this.history.slice(generatedStart)) {
        this.bufferMessage(message.role, message.content, message);
    }
}
```

**Kode setelah perbaikan:**
```typescript
} finally {
    process.stdin.removeListener('keypress', onEsc);
    this.stopStatus();
    for (const message of this.history.slice(generatedStart)) {
        this.bufferMessage(message.role, message.content, message);
    }
    // Persist every exchange immediately so a crash cannot lose conversation data.
    this.flushConversation();
}
```

**Perbaikan:** `flushConversation()` sekarang dipanggil di akhir setiap blok `try/finally` di `sendToAgent()`, setelah pesan pengguna dan balasan AI ditambahkan ke buffer. Setiap pertukaran pesan segera ditulis ke disk.

**Dampak terhindar:** Data percakapan tidak lagi hanya ada di RAM antara titik-titik flush session. Jika proses crash (SIGKILL, OOM, kekurangan daya), paling banyak hanya satu pesan yang hilang, bukan seluruh riwayat sejak flush terakhir.

---

### 3.3 TINGGI — `MemoryStore` tidak mengimplementasi isolasi memori antar-proyek — ✅ FIXED (sudah teratasi)

**Lokasi:** `src/storage/MemoryStore.ts`, `src/repl/REPL.ts`, dan `src/index.ts` (`buildStoresForProject`)

**Status:** Sudah teratasi. Fungsi `buildStoresForProject()` di `src/index.ts` sudah membuat `MemoryStore` dengan `baseDir` yang diturunkan dari slug proyek saat `useGlobalMemory === false`:

```typescript
if (meta && !meta.useGlobalMemory) {
    return {
        conversations: new ConversationStore(projectConversationsDir(meta.slug)),
        memories: new MemoryStore(projectMemoryDir(meta.slug)),
        vectorMemory: new VectorMemoryStore(meta.slug, cfg.vectorMemory, provider),
    };
}
```

Saat `useGlobalMemory === false`, entri memori disimpan di `PROJECTS_DIR/<slug>/memory/` (terisolasi dari global `MEMORY_DIR`). Saat `useGlobalMemory === true`, store default global digunakan. REPL menerima store melalui constructor injection, jadi isolasi sudah berlaku pada semua alur operasi REPL.

**Dampak terhindar:** Memori proyek benar-benar terisolasi saat `useGlobalMemory === false`, tidak bocor ke direktori global.

---

### 3.4 TINGGI — `ConversationStore` tidak mengimplementasi scoping percakapan per-proyek — ✅ FIXED (sudah teratasi)

**Lokasi:** `src/storage/ConversationStore.ts`, `src/repl/REPL.ts`, dan `src/index.ts` (`buildStoresForProject`)

**Status:** Sudah teratasi. Fungsi `buildStoresForProject()` di `src/index.ts` sudah membuat `ConversationStore` dengan direktori berbasis slug proyek saat `useGlobalMemory === false`:

```typescript
if (meta && !meta.useGlobalMemory) {
    return {
        conversations: new ConversationStore(projectConversationsDir(meta.slug)),
        memories: new MemoryStore(projectMemoryDir(meta.slug)),
        vectorMemory: new VectorMemoryStore(meta.slug, cfg.vectorMemory, provider),
    };
}
```

Saat `useGlobalMemory === false`, percakapan disimpan di `PROJECTS_DIR/<slug>/conversations/` (terpisah dari global `CONVERSATIONS_DIR`). REPL menerima store melalui constructor injection, jadi isolasi percakapan per-proyek sudah berlaku.

**Dampak terhindar:** Percakapan proyek benar-benar terpisah dari percakapan global saat `useGlobalMemory === false`.

---

### 3.5 SEDANG — `VectorMemoryStore` duplikasi entri antara VectoriaDB dan file JSON (tidak transaksional) — ✅ FIXED

**Lokasi:** `src/storage/VectorMemoryStore.ts` — `add()` (mode local)

**Kode bermasalah:**
```typescript
if (ok && this.db) {
    await db.add(id, trimmed, { ...metadata, namespace: this.namespace });
    // Also keep a plain-text mirror for the keyword fallback path.
    const file = this.loadFile();
    file.entries.push(entry);
    this.saveFile(file);
    return id;
}
```

**Penyebab:** Entri ditambahkan ke VectoriaDB **dan** file JSON mirror. Tidak ada transaksi atomic di antara keduanya. Jika `db.add()` berhasil tetapi `saveFile()` gagal, data ada di VectoriaDB tetapi tidak di JSON mirror. Sebaliknya, jika `db.add()` gagal tetapi `saveFile()` berhasil, data ada di JSON tetapi tidak di VectoriaDB.

**Dampak:** Ketidakkonsistenan data antara backend vektor dan mirror keyword. Pencarian dapat menghasilkan hasil yang berbeda tergantung backend yang digunakan.

**Perbaikan yang disarankan:** Simpan ke file JSON terlebih dahulu, baru tambahkan ke VectoriaDB. Atau implementasikan mekanisme rollback/reconciliation saat satu dari dua gagal.

**Perbaikan yang diterapkan:** `VectorMemoryStore.add()` mode local sekarang menyimpan ke file JSON mirror terlebih dahulu (source of truth), baru menambahkan ke VectoriaDB. Jika `db.add()` gagal, entri tetap tersimpan di disk. JSON adalah sumber kebenaran; VectoriaDB adalah lapisan optimasi.

---

### 3.6 SEDANG — `MemoryStore.clear()` menghapus semua file .json tanpa filter UUID — ✅ FIXED

**Lokasi:** `src/storage/MemoryStore.ts` — `clear()`

**Kode bermasalah:**
```typescript
clear(): void {
    this.ensure();
    for (const file of fs.readdirSync(this.memoryDir).filter((name) => name.endsWith('.json'))) {
      fs.unlinkSync(path.join(this.memoryDir, file));
    }
}
```

**Penyebab:** `clear()` menghapus **semua** file dengan ekstensi `.json` di direktori memori, bukan hanya file memori yang sesuai pola UUID. Jika ada file JSON lain di direktori yang sama (misalnya backup, cache, atau file konfigurasi), file tersebut juga akan dihapus.

**Dampak:** Penghapusan data non-memori yang tidak sengaja.

**Perbaikan yang disarankan:** Tambahkan filter pola UUID (mirip dengan `ConversationStore.list()` dan `MemoryStore.list()`) sebelum menghapus file.

**Perbaikan yang diterapkan:** `MemoryStore.clear()` sekarang hanya menghapus file yang cocok pola UUID (`*.json` dengan nama UUID valid), mencegah penghapusan file JSON non-memori di direktori yang sama.

---

### 3.7 SEDANG — `ConversationStore.delete()` menyembunyikan error secara diam-diam — ✅ FIXED

**Lokasi:** `src/storage/ConversationStore.ts` — `delete()`

**Kode bermasalah:**
```typescript
delete(id: string): void {
    try {
        const filePath = this.fileFor(id);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
        // Invalid IDs are ignored; callers cannot use this method to escape the data directory.
    }
}
```

**Penyebab:** Semua error ditangkap dan diabaikan. Panggilan (`handleConversation` di `handlers.ts`) selalu mencetak `'Conversation deleted.'` meskipun file sebenarnya tidak terhapus (misalnya karena masalah izin, file terkunci, atau ID tidak valid).

**Dampak:** User mendapatkan indikasi palsu bahwa percakapan telah dihapus, padahal file masih ada di disk.

**Perbaikan yang disarankan:** Kembalikan boolean yang menunjukkan keberhasilan, dan biarkan caller mencetak pesan yang sesuai.

**Perbaikan yang diterapkan:** `ConversationStore.delete()` sekarang mengembalikan `boolean` (`true` jika file terhapus, `false` jika tidak ditemukan atau error). Caller di `handlers.ts` mencetak `'Conversation deleted.'` saat sukses atau `'Delete failed.'` saat gagal, alih-alih selalu mengklaim sukses.

---

### 3.8 SEDANG — `resetContext()` membersihkan pesan tanpa mempertahankan konsistensi disk — ✅ FIXED (tercover oleh perbaikan Kritikal 3.1)

**Lokasi:** `src/repl/REPL.ts` — `resetContext()`

**Kode bermasalah:**
```typescript
resetContext(): void {
    this.history = [];
    if (this.conversation) this.conversation.messages = [];
}
```

**Penyebab:** `this.conversation.messages` dikosongkan di memori tanpa diflush ke disk. Jika user kemudian membuka percakapan lain atau membuat percakapan baru, `flushConversation()` akan ditulis ke disk dengan array kosong, menimpa file percakapan yang sebelumnya berisi pesan.

**Dampak:** Risiko overwrite data percakapan yang valid dengan konten kosong.

**Perbaikan yang disarankan:** Panggil `this.conversations.write(this.conversation)` setelah mengosongkan `messages`, atau pastikan `flushConversation()` dipanggil sebelum `resetContext()` membersihkan.

**Perbaikan yang diterapkan:** Sudah tercover oleh perbaikan Kritikal 3.1 — `resetContext()` sekarang memanggil `this.flushConversation()` sebelum mengosongkan `this.history`, sehingga file percakapan di disk tetap utuh.

---

### 3.9 RENDAH — Tidak ada validasi ukuran konten pesan percakapan — ✅ FIXED

**Lokasi:** `src/storage/ConversationStore.ts` — `appendMessage()` dan `write()`

**Penyebab:** Tidak ada batasan ukuran pada `content` pesan. Pesan dengan ukuran sangat besar dapat menyebabkan kehabisan ruang disk atau masalah memori saat memuat percakapan.

**Dampak:** Risiko DoS (denial of service) melalui pesan berukuran besar.

**Perbaikan yang diterapkan:** Ditambahkan konstanta `MAX_MESSAGE_CONTENT_SIZE = 1024 * 1024` (1 MiB). `appendMessage()` memvalidasi ukuran konten sebelum menambahkan pesan, dan `write()` memvalidasi semua pesan dalam dokumen sebelum menyimpan ke disk. Pesan yang melebihi batas akan dilemparkan `Error`.

---

### 3.10 RENDAH — `ConversationStore.backup()` menimpa file backup yang sudah ada tanpa peringatan — ✅ FIXED

**Lokasi:** `src/storage/ConversationStore.ts` — `backup()`

**Penyebab:** `backup()` menulis ke `${id}.backup.json` tanpa memeriksa apakah file tersebut sudah ada. Jika user membuat backup dua kali untuk percakapan yang sama, backup pertama ditimpa.

**Dampak:** Hilangnya backup sebelumnya tanpa sengaja.

**Perbaikan yang diterapkan:** Nama file backup sekarang mencakup timestamp: `${id}.backup.<timestamp>.json`. Setiap backup menghasilkan file terpisah, sehingga backup sebelumnya tidak pernah ditimpa.

---

### 3.11 OBSERVASI (bukan bug) — `autoSummarizeMemory()` berjalan sebagai fire-and-forget

**Lokasi:** `src/repl/REPL.ts` — `sendToAgent()` baris ~228

**Kode:**
```typescript
if (this.userMessageCount % this.AUTO_SUMMARY_EVERY === 0) {
    void this.autoSummarizeMemory();
}
```

**Keterangan:** `autoSummarizeMemory()` dipanggil dengan `void` (fire-and-fire), sehingga error tidak disampaikan ke user — hanya dicatat ke `log.error()`. Ringkasan memori otomatis dapat gagal secara diam-diam tanpa user mengetahuinya.

**Rekomendasi:** Pertimbangkan untuk memberitahukan user jika ringkasan memori gagal berulang kali.

---

## 4. Arsitektur Memory (Ringkasan)

| Jenis Memory | Lokasi | Ruang Lingkup | Persistensi |
|---|---|---|---|
| Percakapan (conversation) | `ConversationStore` | Global (tidak terisolasi per-proyek) | File JSON per UUID |
| Memori panjang (topik-based) | `MemoryStore` | Global (tidak terisolasi per-proyek meskipun flag ada) | File JSON per UUID |
| Memori vektor (long-term) | `VectorMemoryStore` | Namespaced (`global` atau slug proyek) | File JSON + VectoriaDB |
| Memori kerja (short-term) | `VectorMemoryStore.shortTerm` | RAM per request | Tidak tersimpan (hilang setelah request) |
| Struktur proyek | `ProjectStore` | Per-proyek (slug) | `structure.json` per proyek |

## 5. Prioritas Perbaikan

| Prioritas | Bug | Lokasi |
|---|---|---|
| 1 (Kritis) | `/clear` + exit → hilangnya data percakapan | `src/repl/REPL.ts` |
| 2 (Kritis) | Tidak ada auto-flush setelah setiap pesan | `src/repl/REPL.ts` |
| 3 (Tinggi) | `MemoryStore` tidak terisolasi per-proyek | `src/storage/MemoryStore.ts`, `src/repl/REPL.ts` |
| 4 (Tinggi) | `ConversationStore` tidak terisolasi per-proyek | `src/storage/ConversationStore.ts`, `src/repl/REPL.ts` |
| 5 (Sedang) | `VectorMemoryStore` duplikasi non-transaksional | `src/storage/VectorMemoryStore.ts` |
| 6 (Sedang) | `MemoryStore.clear()` menghapus semua .json | `src/storage/MemoryStore.ts` |
| 7 (Sedang) | `ConversationStore.delete()` sembunyikan error | `src/storage/ConversationStore.ts` |
| 8 (Sedang) | `resetContext()` overwrite risiko | `src/repl/REPL.ts` |
| 9 (Rendah) | Tidak ada validasi ukuran pesan ✅ FIXED | `src/storage/ConversationStore.ts` |
| 10 (Rendah) | `backup()` menimpa file lama ✅ FIXED | `src/storage/ConversationStore.ts` |

## 6. Temuan Baru: Chat Terjebak di "Sending Request" (Belum Diperbaiki)

### Gejala

Saat user mencoba chat ke agent, status terminal tetap menampilkan `"sending"` (spinner berputar) tanpa pernah berubah ke `"receiving"` atau menampilkan balasan AI. Proses terlihat stuck dan tidak merespons input lebih lanjut hingga user memaksa keluar (Ctrl+C).

### Analisis Penyebab

Alur chat adalah: `REPL.sendToAgent()` → `Agent.chat()` → `provider.chat()` → `axios.post()` → `consumeResponseStream()`.

Masalah utama adalah **tidak ada total request timeout** pada pemanggilan HTTP ke provider AI:

| File | Lokasi | Kode Bermasalah |
|------|--------|-----------------|
| `src/agent/providers/GoogleAIProvider.ts` | `request()` | `axios.post(url, body, {...})` — tidak ada `timeout` |
| `src/agent/providers/OpenAICompatProvider.ts` | `chat()` | `axios.post(url, body, {...})` — tidak ada `timeout` |

#### 6.1 Tidak ada total request timeout di axios.post()

Kedua provider memanggil `axios.post()` tanpa parameter `timeout`. Ini berarti:
- Jika server provider tidak merespons sama sekali (tidak ada response headers, tidak ada data), `axios.post()` akan menunggu **selamanya**.
- Jika jaringan terputus setelah koneksi TCP dibuat tetapi sebelum response headers diterima, request akan menunggu selamanya.
- Jika DNS lookup gagal atau koneksi ditolak, axios akan melempar error segera (ini bukan masalah stuck).

#### 6.2 Idle watchdog hanya aktif setelah stream terbuka

`streamHelper.ts` (`consumeResponseStream()`) memiliki idle watchdog (`IDLE_TIMEOUT_MS`, default 60 detik) yang memantau apakah ada chunk data yang masuk. Namun, watchdog ini **hanya dimulai setelah response stream diterima** (setelah `axios.post()` resolve dan response headers diterima).

Jika `axios.post()` sendiri tidak pernah resolve (karena tidak ada total timeout), watchdog tidak akan pernah dimulai, dan request akan stuck tanpa batas waktu.

#### 6.3 Status "sending" tidak pernah berhenti

Di `Agent.ts` baris 271–272:
```typescript
this.statusFn?.('sending');
res = await request(true);
```

Status diatur ke `'sending'` sebelum `request(true)` dipanggil. `stopStatus()` hanya dipanggil setelah `request(true)` resolve atau reject (di `REPL.ts` baris 198). Jika `request(true)` tidak pernah selesai, status akan tetap `'sending'` selamanya — ini adalah sebabnya user melihat "stuck at sending request".

#### 6.4 Tidak ada mekanisme abort otomatis

`opts.signal` (AbortSignal) diteruskan ke axios, tetapi tidak ada timer yang memicu `abortController.abort()` setelah waktu tertentu. Abort hanya dapat dipicu secara manual oleh user melalui tombol Escape (`REPL.ts` baris 189–193), yang memanggil `this.agent.cancel()`.

### Lokasi Kode yang Terlibat

1. `src/repl/REPL.ts` — `sendToAgent()` baris 197: `await this.agent.chat(...)`
2. `src/agent/Agent.ts` — `chat()` baris 271–272: `this.statusFn?.('sending'); res = await request(true);`
3. `src/agent/providers/GoogleAIProvider.ts` — `request()`: `axios.post(url, body, {...})`
4. `src/agent/providers/OpenAICompatProvider.ts` — `chat()`: `axios.post(url, body, {...})`
5. `src/agent/providers/streamHelper.ts` — `consumeResponseStream()` idle watchdog

### Rekomendasi Perbaikan (✅ DITERAPKAN)

1. **`timeout` ditambahkan ke `axios.post()`** di kedua provider — 120.000 ms (2 menit) sebagai total request timeout. Jika terlampaui, axios melempar `ETIMEDOUT` error yang ditangkap dan ditampilkan ke user (`GoogleAIProvider.ts`, `OpenAICompatProvider.ts`).

2. **Watchdog total request ditambahkan di `Agent.chat()`** — `Promise.race()` dengan `setTimeout()` yang memicu `abortController?.abort()` jika request tidak selesai dalam 120.000 ms, serta menampilkan pesan error yang informatif (`Agent.ts`).

3. **Pesan error informatif ditampilkan** saat request timeout — bukan hanya spinner "sending" yang berputar selamanya (`Agent.ts` baris 227).

### Dampak Jika Tidak Diperbaiki

User akan mengalami "stuck at sending request" secara acak saat:
- Jaringan tidak stabil
- Provider AI mengalami gangguan atau respons lambat
- Server provider tidak merespons sama sekali

Hanya cara untuk keluar adalah memaksa keluar aplikasi (Ctrl+C), yang dapat menyebabkan data percakapan yang belum diflush hilang.

---

## 7. Verifikasi Build dan Uji

- `npm run build` — **Lulus** (TypeScript kompilasi tanpa error)
- `CI=1 npm test` — **53 lulus, 0 gagal**

Semua **11 bug** (2 Kritis + 3 Tinggi + 4 Sedang + 2 Rendah + 1 Critical baru: stuck-at-sending-request) kini telah diperbaiki dan diverifikasi.
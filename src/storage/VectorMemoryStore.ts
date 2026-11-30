import fs from 'fs';
import path from 'path';
import { randomUUID } from 'node:crypto';
import axios from 'axios';
import { VECTOR_MEMORY_DIR } from '../config/paths';
import { ensurePrivateDir, writeJsonAtomically } from '../utils/jsonFile';
import type { EmbeddingProvider, VectorMemoryConfig } from '../types';

export interface VectorMemoryEntry {
  id: string;
  text: string;
  metadata: Record<string, unknown>;
  embedding?: number[]; // present only in external-embedding mode
  createdAt: string;
}
export interface VectorSearchHit {
  id: string;
  text: string;
  metadata: Record<string, unknown>;
  score: number;
}

interface VectorStoreFile {
  namespace: string;
  entries: VectorMemoryEntry[];
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0; let na = 0; let nb = 0;
  for (let i = 0; i < a.length; i += 1) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * VectorMemoryStore — long-term vector memory backed by VectoriaDB (Node.js).
 *
 * Design (v1.1.0):
 *  - Lazy-requires `vectoriadb` so the CLI never crashes if the optional
 *    dependency is missing; it degrades to keyword search.
 *  - Local mode: VectoriaDB TFIDF (zero-dependency embedding) persisted via
 *    FileStorageAdapter; local models can be downloaded through VectoriaDB.
 *  - External mode: embeddings computed via an OpenAI-compatible /embeddings
 *    API provider (configured through /providers) and stored in a JSON file;
 *    search uses cosine similarity.
 *  - Short-term (working) memory is kept in RAM per request for fast lookup and
 *    to give the primary AI model a larger context window (it is NOT embedded).
 *  - Namespaced: `global` vs per-project slug, enforcing the project memory
 *    isolation flag (useGlobalMemory === false → isolated namespace).
 */
export class VectorMemoryStore {
  private db: unknown = null; // VectoriaDB / TFIDFVectoria instance (lazy)
  private dbReady = false;
  private dbLoadError: string | null = null;
  // Short-term working memory: RAM-only, cleared per request.
  private shortTerm = new Map<string, { text: string; metadata: Record<string, unknown>; ts: number }>();

  constructor(
    private readonly namespace: string, // 'global' or project slug
    private config: VectorMemoryConfig,
    private provider?: EmbeddingProvider,
  ) {}

  private storeFile(): string {
    const safe = this.namespace.replace(/[^a-z0-9_-]+/gi, '_') || 'global';
    return path.join(VECTOR_MEMORY_DIR, `${safe}.json`);
  }

  private loadFile(): VectorStoreFile {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(this.storeFile(), 'utf8'));
      if (parsed && typeof parsed === 'object' && Array.isArray((parsed as VectorStoreFile).entries)) {
        return parsed as VectorStoreFile;
      }
    } catch { /* fall through */ }
    return { namespace: this.namespace, entries: [] };
  }

  private saveFile(data: VectorStoreFile): void {
    ensurePrivateDir(VECTOR_MEMORY_DIR);
    writeJsonAtomically(this.storeFile(), data);
  }

  isEnabled(): boolean {
    return this.config.enabled;
  }

  updateConfig(config: VectorMemoryConfig, provider?: EmbeddingProvider): void {
    this.config = config;
    this.provider = provider;
    // Reset lazy DB so it re-initializes with the new mode/model on next use.
    this.db = null;
    this.dbReady = false;
    this.dbLoadError = null;
  }

  /** Lazily initialize the VectoriaDB-backed engine (local mode only). */
  private async ensureDb(): Promise<boolean> {
    if (this.dbReady) return true;
    if (this.dbLoadError) return false;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const vectoriadb = require('vectoriadb');
      const { TFIDFVectoria, FileStorageAdapter } = vectoriadb;
      const cacheDir = path.join(VECTOR_MEMORY_DIR, `.cache-${this.namespace.replace(/[^a-z0-9_-]+/gi, '_')}`);
      ensurePrivateDir(cacheDir);
      const storage = new FileStorageAdapter({ cacheDir, fileName: `tfidf-${this.namespace.replace(/[^a-z0-9_-]+/gi, '_')}.json` });
      this.db = new TFIDFVectoria({ storageAdapter: storage, scoring: 'bm25' });
      if (typeof (this.db as { initialize?: () => Promise<unknown> }).initialize === 'function') {
        await (this.db as { initialize: () => Promise<unknown> }).initialize();
      }
      this.dbReady = true;
      return true;
    } catch (error: unknown) {
      this.dbLoadError = error instanceof Error ? error.message : String(error);
      this.db = null;
      return false;
    }
  }

  /** Call an external OpenAI-compatible /embeddings endpoint. */
  private async embedExternal(texts: string[]): Promise<number[][] | null> {
    if (!this.provider || !this.config.embeddingModel) return null;
    try {
      const url = `${this.provider.baseUrl.replace(/\/$/, '')}/embeddings`;
      const response = await axios.post(url, {
        model: this.config.embeddingModel,
        input: texts,
      }, {
        headers: { Authorization: `Bearer ${this.provider.apiKey}`, 'Content-Type': 'application/json' },
        timeout: 15000,
      });
      const data = response.data as { data?: Array<{ embedding?: number[] }> };
      if (!Array.isArray(data?.data)) return null;
      return data.data.map((d) => Array.isArray(d?.embedding) ? d.embedding : []);
    } catch {
      return null;
    }
  }

  /** Add a long-term memory entry. Never throws; degrades gracefully. */
  async add(text: string, metadata: Record<string, unknown> = {}): Promise<string | null> {
    if (!this.config.enabled) return null;
    const trimmed = text.trim();
    if (!trimmed) return null;
    const id = randomUUID();
    const entry: VectorMemoryEntry = { id, text: trimmed, metadata, createdAt: new Date().toISOString() };
    try {
      if (this.config.mode === 'external') {
        const embeddings = await this.embedExternal([trimmed]);
        if (embeddings && embeddings[0] && embeddings[0].length > 0) entry.embedding = embeddings[0];
        const file = this.loadFile();
        file.entries.push(entry);
        this.saveFile(file);
        return id;
      }
      // local mode: VectoriaDB TFIDF
      const ok = await this.ensureDb();
      if (ok && this.db) {
        // Persist to the JSON mirror first so it is the source of truth.
        // VectoriaDB is an optimization layer; if it fails we still have the entry on disk.
        const file = this.loadFile();
        file.entries.push(entry);
        this.saveFile(file);
        const db = this.db as { add?: (id: string, text: string, meta: unknown) => Promise<unknown> };
        if (typeof db.add === 'function') {
          await db.add(id, trimmed, { ...metadata, namespace: this.namespace });
        }
        return id;
      }
      // Fallback: plain JSON store (keyword search later).
      const file = this.loadFile();
      file.entries.push(entry);
      this.saveFile(file);
      return id;
    } catch {
      return null;
    }
  }

  /** Semantic (or keyword-fallback) search over long-term vector memory. */
  async search(query: string, topK = 5): Promise<VectorSearchHit[]> {
    if (!this.config.enabled) return [];
    const q = query.trim();
    if (!q) return [];
    const file = this.loadFile();
    try {
      if (this.config.mode === 'external') {
        const qEmb = await this.embedExternal([q]);
        if (qEmb && qEmb[0] && qEmb[0].length > 0) {
          const scored = file.entries
            .filter((e) => Array.isArray(e.embedding) && e.embedding!.length === qEmb[0].length)
            .map((e) => ({ entry: e, score: cosineSimilarity(qEmb[0], e.embedding!) }))
            .sort((a, b) => b.score - a.score)
            .slice(0, topK)
            .map((s) => ({ id: s.entry.id, text: s.entry.text, metadata: s.entry.metadata, score: s.score }));
          if (scored.length > 0) return scored;
        }
      } else {
        const ok = await this.ensureDb();
        if (ok && this.db) {
          const db = this.db as { search?: (q: string, opts?: { topK?: number }) => Promise<Array<{ id?: string; text?: string; metadata?: Record<string, unknown>; score?: number }>> };
          if (typeof db.search === 'function') {
            const results = await db.search(q, { topK });
            if (Array.isArray(results) && results.length > 0) {
              return results.map((r) => ({
                id: String(r.id || ''),
                text: String(r.text || ''),
                metadata: r.metadata || {},
                score: typeof r.score === 'number' ? r.score : 0,
              }));
            }
          }
        }
      }
    } catch { /* fall through to keyword search */ }
    // Keyword fallback (always works, no embedding needed).
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return file.entries
      .map((e) => {
        const lower = e.text.toLowerCase();
        const hits = terms.filter((t) => lower.includes(t)).length;
        return { entry: e, score: hits / Math.max(terms.length, 1) };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map((s) => ({ id: s.entry.id, text: s.entry.text, metadata: s.entry.metadata, score: s.score }));
  }

  remove(id: string): void {
    try {
      const file = this.loadFile();
      file.entries = file.entries.filter((e) => e.id !== id);
      this.saveFile(file);
      if (this.db && typeof (this.db as { remove?: (id: string) => unknown }).remove === 'function') {
        (this.db as { remove: (id: string) => unknown }).remove(id);
      }
    } catch { /* best effort */ }
  }

  stats(): { count: number; mode: string; enabled: boolean; backend: string } {
    const file = this.loadFile();
    return {
      count: file.entries.length,
      mode: this.config.mode,
      enabled: this.config.enabled,
      backend: this.dbReady ? 'vectoriadb' : (this.dbLoadError ? `fallback (${this.dbLoadError.slice(0, 40)})` : 'lazy'),
    };
  }

  // ---- Short-term (working) memory: RAM per request, NOT embedded ----
  addShortTerm(text: string, metadata: Record<string, unknown> = {}): void {
    this.shortTerm.set(randomUUID(), { text: text.trim(), metadata, ts: Date.now() });
  }

  searchShortTerm(query: string, topK = 10): Array<{ text: string; metadata: Record<string, unknown>; score: number }> {
    const q = query.toLowerCase();
    const terms = q.split(/\s+/).filter(Boolean);
    return [...this.shortTerm.values()]
      .map((s) => {
        const lower = s.text.toLowerCase();
        const hits = terms.filter((t) => lower.includes(t)).length;
        return { ...s, score: hits / Math.max(terms.length, 1) };
      })
      .filter((s) => s.score > 0 || terms.length === 0)
      .sort((a, b) => b.ts - a.ts)
      .slice(0, topK)
      .map(({ text, metadata, score }) => ({ text, metadata, score }));
  }

  allShortTerm(): string[] {
    return [...this.shortTerm.values()].map((s) => s.text);
  }

  clearShortTerm(): void {
    this.shortTerm.clear();
  }
}

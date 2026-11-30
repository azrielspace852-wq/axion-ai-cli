import fs from 'fs';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { MEMORY_DIR } from '../config/paths';
import { ensurePrivateDir, writeJsonAtomically } from '../utils/jsonFile';
export interface MemoryEntry {
  'memory-number': number;
  content: string;
  timestamp: string;
}
export interface MemoryFile {
  'memory-id': string;
  about: string;
  memories: MemoryEntry[];
}
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function isMemoryFile(value: unknown): value is MemoryFile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const doc = value as Record<string, unknown>;
  if (typeof doc['memory-id'] !== 'string' || !UUID_PATTERN.test(doc['memory-id'])) return false;
  if (typeof doc.about !== 'string' || !Array.isArray(doc.memories)) return false;
  return doc.memories.every((memory: unknown) => {
    if (typeof memory !== 'object' || memory === null || Array.isArray(memory)) return false;
    const item = memory as Record<string, unknown>;
    return Number.isInteger(item['memory-number']) &&
      typeof item.content === 'string' && typeof item.timestamp === 'string';
  });
}
export class MemoryStore {
  // v1.1.0: baseDir is injectable so project-isolated memory can live in a
  // separate namespace (projects/<slug>/memory) when useGlobalMemory === false.
  constructor(private readonly memoryDir: string = MEMORY_DIR) {}
  private ensure(): void {
    ensurePrivateDir(this.memoryDir);
  }
  private fileFor(id: string): string {
    if (!UUID_PATTERN.test(id)) throw new Error('Invalid memory ID.');
    return path.join(this.memoryDir, `${id}.json`);
  }
  list(): MemoryFile[] {
    this.ensure();
    return fs.readdirSync(this.memoryDir)
      .filter((file) => file.endsWith('.json') && UUID_PATTERN.test(file.slice(0, -5)))
      .map((file) => {
        try {
          const parsed: unknown = JSON.parse(fs.readFileSync(path.join(this.memoryDir, file), 'utf8'));
          return isMemoryFile(parsed) ? parsed : null;
        } catch {
          return null;
        }
      })
      .filter((memory): memory is MemoryFile => memory !== null);
  }
  load(id: string): MemoryFile | null {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(this.fileFor(id), 'utf8'));
      return isMemoryFile(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  write(doc: MemoryFile): void {
    this.ensure();
    if (!isMemoryFile(doc)) throw new Error('Invalid memory data.');
    writeJsonAtomically(this.fileFor(doc['memory-id']), doc);
  }
  findOrCreate(about: string): MemoryFile {
    const topic = about.trim();
    if (!topic) throw new Error('Memory topic cannot be empty.');
    const found = this.list().find((memory) => memory.about.toLowerCase() === topic.toLowerCase());
    if (found) return found;
    const doc: MemoryFile = { 'memory-id': randomUUID(), about: topic, memories: [] };
    this.write(doc);
    return doc;
  }
  add(about: string, content: string): MemoryFile {
    const text = content.trim();
    if (!text) throw new Error('Memory content cannot be empty.');
    const doc = this.findOrCreate(about);
    const nextNumber = doc.memories.reduce((max, item) => Math.max(max, item['memory-number']), 0) + 1;
    doc.memories.push({ 'memory-number': nextNumber, content: text, timestamp: new Date().toISOString() });
    this.write(doc);
    return doc;
  }
  delete(id: string): void {
    try {
      const filePath = this.fileFor(id);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // Ignore invalid IDs to prevent path traversal.
    }
  }
  deleteEntry(id: string, num: number): MemoryFile | null {
    const doc = this.load(id);
    if (!doc || !Number.isInteger(num) || num < 1) return null;
    doc.memories = doc.memories
      .filter((memory) => memory['memory-number'] !== num)
      .map((memory, index) => ({ ...memory, 'memory-number': index + 1 }));
    this.write(doc);
    return doc;
  }
  updateEntry(id: string, num: number, content: string): MemoryFile | null {
    const doc = this.load(id);
    const nextContent = content.trim();
    if (!doc || !Number.isInteger(num) || num < 1 || !nextContent) return null;
    const entry = doc.memories.find((memory) => memory['memory-number'] === num);
    if (!entry) return null;
    entry.content = nextContent;
    entry.timestamp = new Date().toISOString();
    this.write(doc);
    return doc;
  }
  renameTopic(id: string, about: string): MemoryFile | null {
    const doc = this.load(id);
    const nextAbout = about.trim();
    if (!doc || !nextAbout) return null;
    const duplicate = this.list().some((item) => item['memory-id'] !== id && item.about.toLowerCase() === nextAbout.toLowerCase());
    if (duplicate) return null;
    doc.about = nextAbout;
    this.write(doc);
    return doc;
  }
  clear(): void {
    this.ensure();
    for (const file of fs.readdirSync(this.memoryDir).filter((name) => name.endsWith('.json') && UUID_PATTERN.test(name.slice(0, -5)))) {
      fs.unlinkSync(path.join(this.memoryDir, file));
    }
  }
  toPromptText(): string {
    return this.list()
      .filter((memory) => memory.memories.length > 0)
      .map((memory) => `## ${memory.about}\n${memory.memories.map((item) => `- ${item.content}`).join('\n')}`)
      .join('\n\n');
  }
}

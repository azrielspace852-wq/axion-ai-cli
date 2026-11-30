import fs from 'fs';
import path from 'path';
import { randomUUID } from 'node:crypto';
import {
  PROJECTS_DIR,
  projectDir,
  projectMetaFile,
  projectStructureFile,
  projectInstructionsFile,
  slugifyProjectName,
} from '../config/paths';
import { ensurePrivateDir, writeJsonAtomically } from '../utils/jsonFile';
import type { ProjectMeta, StructureNode } from '../types';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Folders never walked into project structure (keeps the mapping light & cross-platform).
const IGNORED_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', 'dist', 'build', '.next', '.cache', 'coverage']);
const MAX_STRUCTURE_DEPTH = 8;
const MAX_STRUCTURE_ENTRIES = 5000;

function isProjectMeta(value: unknown): value is ProjectMeta {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const doc = value as Record<string, unknown>;
  return typeof doc['project-id'] === 'string' && UUID_PATTERN.test(doc['project-id']) &&
    typeof doc.slug === 'string' && typeof doc.name === 'string' &&
    typeof doc.rootPath === 'string' && typeof doc.createdAt === 'string' &&
    typeof doc.updatedAt === 'string' && typeof doc.useGlobalMemory === 'boolean' &&
    typeof doc.instructions === 'string';
}

/** Walk a folder tree and build a StructureNode tree with mtimes. Cross-platform via path.join. */
function walkStructure(root: string, current: string, depth: number, counter: { n: number }): StructureNode {
  const name = path.relative(root, current) || path.basename(root) || path.basename(current);
  const stat = fs.statSync(current);
  const node: StructureNode = {
    name: depth === 0 ? (path.basename(root) || '.') : name,
    type: 'directory',
    mtimeMs: stat.mtimeMs,
    children: [],
  };
  if (depth >= MAX_STRUCTURE_DEPTH || counter.n >= MAX_STRUCTURE_ENTRIES) return node;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(current, { withFileTypes: true });
  } catch {
    return { ...node, children: undefined };
  }
  for (const entry of entries) {
    if (counter.n >= MAX_STRUCTURE_ENTRIES) break;
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      counter.n += 1;
      node.children!.push(walkStructure(root, full, depth + 1, counter));
    } else if (entry.isFile()) {
      counter.n += 1;
      let size: number | undefined;
      let mtimeMs = 0;
      try {
        const st = fs.statSync(full);
        size = st.size;
        mtimeMs = st.mtimeMs;
      } catch { /* best effort */ }
      node.children!.push({ name: entry.name, type: 'file', size, mtimeMs });
    }
  }
  return node;
}

/** A cheap fingerprint of a tree: max mtime + entry count. Used for real-time refresh detection. */
function fingerprintTree(node: StructureNode, acc: { maxMtime: number; count: number }): void {
  acc.count += 1;
  if (node.mtimeMs > acc.maxMtime) acc.maxMtime = node.mtimeMs;
  if (node.children) for (const child of node.children) fingerprintTree(child, acc);
}

export class ProjectStore {
  private ensure(): void {
    ensurePrivateDir(PROJECTS_DIR);
  }

  list(): ProjectMeta[] {
    this.ensure();
    return fs.readdirSync(PROJECTS_DIR)
      .map((slug) => {
        try {
          const parsed: unknown = JSON.parse(fs.readFileSync(projectMetaFile(slug), 'utf8'));
          return isProjectMeta(parsed) ? parsed : null;
        } catch {
          return null;
        }
      })
      .filter((p): p is ProjectMeta => p !== null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** Find a project by name (case-insensitive) or slug. */
  find(nameOrSlug: string): ProjectMeta | null {
    const needle = nameOrSlug.trim().toLowerCase();
    return this.list().find((p) => p.name.toLowerCase() === needle || p.slug === needle) || null;
  }

  load(slug: string): ProjectMeta | null {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(projectMetaFile(slug), 'utf8'));
      return isProjectMeta(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  private save(meta: ProjectMeta): void {
    ensurePrivateDir(projectDir(meta.slug));
    writeJsonAtomically(projectMetaFile(meta.slug), meta);
  }

  /** Create a new project. `useGlobalMemory` is FINAL and persisted immutably.
   *  Structure mapping is NOT created here (avoids heavy recursive walk).
   *  It is explored lazily on first open via exploreTopLevel(). */
  create(name: string, rootPath: string, useGlobalMemory: boolean): ProjectMeta {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Project name cannot be empty.');
    let slug = slugifyProjectName(trimmed);
    // Ensure slug uniqueness by appending -2, -3, ... on collision.
    let suffix = 1;
    while (this.load(slug)) {
      suffix += 1;
      slug = `${slugifyProjectName(trimmed)}-${suffix}`;
    }
    const now = new Date().toISOString();
    const meta: ProjectMeta = {
      'project-id': randomUUID(),
      slug,
      name: trimmed,
      rootPath: path.resolve(rootPath),
      createdAt: now,
      updatedAt: now,
      useGlobalMemory, // FINAL — never mutated after creation
      instructions: '',
    };
    ensurePrivateDir(projectDir(slug));
    this.save(meta);
    return meta;
  }

  /** Delete a project and all its isolated data (memory/conversations/structure). */
  delete(slug: string): boolean {
    const meta = this.load(slug);
    if (!meta) return false;
    const dir = projectDir(slug);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return true;
    } catch {
      return false;
    }
  }

  /** Rename a project (display name only; slug stays stable). */
  rename(slug: string, newName: string): ProjectMeta | null {
    const meta = this.load(slug);
    if (!meta) return null;
    meta.name = newName.trim() || meta.name;
    meta.updatedAt = new Date().toISOString();
    this.save(meta);
    return meta;
  }

  /** Read project-specific AI instructions (separate file from global instructions). */
  readInstructions(meta: ProjectMeta): string {
    try {
      return fs.readFileSync(projectInstructionsFile(meta.slug), 'utf8');
    } catch {
      return '';
    }
  }

  writeInstructions(meta: ProjectMeta, text: string): void {
    ensurePrivateDir(projectDir(meta.slug));
    fs.writeFileSync(projectInstructionsFile(meta.slug), text, { encoding: 'utf8', mode: 0o600 });
    meta.instructions = text;
    meta.updatedAt = new Date().toISOString();
    this.save(meta);
  }

  /**
   * Map the full folder structure (subfolders + files) to structure.json.
   * Called at create time, on open, and whenever the fingerprint changes.
   */
  refreshStructure(meta: ProjectMeta): { changed: boolean; node: StructureNode } {
    const root = meta.rootPath;
    let existing: StructureNode | null = null;
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(projectStructureFile(meta.slug), 'utf8'));
      existing = (parsed && typeof parsed === 'object' && 'root' in parsed)
        ? (parsed as { root: StructureNode }).root : null;
    } catch { existing = null; }

    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      // Root gone: keep last mapping but mark updatedAt.
      const empty: StructureNode = { name: path.basename(root) || '.', type: 'directory', mtimeMs: 0, children: [] };
      writeJsonAtomically(projectStructureFile(meta.slug), { root: empty, mappedAt: new Date().toISOString(), rootMissing: true });
      return { changed: true, node: empty };
    }

    const counter = { n: 0 };
    const node = walkStructure(root, root, 0, counter);
    const acc = { maxMtime: 0, count: 0 };
    fingerprintTree(node, acc);
    const fp = `${acc.maxMtime}:${acc.count}`;
    const changed = meta.structureFingerprint !== fp;
    if (changed) {
      writeJsonAtomically(projectStructureFile(meta.slug), {
        root: node,
        mappedAt: new Date().toISOString(),
        entryCount: acc.count,
      });
      meta.structureFingerprint = fp;
      meta.updatedAt = new Date().toISOString();
      this.save(meta);
    }
    return { changed, node };
  }

  loadStructure(meta: ProjectMeta): StructureNode | null {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(projectStructureFile(meta.slug), 'utf8'));
      if (parsed && typeof parsed === 'object' && 'root' in parsed) {
        return (parsed as { root: StructureNode }).root;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Lightweight exploration of the project root: only immediate children (one level deep).
   * Called once when a project is opened in chat, so the AI can see the environment
   * without a heavy recursive walk of the whole tree.
   */
  exploreTopLevel(meta: ProjectMeta): { root: string; entries: { name: string; type: 'file' | 'directory'; size?: number }[]; error?: string } {
    const root = meta.rootPath;
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      return { root, entries: [], error: `Project root does not exist or is not a directory: ${root}` };
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch (error) {
      return { root, entries: [], error: `Cannot read project root: ${error instanceof Error ? error.message : String(error)}` };
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    const result: { name: string; type: 'file' | 'directory'; size?: number }[] = [];
    const IGNORED = new Set(['.git', 'node_modules', '.cache', '.next', 'coverage', '__pycache__', 'dist', 'build']);
    for (const entry of entries) {
      if (IGNORED.has(entry.name)) continue;
      const full = path.join(root, entry.name);
      let size: number | undefined;
      if (entry.isFile()) {
        try { size = fs.statSync(full).size; } catch { /* best effort */ }
      }
      result.push({
        name: entry.name,
        type: entry.isDirectory() ? 'directory' : 'file',
        ...(size !== undefined ? { size } : {}),
      });
    }
    return { root, entries: result };
  }
}

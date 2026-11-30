import os from 'os';
import path from 'path';
// AXION_DATA_DIR allows portable/test installations to keep data outside the default home folder.
export const AXN_DIR = path.resolve(
  process.env.AXION_DATA_DIR || path.join(os.homedir(), '.axn-cli'),
);
export const MEMORY_DIR = path.join(AXN_DIR, 'memory');
export const CONVERSATIONS_DIR = path.join(AXN_DIR, 'conversations');
export const INSTRUCTIONS_DIR = path.join(AXN_DIR, 'instructions');
export const CONFIG_PATH = path.join(AXN_DIR, 'config.json');
// v1.1.0: projects (each gets its own folder under PROJECTS_DIR/<slug>/)
export const PROJECTS_DIR = path.join(AXN_DIR, 'projects');
// v1.1.0: vector memory persisted via VectoriaDB FileStorageAdapter
export const VECTOR_MEMORY_DIR = path.join(AXN_DIR, 'vector-memory');
// v1.1.0: global instructions file (applies to conversations outside any project)
export const GLOBAL_INSTRUCTIONS_FILE = path.join(INSTRUCTIONS_DIR, 'global.txt');

/** Per-project data directory: PROJECTS_DIR/<slug>. Cross-platform (path.join). */
export function projectDir(slug: string): string {
  return path.join(PROJECTS_DIR, slug);
}
/** Per-project metadata file. */
export function projectMetaFile(slug: string): string {
  return path.join(projectDir(slug), 'metadata.json');
}
/** Per-project folder-structure mapping (refreshed in real time via mtime comparison). */
export function projectStructureFile(slug: string): string {
  return path.join(projectDir(slug), 'structure.json');
}
/** Per-project AI instructions file (separate from global instructions). */
export function projectInstructionsFile(slug: string): string {
  return path.join(projectDir(slug), 'instructions.txt');
}
/** Per-project isolated memory directory (only used when useGlobalMemory === false). */
export function projectMemoryDir(slug: string): string {
  return path.join(projectDir(slug), 'memory');
}
/** Per-project conversations directory (conversations scoped to this project). */
export function projectConversationsDir(slug: string): string {
  return path.join(projectDir(slug), 'conversations');
}
/** Per-project isolated vector-memory namespace directory. */
export function projectVectorDir(slug: string): string {
  return path.join(projectDir(slug), 'vector-memory');
}
/** Slugify a project name into a filesystem-safe identifier (cross-platform). */
export function slugifyProjectName(name: string): string {
  const base = name.trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'project';
}

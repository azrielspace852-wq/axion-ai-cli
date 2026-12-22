import type { AxionConfig, ProjectMeta } from '../types';
import type { ConfigManager } from '../config/ConfigManager';
import type { ConversationStore } from '../storage/ConversationStore';
import type { MemoryStore } from '../storage/MemoryStore';
import type { Agent } from '../agent/Agent';
import type { ProjectStore } from '../storage/ProjectStore';
import type { VectorMemoryStore } from '../storage/VectorMemoryStore';
export interface ReplLike {
  print(msg: string): void;
  question(q: string): Promise<string>;
  questionSecret(q: string): Promise<string>;
  editMultiline(prompt: string, initialValue: string): Promise<string | null>;
  select(prompt: string, options: string[], activeIndex?: number): Promise<number | null>;
  confirm(question: string): Promise<boolean>; // Yes/No explicit confirmation for dangerous actions
  clearScreen(): void;
  exit(code?: number): void;
  resetContext(): void;
  openConversation(id: string): boolean;
  newConversation(): void;
  currentConversationId(): string;
  currentConversationName(): string;
  renameCurrentConversation(newName: string): boolean;
  flushConversation(): void;
  // v1.1.5 (issues #5/#6): live project-scope control for in-chat handlers.
  // ctx.activeProject is a per-command snapshot; the session scope itself lives
  // in the REPL, so handlers must go through these methods to change it.
  openProject(meta: ProjectMeta): void;
  closeProject(): void;
}
export interface CommandContext {
  args: string;
  config: AxionConfig;
  configManager: ConfigManager; // direct access for persistence / update(patch)
  saveConfig(): void;
  repl: ReplLike;
  conversations: ConversationStore;
  memories: MemoryStore;
  agent: Agent;
  // v1.1.0: project & vector-memory access for in-chat handlers
  projects: ProjectStore;
  vectorMemory: VectorMemoryStore;
  activeProject: ProjectMeta | null; // null when outside a project (global scope)
}
export interface HandlerResult {
  exit?: boolean;
}

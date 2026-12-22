#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import os from 'os';
import readline from 'readline';
import chalk from 'chalk';
import { spawnSync } from 'child_process';
import axios from 'axios';
import { ConfigManager } from './config/ConfigManager';
import { ConversationStore } from './storage/ConversationStore';
import { MemoryStore } from './storage/MemoryStore';
import { ProjectStore } from './storage/ProjectStore';
import { VectorMemoryStore } from './storage/VectorMemoryStore';
import {
  GLOBAL_INSTRUCTIONS_FILE,
  projectMemoryDir,
  projectConversationsDir,
  projectInstructionsFile,
} from './config/paths';
import type { ProjectMeta } from './types';
import { Agent } from './agent/Agent';
import { REPL } from './repl/REPL';
import { VERSION } from './banner';
import { handleFeedback } from './commands/handlers';
import { localizeUiText, setLanguage } from './i18n';

const NPM_PACKAGE_NAME = '@axion-neuralis/axion-ai-cli';
const NPM_REGISTRY_URL = 'https://registry.npmjs.org/';
const NPM_LATEST_URL = 'https://registry.npmjs.org/@axion-neuralis%2Faxion-ai-cli/latest';
const UPDATE_COMMAND = `npm install --global ${NPM_PACKAGE_NAME}@latest`;

type UpdateInfo = {
  latestVersion?: string;
  releaseNotes?: string;
  publishedAt?: string;
  packageName?: string;
  registryUrl?: string;
  installCommand?: string;
};

type NpmLatestMetadata = { name?: string; version?: string; time?: string };

function readVersion(): string {
  try {
    const file = path.join(__dirname, 'version.json');
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { version?: string };
      if (parsed && typeof parsed.version === 'string' && parsed.version) return parsed.version;
    }
  } catch {
    // fall through to the compiled-in constant
  }
  return VERSION;
}

function readUpdateInfo(): UpdateInfo {
  try {
    const local = JSON.parse(fs.readFileSync(path.join(__dirname, 'update-info.json'), 'utf8'));
    if (local && typeof local === 'object') return local as UpdateInfo;
  } catch { /* ignore */ }
  return {};
}

function isVersionNewer(candidate: string, current: string): boolean {
  const parse = (value: string): number[] | null => {
    const match = value.trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
    return match ? match.slice(1, 4).map(Number) : null;
  };
  const next = parse(candidate);
  const installed = parse(current);
  if (!next || !installed) return candidate !== current;
  for (let i = 0; i < 3; i += 1) {
    if (next[i] !== installed[i]) return next[i] > installed[i];
  }
  return false;
}

async function fetchRegistryLatest(): Promise<NpmLatestMetadata> {
  const response = await axios.get(NPM_LATEST_URL, {
    timeout: 4000,
    responseType: 'json',
    headers: { Accept: 'application/vnd.npm.install-v1+json' },
  });
  const data = response.data as NpmLatestMetadata;
  if (!data || data.name !== NPM_PACKAGE_NAME || typeof data.version !== 'string' || !data.version) {
    throw new Error('Unexpected npm registry metadata for AXION AI CLI.');
  }
  return data;
}

function applyStoredLanguage(): void {
  // CLI subcommands execute before ConfigManager/REPL initialization.
  try {
    const dataDir = process.env.AXION_DATA_DIR || path.join(os.homedir(), '.axn-cli');
    const config = JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8')) as { language?: string };
    setLanguage(config.language === 'id' ? 'id' : 'en');
  } catch { setLanguage('en'); }
}

function printFullHelp(): void {
  const ui = (value: string): string => localizeUiText(value);
  const v = readVersion();
  console.log(chalk.cyan.bold(`AXION AI CLI v${v}`));
  console.log(chalk.dim(ui('Terminal AI agent with workspace-aware tools, memory, and model management.')));
  console.log('');
  console.log(chalk.bold(ui('Usage:')));
  console.log('  axion-ai-cli [command] [options]');
  console.log('  axion-cli    (compatibility alias)');
  console.log('  axn-cli      (compatibility alias)');
  console.log('');
  console.log(chalk.bold(ui('Terminal commands (run without entering chat):')));
  const termCmds: Array<[string, string]> = [
    ['(no args)', 'Enter interactive chat mode'],
    ['--help, -h', 'Show this help'],
    ['--version, -v', 'Print the installed version'],
    ['--feedback', 'Show feedback/support contact info, then enter chat'],
    ['update --info', 'Show latest version, release notes, and update instructions (does NOT update)'],
    ['update', 'Install the latest published package from npmjs using npm'],
  ];
  for (const [cmd, desc] of termCmds) console.log(`  ${chalk.cyan(cmd.padEnd(22))} ${ui(desc)}`);
  console.log('');
  console.log(chalk.bold(ui('v1.1.0 — Project & conversation commands:')));
  const projCmds: Array<[string, string]> = [
    ['create --project [name]', 'Create a new project (maps folder structure; asks FINAL global-memory y/n)'],
    ['--open [project]', 'Open a project and enter chat'],
    ['--edit --project [name]', 'Edit a project (instructions)'],
    ['--project [name] --del', 'Delete a project (alias: -p [name] -dl)'],
    ['conversation --open [name]', 'Open a saved conversation'],
    ['create conversation [name]', 'Create a new conversation'],
    ['conversation --del [name]', 'Delete a conversation'],
    ['-op [conv] -p [project]', 'Open a conversation inside a specific project'],
    ['-s instructions --global -wf [file]', 'Set GLOBAL instructions from a file'],
    ['-s instructions -p [name] -wf [file]', 'Set PROJECT-SPECIFIC instructions from a file'],
    ['-e --set instructions -wf [file]', 'Edit/replace instructions with a new file'],
  ];
  for (const [cmd, desc] of projCmds) console.log(`  ${chalk.cyan(cmd.padEnd(34))} ${ui(desc)}`);
  console.log('');
  console.log(chalk.bold(ui('v1.1.0 — Flags (long / short):')));
  const flags: Array<[string, string]> = [
    ['--open / -op', 'Open (project or conversation)'],
    ['--del / -dl', 'Delete'],
    ['--project / -p', 'Project scope'],
    ['--set / -s', 'Set a value (e.g. instructions)'],
    ['--global / -g', 'Global scope'],
    ['--with-file / -wf', 'Load value from a file'],
    ['--with / -w', 'With (additional value)'],
    ['--edit / -e', 'Edit mode'],
    ['--write / -wr', 'Write mode'],
  ];
  for (const [cmd, desc] of flags) console.log(`  ${chalk.cyan(cmd.padEnd(22))} ${ui(desc)}`);
  console.log('');
  console.log(chalk.bold(ui('In-chat commands (type inside the REPL):')));
  const inApp: Array<[string, string]> = [
    ['/help', 'Show in-chat command list'],
    ['/models', 'Select/add/edit/delete models (filtered by active provider)'],
    ['/thinking', 'Set reasoning level: off/low/medium/high/max'],
    ['/system', 'View the locked base system prompt (read-only)'],
    ['/memory', 'Manage long-term memory (incl. vector memory v1.1)'],
    ['/providers', 'Manage embedding providers for external vector memory (v1.1)'],
    ['/projects', 'Create/open/edit/delete projects (v1.1)'],
    ['/api-key', 'Set/update the provider API key'],
    ['/permissions', 'Toggle web/search/shell permissions'],
    ['/provider', 'Switch LLM provider (Google AI Studio / OpenAI-compatible)'],
    ['/tool-limit', 'Configure an optional per-request tool-call budget (0 = unlimited by default)'],
    ['/max-tool-call', 'Alias for /tool-limit'],
    ['/max-token', 'Set input-token soft cap and output-token limit'],
    ['/privacy-policy', 'Show security & privacy information'],
    ['/access', 'Workspace-only or global access scope'],
    ['/clear', 'Clear screen and current context'],
    ['/conversation', 'List/open/delete/backup saved conversations'],
    ['/rename', 'Rename the current conversation'],
    ['/language', 'Switch interface language (en/id)'],
    ['/feedback', 'Show support contacts'],
    ['/exit', 'Exit the CLI'],
  ];
  for (const [cmd, desc] of inApp) console.log(`  ${chalk.cyan(cmd.padEnd(16))} ${ui(desc)}`);
  console.log('');
  console.log(chalk.dim(ui(`User data: ~/.axn-cli  |  Package: ${NPM_PACKAGE_NAME}  |  License: GPL-3.0`)));
}

async function printUpdateInfo(current: string): Promise<void> {
  const info = readUpdateInfo();
  let latest = info.latestVersion || current;
  let registryAvailable = false;
  try {
    const metadata = await fetchRegistryLatest();
    latest = metadata.version as string;
    registryAvailable = true;
  } catch {
    console.log(chalk.dim(localizeUiText('(npmjs registry check failed; showing bundled version information.)')));
  }
  const updateAvailable = isVersionNewer(latest, current);
  console.log(chalk.bold(localizeUiText('AXION AI CLI — Update Information')));
  console.log(`  ${localizeUiText('Package')}:           ${NPM_PACKAGE_NAME}`);
  console.log(`  ${localizeUiText('Installed version')}: ${current}`);
  console.log(`  ${localizeUiText('Latest available')}:  ${latest}${updateAvailable ? chalk.green(` (${localizeUiText('update available')})`) : chalk.dim(` (${localizeUiText('up to date / cached')})`)}`);
  console.log(`  ${localizeUiText('Registry')}:          ${registryAvailable ? NPM_REGISTRY_URL : localizeUiText('npmjs (temporarily unreachable)')}`);
  if (info.publishedAt && latest === info.latestVersion) console.log(`  ${localizeUiText('Published')}:         ${info.publishedAt}`);
  const releaseNotes = latest === info.latestVersion ? info.releaseNotes : undefined;
  if (releaseNotes) {
    console.log(chalk.bold(`  ${localizeUiText('Release notes')}:`));
    console.log(`    ${releaseNotes}`);
  }
  console.log('');
  if (updateAvailable) {
    console.log(chalk.cyan(`  ${localizeUiText('To update, run')}:  ${UPDATE_COMMAND}`));
  } else {
    console.log(chalk.dim(`  ${localizeUiText('You are using the latest known version. Run axion-ai-cli update to reinstall.')}`));
  }
}

function runUpdate(): void {
  const npmCheck = spawnSync('npm', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  if (npmCheck.error || npmCheck.status !== 0) {
    console.error(chalk.red(localizeUiText('npm is required to update AXION AI CLI. Install Node.js with npm, then retry.')));
    process.exit(1);
  }
  if (process.env.AXION_UPDATE_DRY_RUN === '1') {
    console.log(`[dry-run] ${localizeUiText('would execute')}: ${UPDATE_COMMAND}`);
    console.log(`[dry-run] ${localizeUiText('registry')}: ${NPM_REGISTRY_URL}`);
    process.exit(0);
  }
  console.log(chalk.cyan(localizeUiText('Updating AXION AI CLI from npmjs: ')) + UPDATE_COMMAND);
  const result = spawnSync('npm', ['install', '--global', `${NPM_PACKAGE_NAME}@latest`, '--registry', NPM_REGISTRY_URL], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.error) {
    console.error(chalk.red(`${localizeUiText('Update failed')}: ${result.error.message}`));
    process.exit(1);
  }
  if (result.status !== 0) {
    const stderr = (result.stderr || '').trim();
    const stdout = (result.stdout || '').trim();
    console.error(chalk.red(`${localizeUiText('Update failed')} (exit code ${result.status}).`));
    if (stderr) console.error(chalk.red(`stderr: ${stderr}`));
    if (stdout) console.log(chalk.dim(`stdout: ${stdout}`));
    process.exit(1);
  }
  console.log(chalk.green(localizeUiText('Update complete.')));
  process.exit(0);
}

async function checkForUpdate(current: string): Promise<void> {
  // Best-effort npmjs check. A registry outage must never block CLI startup.
  try {
    let latest: string | undefined;
    let notes: string | undefined;
    try {
      const metadata = await fetchRegistryLatest();
      latest = metadata.version;
      const localInfo = readUpdateInfo();
      notes = metadata.version === localInfo.latestVersion ? localInfo.releaseNotes : undefined;
    } catch {
      const local = readUpdateInfo();
      latest = local.latestVersion;
      notes = local.releaseNotes;
    }
    if (latest && isVersionNewer(latest, current)) {
      console.log(chalk.yellow(localizeUiText(`A new version (${latest}) is available. Run: axion-ai-cli update`)));
      if (notes) console.log(chalk.dim(`  ${notes}`));
    }
  } catch {
    // Intentionally silent: update checks must never break the REPL.
  }
}

// ---- v1.1.0: CLI flag parsing & project/conversation dispatch ----

interface ParsedArgs {
  positional: string[];
  open?: string;
  project?: string;
  set?: string;
  withFile?: string;
  with?: string;
  del: boolean;
  global: boolean;
  edit: boolean;
  write: boolean;
}

const VALUE_FLAGS = new Set(['--open', '-op', '--project', '-p', '--set', '-s', '--with-file', '-wf', '--with', '-w']);
const BOOL_FLAGS = new Set(['--del', '-dl', '--global', '-g', '--edit', '-e', '--write', '-wr']);

function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = { positional: [], del: false, global: false, edit: false, write: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (VALUE_FLAGS.has(token)) {
      const value = argv[i + 1];
      if (value === undefined || BOOL_FLAGS.has(value) || VALUE_FLAGS.has(value)) {
        console.error(chalk.red(`${localizeUiText('Flag requires a value:')} ${token}`));
        process.exit(1);
      }
      i += 1;
      if (token === '--open' || token === '-op') out.open = value;
      else if (token === '--project' || token === '-p') out.project = value;
      else if (token === '--set' || token === '-s') out.set = value;
      else if (token === '--with-file' || token === '-wf') out.withFile = value;
      else if (token === '--with' || token === '-w') out.with = value;
    } else if (BOOL_FLAGS.has(token)) {
      if (token === '--del' || token === '-dl') out.del = true;
      else if (token === '--global' || token === '-g') out.global = true;
      else if (token === '--edit' || token === '-e') out.edit = true;
      else if (token === '--write' || token === '-wr') out.write = true;
    } else {
      out.positional.push(token);
    }
  }
  return out;
}

function cliConfirm(question: string): Promise<boolean> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(`${chalk.cyan(question)} [y/n] `, (answer) => {
      rl.close();
      const a = answer.trim().toLowerCase();
      resolve(a === 'y' || a === 'yes');
    });
  });
}

function cliQuestion(prompt: string, fallback: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(chalk.cyan(`${prompt} [${fallback}]: `), (answer) => {
      rl.close();
      resolve(answer.trim() || fallback);
    });
  });
}

function readInstructionsFile(filePath: string): string {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    console.error(chalk.red(`${localizeUiText('File not found:')} ${resolved}`));
    process.exit(1);
  }
  return fs.readFileSync(resolved, 'utf8');
}

function writeGlobalInstructions(text: string): void {
  const dir = path.dirname(GLOBAL_INSTRUCTIONS_FILE);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(GLOBAL_INSTRUCTIONS_FILE, text, { encoding: 'utf8', mode: 0o600 });
}

function buildStoresForProject(meta: ProjectMeta | null): {
  conversations: ConversationStore; memories: MemoryStore; vectorMemory: VectorMemoryStore;
} {
  const cfg = new ConfigManager().get();
  const provider = (cfg.embeddingProviders || []).find((p) => p.id === cfg.vectorMemory.embeddingProviderId);
  if (meta && !meta.useGlobalMemory) {
    return {
      conversations: new ConversationStore(projectConversationsDir(meta.slug)),
      memories: new MemoryStore(projectMemoryDir(meta.slug)),
      vectorMemory: new VectorMemoryStore(meta.slug, cfg.vectorMemory, provider),
    };
  }
  return {
    conversations: new ConversationStore(),
    memories: new MemoryStore(),
    vectorMemory: new VectorMemoryStore('global', cfg.vectorMemory, provider),
  };
}

async function main(): Promise<void> {
  applyStoredLanguage();
  const argv = process.argv.slice(2);
  const arg0 = argv[0];

  if (arg0 === '--version' || arg0 === '-v') {
    console.log(readVersion());
    return;
  }
  if (arg0 === '--help' || arg0 === '-h') {
    printFullHelp();
    return;
  }
  if (arg0 === 'update') {
    if (argv[1] === '--info') {
      await printUpdateInfo(readVersion());
      return;
    }
    runUpdate();
    return;
  }

  const currentVersion = readVersion();
  void checkForUpdate(currentVersion);
  const cfgMgr = new ConfigManager();
  const projects = new ProjectStore();
  const notice = (m: string) => console.log(chalk.dim(m));
  const agent = new Agent(() => cfgMgr.get(), notice);

  if (arg0 === '--feedback') {
    const fakeCtx = { repl: { print: (m: string) => console.log(localizeUiText(m)) } };
    await handleFeedback(fakeCtx as never);
    console.log('');
  }

  const args = parseArgs(argv);
  const [p0, p1, p2] = args.positional;

  if (p0 === 'create') {
    if (p1 === 'conversation' || p1 === 'conv') {
      const convName = args.open || p2 || `Chat ${new Date().toISOString()}`;
      const store = new ConversationStore();
      const conv = store.create(convName);
      console.log(chalk.green(`${localizeUiText('Conversation created:')} "${conv['conversation-name']}" (${conv['conversation-id']})`));
      return;
    }
    const projectName = args.project || p2 || '';
    if (!projectName) {
      console.error(chalk.red(localizeUiText('Project name required: axion-cli create --project [name]')));
      process.exit(1);
    }
    if (projects.find(projectName)) {
      console.error(chalk.red(`${localizeUiText('Project already exists:')} ${projectName}`));
      process.exit(1);
    }
    const rootPath = await cliQuestion(localizeUiText('Project folder (absolute path)'), process.cwd());
    if (!fs.existsSync(path.resolve(rootPath))) {
      console.error(chalk.red(`${localizeUiText('Folder does not exist:')} ${path.resolve(rootPath)}`));
      process.exit(1);
    }
    const useGlobalMemory = await cliConfirm(localizeUiText('Apakah ingin menggunakan memori AI global? [y/n] — pilihan ini FINAL dan tidak dapat diubah.'));
    const meta = projects.create(projectName, rootPath, useGlobalMemory);
    console.log(chalk.green(`${localizeUiText('Project created:')} "${meta.name}" (slug: ${meta.slug})`));
    console.log(chalk.dim(`  ${localizeUiText('Root:')} ${meta.rootPath}`));
    console.log(chalk.dim(`  ${localizeUiText('Memory mode:')} ${useGlobalMemory ? localizeUiText('shared with global (data flows both ways)') : localizeUiText('fully isolated (no leakage)')} — FINAL`));
    console.log(chalk.dim(`  ${localizeUiText('Folder structure mapped to:')} projects/${meta.slug}/structure.json`));
    return;
  }

  if (args.set === 'instructions' && args.withFile) {
    const text = readInstructionsFile(args.withFile);
    if (args.global) {
      writeGlobalInstructions(text);
      console.log(chalk.green(`${localizeUiText('Global instructions set from file:')} ${args.withFile}`));
      return;
    }
    if (args.project) {
      const meta = projects.find(args.project);
      if (!meta) { console.error(chalk.red(`${localizeUiText('Project not found:')} ${args.project}`)); process.exit(1); }
      projects.writeInstructions(meta, text);
      console.log(chalk.green(`${localizeUiText('Project instructions set for')} "${meta.name}" ${localizeUiText('from file:')} ${args.withFile}`));
      return;
    }
    writeGlobalInstructions(text);
    console.log(chalk.green(`${localizeUiText('Instructions replaced from file:')} ${args.withFile}`));
    return;
  }

  if (args.project && args.del) {
    const meta = projects.find(args.project);
    if (!meta) { console.error(chalk.red(`${localizeUiText('Project not found:')} ${args.project}`)); process.exit(1); }
    const ok = await cliConfirm(`${localizeUiText('Delete project')} "${meta.name}" ${localizeUiText('and ALL its isolated data?')}`);
    if (!ok) { console.log(localizeUiText('Cancelled.')); return; }
    projects.delete(meta.slug);
    console.log(chalk.green(`${localizeUiText('Project deleted:')} "${meta.name}"`));
    return;
  }

  if (p0 === 'conversation' && args.del) {
    const name = args.open || p1;
    const store = new ConversationStore();
    const conv = store.list().find((c) => c['conversation-name'] === name);
    if (!conv) { console.error(chalk.red(`${localizeUiText('Conversation not found:')} ${name}`)); process.exit(1); }
    // Issue #3: respect the delete result — never report success when the
    // file could not be removed (missing file, permissions, etc.).
    const ok = store.delete(conv['conversation-id']);
    if (!ok) { console.error(chalk.red(localizeUiText('Delete failed.'))); process.exit(1); }
    console.log(chalk.green(`${localizeUiText('Conversation deleted:')} "${name}"`));
    return;
  }

  if (args.edit && args.project) {
    const meta = projects.find(args.project);
    if (!meta) { console.error(chalk.red(`${localizeUiText('Project not found:')} ${args.project}`)); process.exit(1); }
    if (args.withFile) {
      projects.writeInstructions(meta, readInstructionsFile(args.withFile));
      console.log(chalk.green(`${localizeUiText('Project instructions updated for')} "${meta.name}"`));
      return;
    }
    console.log(chalk.bold(`${localizeUiText('Project:')} ${meta.name}`));
    console.log(chalk.dim(`${localizeUiText('Current instructions:')}`));
    console.log(projects.readInstructions(meta) || chalk.dim(`(${localizeUiText('none')})`));
    console.log(chalk.dim(`${localizeUiText('Tip: use -e --project [name] -wf [file] to replace instructions from a file.')}`));
    return;
  }

  let activeProject: ProjectMeta | null = null;
  if (args.project) {
    activeProject = projects.find(args.project);
    if (!activeProject) {
      console.error(chalk.red(`${localizeUiText('Project not found:')} ${args.project}`));
      process.exit(1);
    }
    projects.refreshStructure(activeProject);
  } else if (args.open && p0 !== 'conversation') {
    activeProject = projects.find(args.open);
  }

  const stores = buildStoresForProject(activeProject);
  let openConversationId: string | undefined;
  if (p0 === 'conversation' && args.open) {
    const conv = stores.conversations.list().find((c) => c['conversation-name'] === args.open);
    if (!conv) { console.error(chalk.red(`${localizeUiText('Conversation not found:')} ${args.open}`)); process.exit(1); }
    openConversationId = conv['conversation-id'];
  } else if (args.open && activeProject) {
    const conv = stores.conversations.list().find((c) => c['conversation-name'] === args.open);
    if (conv) openConversationId = conv['conversation-id'];
  }

  const repl = new REPL(cfgMgr, stores.conversations, stores.memories, agent, projects, stores.vectorMemory, activeProject);
  if (openConversationId) {
    (repl as unknown as { openConversation?: (id: string) => boolean }).openConversation?.(openConversationId);
  }
  await repl.start();
}

process.on('unhandledRejection', (reason) => {
  console.error(chalk.red(localizeUiText('Unhandled error:')), reason);
});
process.on('uncaughtException', (err) => {
  console.error(chalk.red(localizeUiText('Fatal:')), err.message);
  process.exit(1);
});
main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  console.error(chalk.red(localizeUiText(msg)));
  process.exit(1);
});

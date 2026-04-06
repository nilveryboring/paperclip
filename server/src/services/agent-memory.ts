import fs from "node:fs/promises";
import path from "node:path";
import { notFound, forbidden } from "../errors.js";
import { resolveDefaultAgentWorkspaceDir } from "../home-paths.js";

/**
 * Allowed root prefixes inside AGENT_HOME that can be browsed.
 * "MEMORY.md" is a single file at the root; "memory/" and "life/" are directories.
 */
const ALLOWED_ROOTS = ["MEMORY.md", "memory", "life"] as const;

const IGNORED_FILE_NAMES = new Set([".DS_Store", "Thumbs.db", "Desktop.ini"]);
const IGNORED_DIR_NAMES = new Set([".git", "node_modules", "__pycache__", ".venv"]);

type AgentLike = {
  id: string;
  companyId: string;
};

type MemoryFileSummary = {
  path: string;
  size: number;
  language: string;
};

type MemoryFileDetail = MemoryFileSummary & {
  content: string;
};

type MemoryTree = {
  agentId: string;
  agentHome: string;
  files: MemoryFileSummary[];
};

function inferLanguage(relativePath: string): string {
  const lower = relativePath.toLowerCase();
  if (lower.endsWith(".md")) return "markdown";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".yaml") || lower.endsWith(".yml")) return "yaml";
  if (lower.endsWith(".txt")) return "text";
  return "text";
}

/**
 * Validate that a relative path stays within one of the allowed roots
 * and does not escape via traversal.
 */
function validateMemoryPath(relativePath: string): string {
  const normalized = path.posix
    .normalize(relativePath.replaceAll("\\", "/"))
    .replace(/^\/+/, "");

  if (!normalized || normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    throw forbidden("Path escapes allowed memory area");
  }

  const isAllowed = ALLOWED_ROOTS.some((root) => {
    if (root === normalized) return true; // exact match (MEMORY.md)
    return normalized.startsWith(`${root}/`); // inside directory
  });

  if (!isAllowed) {
    throw forbidden(`Path '${normalized}' is outside the allowed memory roots (${ALLOWED_ROOTS.join(", ")})`);
  }

  return normalized;
}

function resolveAgentHome(agent: AgentLike): string {
  return resolveDefaultAgentWorkspaceDir(agent.id);
}

function resolveSafePath(agentHome: string, relativePath: string): string {
  const validated = validateMemoryPath(relativePath);
  const absolutePath = path.resolve(agentHome, validated);
  // Double-check no escape via symlinks or resolve tricks
  const absoluteRoot = path.resolve(agentHome);
  if (!absolutePath.startsWith(absoluteRoot + path.sep) && absolutePath !== absoluteRoot) {
    throw forbidden("Path escapes agent home");
  }
  return absolutePath;
}

async function listFilesRecursive(rootPath: string, relativeDir: string): Promise<MemoryFileSummary[]> {
  const output: MemoryFileSummary[] = [];
  const entries = await fs.readdir(rootPath, { withFileTypes: true }).catch(() => []);

  for (const entry of entries) {
    if (IGNORED_FILE_NAMES.has(entry.name) || entry.name.startsWith("._")) continue;
    const entryRelative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
    const entryAbsolute = path.join(rootPath, entry.name);

    if (entry.isDirectory()) {
      if (IGNORED_DIR_NAMES.has(entry.name)) continue;
      const children = await listFilesRecursive(entryAbsolute, entryRelative);
      output.push(...children);
    } else if (entry.isFile()) {
      const stat = await fs.stat(entryAbsolute).catch(() => null);
      output.push({
        path: entryRelative,
        size: stat?.size ?? 0,
        language: inferLanguage(entry.name),
      });
    }
  }

  return output;
}

async function getTree(agent: AgentLike): Promise<MemoryTree> {
  const agentHome = resolveAgentHome(agent);
  const files: MemoryFileSummary[] = [];

  for (const root of ALLOWED_ROOTS) {
    const rootAbsolute = path.join(agentHome, root);
    const stat = await fs.stat(rootAbsolute).catch(() => null);
    if (!stat) continue;

    if (stat.isFile()) {
      files.push({
        path: root,
        size: stat.size,
        language: inferLanguage(root),
      });
    } else if (stat.isDirectory()) {
      const children = await listFilesRecursive(rootAbsolute, root);
      files.push(...children);
    }
  }

  files.sort((a, b) => a.path.localeCompare(b.path));

  return { agentId: agent.id, agentHome, files };
}

async function readFile(agent: AgentLike, relativePath: string): Promise<MemoryFileDetail> {
  const agentHome = resolveAgentHome(agent);
  const absolutePath = resolveSafePath(agentHome, relativePath);

  const stat = await fs.stat(absolutePath).catch(() => null);
  if (!stat || !stat.isFile()) {
    throw notFound(`Memory file not found: ${relativePath}`);
  }

  const content = await fs.readFile(absolutePath, "utf-8");

  return {
    path: validateMemoryPath(relativePath),
    size: stat.size,
    language: inferLanguage(relativePath),
    content,
  };
}

export function agentMemoryService() {
  return { getTree, readFile };
}

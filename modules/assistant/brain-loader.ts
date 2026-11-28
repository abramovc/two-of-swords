import "server-only";

import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

export type AssistantBrainSource = {
  path: string;
  title: string;
  charCount: number;
  byteCount: number;
  hash: string;
};

export type AssistantBrainManifest = {
  brainLoaded: true;
  brainDocCount: number;
  brainDocs: string[];
  brainHash: string;
  runtimeNotesHash: string;
  brainCharCount: number;
  brainByteCount: number;
  runtimeNotesCharCount: number;
  runtimeNotesByteCount: number;
  sources: AssistantBrainSource[];
  runtimeNotes: AssistantBrainSource;
};

export type AssistantBrainLoadResult = {
  promptContent: string;
  manifest: AssistantBrainManifest;
};

const assistantBrainDirectory = path.join(
  process.cwd(),
  "docs",
  "assistant-brain"
);
const assistantRuntimeNotesPath = path.join(
  process.cwd(),
  "docs",
  "assistant-current-runtime-notes.md"
);

let cachedBrain:
  | {
      signature: string;
      result: AssistantBrainLoadResult;
    }
  | null = null;

function hashText(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function toWorkspacePath(absolutePath: string) {
  return path.relative(process.cwd(), absolutePath).split(path.sep).join("/");
}

function extractTitle(content: string, fallbackPath: string) {
  const titleLine = content
    .split(/\r?\n/)
    .find((line) => line.startsWith("# "));

  return titleLine?.replace(/^#\s+/, "").trim() || fallbackPath;
}

async function getAssistantBrainMarkdownPaths() {
  const entries = await readdir(assistantBrainDirectory, {
    withFileTypes: true
  });

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => path.join(assistantBrainDirectory, entry.name))
    .sort((a, b) => toWorkspacePath(a).localeCompare(toWorkspacePath(b)));
}

async function getCacheSignature(filePaths: string[]) {
  const signatures = await Promise.all(
    filePaths.map(async (filePath) => {
      const fileStats = await stat(filePath);

      return `${toWorkspacePath(filePath)}:${fileStats.size}:${fileStats.mtimeMs}`;
    })
  );

  return signatures.join("|");
}

async function readAssistantBrainSource(
  absolutePath: string
): Promise<AssistantBrainSource & { content: string }> {
  const content = await readFile(absolutePath, "utf8");
  const relativePath = toWorkspacePath(absolutePath);
  const byteCount = Buffer.byteLength(content, "utf8");

  return {
    path: relativePath,
    title: extractTitle(content, relativePath),
    charCount: content.length,
    byteCount,
    hash: hashText(content),
    content
  };
}

function buildBrainHash(sources: AssistantBrainSource[]) {
  return hashText(
    sources
      .map((source) =>
        [source.path, source.hash, source.charCount, source.byteCount].join(":")
      )
      .join("\n")
  );
}

function toManifestSource(
  source: AssistantBrainSource & { content: string }
): AssistantBrainSource {
  return {
    path: source.path,
    title: source.title,
    charCount: source.charCount,
    byteCount: source.byteCount,
    hash: source.hash
  };
}

function formatSourceForPrompt(source: AssistantBrainSource & { content: string }) {
  return [
    `## Source file: ${source.path}`,
    `## Source title: ${source.title}`,
    "",
    source.content.trim()
  ].join("\n");
}

function buildPromptContent({
  brainSources,
  runtimeNotes,
  manifest
}: {
  brainSources: Array<AssistantBrainSource & { content: string }>;
  runtimeNotes: AssistantBrainSource & { content: string };
  manifest: AssistantBrainManifest;
}) {
  return [
    "Assistant brain manifest:",
    `- brainLoaded: ${manifest.brainLoaded}`,
    `- brainDocCount: ${manifest.brainDocCount}`,
    `- brainDocs: ${manifest.brainDocs.join(", ")}`,
    `- brainHash: ${manifest.brainHash}`,
    `- runtimeNotesHash: ${manifest.runtimeNotesHash}`,
    "",
    "# Assistant Brain Docs",
    brainSources.map(formatSourceForPrompt).join("\n\n---\n\n"),
    "",
    "# Assistant Current Runtime Notes",
    formatSourceForPrompt(runtimeNotes)
  ].join("\n");
}

export async function loadAssistantBrain(): Promise<AssistantBrainLoadResult> {
  const brainPaths = await getAssistantBrainMarkdownPaths();
  const filePaths = [...brainPaths, assistantRuntimeNotesPath];
  const signature = await getCacheSignature(filePaths);

  if (
    cachedBrain &&
    (process.env.NODE_ENV === "production" ||
      cachedBrain.signature === signature)
  ) {
    return cachedBrain.result;
  }

  const brainSources = await Promise.all(
    brainPaths.map(readAssistantBrainSource)
  );
  const runtimeNotes = await readAssistantBrainSource(assistantRuntimeNotesPath);
  const brainManifestSources = brainSources.map(toManifestSource);
  const runtimeNotesManifest = toManifestSource(runtimeNotes);
  const manifest: AssistantBrainManifest = {
    brainLoaded: true,
    brainDocCount: brainManifestSources.length,
    brainDocs: brainManifestSources.map((source) => source.path),
    brainHash: buildBrainHash(brainManifestSources),
    runtimeNotesHash: runtimeNotesManifest.hash,
    brainCharCount: brainManifestSources.reduce(
      (total, source) => total + source.charCount,
      0
    ),
    brainByteCount: brainManifestSources.reduce(
      (total, source) => total + source.byteCount,
      0
    ),
    runtimeNotesCharCount: runtimeNotesManifest.charCount,
    runtimeNotesByteCount: runtimeNotesManifest.byteCount,
    sources: brainManifestSources,
    runtimeNotes: runtimeNotesManifest
  };
  const result: AssistantBrainLoadResult = {
    promptContent: buildPromptContent({
      brainSources,
      runtimeNotes,
      manifest
    }),
    manifest
  };

  cachedBrain = {
    signature,
    result
  };

  return result;
}

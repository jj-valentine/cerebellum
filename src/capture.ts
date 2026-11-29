import { generateEmbedding } from './embeddings.js';
import { classifyThought } from './classify.js';
import { insertThought, getThoughtByIdOrPrefix, updateContentById } from './db.js';
import { withRetry } from './utils/retry.js';
import { cfg } from './config.js';
import { emit } from './telemetry.js';
import type { Thought, ThoughtMetadata, ThoughtType } from './types.js';

const MAX_CHARS = 30_000;

export interface CaptureResult {
  thought: Thought;
  elapsed_ms: number;
}

/** Trim and cap content, then embed and classify it. Shared by capture and edit. */
async function analyzeContent(
  content: string,
): Promise<{ text: string; embedding: number[]; metadata: ThoughtMetadata }> {
  let text = content.trim();
  if (!text) throw new Error('Content cannot be empty');

  if (text.length > MAX_CHARS) {
    console.warn(`[capture] Content truncated from ${text.length} to ${MAX_CHARS} chars`);
    text = text.slice(0, MAX_CHARS);
  }

  // Run embedding and classification in parallel, with retry on transient failures
  const [embedding, metadata] = await withRetry(() => Promise.all([
    generateEmbedding(text),
    classifyThought(text),
  ]));

  return { text, embedding, metadata };
}

/**
 * Embed, classify, and store a thought.
 *
 * @param content      The thought text.
 * @param source       Origin tag (cli | mcp | hook | …).
 * @param type_override  When set, overrides the LLM classifier's type assignment.
 *                       Use 'axiom' for permanent directive captures.
 */
export async function captureThought(
  content:       string,
  source         = 'cli',
  type_override?: ThoughtType,
): Promise<CaptureResult> {
  const start = Date.now();
  const { text, embedding, metadata } = await analyzeContent(content);

  // Override type if specified (e.g. axiom)
  if (type_override) {
    metadata.type = type_override;
  }

  const thought = await insertThought(text, embedding, metadata, source, cfg.openrouter.embeddingModel);
  emit({ event: 'thought_stored', thought_id: thought.id, source });
  const elapsed_ms = Date.now() - start;

  return { thought, elapsed_ms };
}

export interface EditResult {
  before: Thought;
  after:  Thought;
}

/**
 * Replace a thought's text, re-embedding and re-classifying it so search reflects the new text.
 * Keeps id, created_at, source and type (an axiom stays an axiom).
 *
 * @param idOrPrefix  Full id or unique id prefix.
 */
export async function editThought(idOrPrefix: string, newContent: string): Promise<EditResult> {
  const before = await getThoughtByIdOrPrefix(idOrPrefix);
  const { text, embedding, metadata } = await analyzeContent(newContent);
  const after = await updateContentById(
    before.id,
    text,
    embedding,
    { ...before.metadata, ...metadata, type: before.metadata.type },
    cfg.openrouter.embeddingModel,
  );
  return { before, after };
}

export function formatConfirmation(result: CaptureResult): string {
  const { thought, elapsed_ms } = result;
  const m = thought.metadata;

  const lines = [
    `✓ Captured in ${elapsed_ms}ms`,
    `  type:    ${m.type}`,
    `  topics:  ${m.topics.length ? m.topics.join(', ') : '(none)'}`,
    `  people:  ${m.mentions.length ? m.mentions.join(', ') : '(none)'}`,
  ];

  if (m.action_items.length) {
    lines.push(`  actions: ${m.action_items.join(' · ')}`);
  }

  return lines.join('\n');
}

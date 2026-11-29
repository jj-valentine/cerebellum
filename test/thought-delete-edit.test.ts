// Integration test for delete/edit against the sandbox table (thoughts_test).
// Run with: npm test   (sets CEREBELLUM_ENV=test; calls Supabase and OpenRouter)
// Needs the sandbox objects from schema/test-sandbox.sql. Deletes only the rows it creates,
// so thoughts saved through `memo test` survive.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { cfg } from '../src/config.js';
import { getThoughtByIdOrPrefix, deleteById, searchByEmbedding } from '../src/db.js';
import { captureThought, editThought } from '../src/capture.js';
import { generateEmbedding } from '../src/embeddings.js';
import type { Thought, ThoughtType } from '../src/types.js';

assert.equal(cfg.env, 'test', 'refusing to run outside CEREBELLUM_ENV=test');
const supabase = createClient(cfg.supabase.url, cfg.supabase.serviceKey);

const created: string[] = [];

async function capture(text: string, source = 'test', type?: ThoughtType): Promise<Thought> {
  const { thought } = await captureThought(text, source, type);
  created.push(thought.id);
  return thought;
}

after(async () => {
  const { error } = await supabase.from('thoughts_test').delete().in('id', created);
  assert.ifError(error);
});

test('resolves a full id, a dashed or uppercase id, and an 8-char prefix', async () => {
  const thought = await capture('Sandbox thought for id lookup');
  for (const form of [thought.id, thought.id.toUpperCase(), thought.id.replace(/-/g, ''), thought.id.slice(0, 8)]) {
    assert.equal((await getThoughtByIdOrPrefix(form)).id, thought.id, form);
  }
});

test('refuses invalid, too-short, unknown and ambiguous ids', async () => {
  await assert.rejects(getThoughtByIdOrPrefix('not-hex!'), /Invalid id/);
  await assert.rejects(getThoughtByIdOrPrefix('abc'), /Invalid id/);
  await assert.rejects(getThoughtByIdOrPrefix('00000000'), /No thought matches/);

  const ids = ['abcd1234-0000-4000-8000-000000000001', 'abcd1234-0000-4000-8000-000000000002'];
  created.push(...ids);
  await supabase.from('thoughts_test').delete().in('id', ids); // leftovers from an interrupted run
  const { error } = await supabase.from('thoughts_test').insert(ids.map(id => ({ id, content: `twin ${id}` })));
  assert.ifError(error);
  await assert.rejects(getThoughtByIdOrPrefix('abcd1234'), /more than one thought/);
  assert.equal((await getThoughtByIdOrPrefix(ids[1])).id, ids[1]);
});

test('edit replaces text, re-embeds, and keeps id, created_at, source and type', async () => {
  const original = await capture('Sandbox axiom: always water the tomatoes at dawn', 'test-src', 'axiom');
  const newText = 'Sandbox axiom: tune the bicycle gears before every long ride';

  const { before: was, after: now } = await editThought(original.id.slice(0, 8), newText);

  assert.equal(was.content, original.content);
  assert.equal(now.content, newText);
  assert.equal(now.id, original.id);
  assert.equal(now.created_at, original.created_at);
  assert.equal(now.source, 'test-src');
  assert.equal(now.metadata.type, 'axiom');

  const [top] = await searchByEmbedding(await generateEmbedding(newText), 1);
  assert.equal(top.id, original.id);
  assert.ok(top.similarity > 0.99, `search should match the new text (similarity ${top.similarity})`);
});

test('delete removes the thought and returns it', async () => {
  const thought = await capture('Sandbox thought to delete');
  const deleted = await deleteById(thought.id);
  assert.equal(deleted.content, 'Sandbox thought to delete');
  await assert.rejects(getThoughtByIdOrPrefix(thought.id), /No thought matches/);
  await assert.rejects(deleteById(thought.id), /No thought with id/);
});

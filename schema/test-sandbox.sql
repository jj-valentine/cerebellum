-- Cerebellum: sandbox objects used when CEREBELLUM_ENV=test
-- (`memo test <command>`, `memo test:reset` and `npm test`).
-- Run once in the Supabase SQL editor, after schema.sql and migrations/.
-- Safe to run multiple times (all statements are idempotent).

-- 1. Sandbox table: same columns, defaults, constraints and indexes as thoughts.
--    (LIKE does not copy foreign keys; the sandbox doesn't need them.)
create table if not exists thoughts_test (like thoughts including all);

-- Service role bypasses RLS, so no policy is needed; this keeps anon keys out.
alter table thoughts_test enable row level security;

-- 2. Sandbox search (used by db.ts searchByEmbedding in test mode)
drop function if exists search_thoughts_test(vector, integer, double precision);

create function search_thoughts_test(
  query_embedding vector(1536),
  match_count     int   default 10,
  threshold       float default 0.7
)
returns table (
  id          uuid,
  content     text,
  metadata    jsonb,
  source      text,
  created_at  timestamptz,
  similarity  float
)
language sql stable
as $$
  select
    id,
    content,
    metadata,
    source,
    created_at,
    1 - (embedding <=> query_embedding) as similarity
  from thoughts_test
  where 1 - (embedding <=> query_embedding) >= threshold
  order by embedding <=> query_embedding
  limit match_count;
$$;

-- 3. Sandbox stats (used by db.ts getStats in test mode)
create or replace function get_stats_test()
returns json
language sql stable
as $$
  select json_build_object(
    'total', (select count(*) from thoughts_test),
    'by_type', coalesce(
      (select json_object_agg(type, cnt)
       from (
         select metadata->>'type' as type, count(*) as cnt
         from thoughts_test
         where metadata->>'type' is not null
         group by 1
       ) t),
      '{}'::json
    ),
    'top_topics', coalesce(
      (select json_agg(row_to_json(t))
       from (
         select topic, count(*)::int as count
         from thoughts_test,
              jsonb_array_elements_text(coalesce(metadata->'topics', '[]'::jsonb)) as topic
         group by 1
         order by count desc
         limit 10
       ) t),
      '[]'::json
    ),
    'top_people', coalesce(
      (select json_agg(row_to_json(p))
       from (
         select person, count(*)::int as count
         from thoughts_test,
              jsonb_array_elements_text(coalesce(metadata->'mentions', '[]'::jsonb)) as person
         group by 1
         order by count desc
         limit 10
       ) p),
      '[]'::json
    )
  );
$$;

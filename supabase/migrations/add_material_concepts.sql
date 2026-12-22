-- Cache the key concepts GraphService extracts from each material.
--
-- Why: "Analyze Connections" ran one Groq call per material, sequentially,
-- on EVERY press — and the concepts of a material whose text hasn't changed are
-- the same every time. A five-material library paid five model calls (plus the
-- retry waits Groq's free tier hands out) to recompute an identical answer. The
-- same run also loaded every material's `parsed_content` — 1.41MB in the live
-- database — to use 6000 characters of each.
--
-- With this column the second and later runs make no model calls and fetch no
-- document text at all: only materials whose `concepts` is NULL are extracted.
--
-- Invalidation is by writing NULL: the parse route clears it whenever it writes
-- new `parsed_content`, which is the only thing concepts are derived from.
--
-- Apply in the Supabase SQL editor (or `supabase db push`).

ALTER TABLE study_materials
  ADD COLUMN IF NOT EXISTS concepts JSONB;

COMMENT ON COLUMN study_materials.concepts IS
  'Cached key concepts (array of lowercase strings) extracted by GraphService. NULL means "not extracted yet" — set to NULL whenever parsed_content changes.';

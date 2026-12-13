/**
 * Initial schema. Runs inside a transaction (see migrate.ts), so per-connection pragmas
 * (foreign_keys, journal_mode) are set by the driver at open time, not here.
 *
 * FTS design: one recipes_fts row per recipe (rowid = recipes.id).
 *  - Any change to a child table (ingredients, steps, margin_notes, recipe_tags, tag names)
 *    updates recipes.updated_at.
 *  - Every UPDATE of recipes rebuilds that recipe's FTS row from scratch.
 * So all index logic lives in one trigger, and updated_at is always accurate.
 */

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;

function touchTriggers(table: string): string {
  return `
CREATE TRIGGER ${table}_touch_ai AFTER INSERT ON ${table} BEGIN
  UPDATE recipes SET updated_at = ${NOW} WHERE id = NEW.recipe_id;
END;
CREATE TRIGGER ${table}_touch_au AFTER UPDATE ON ${table} BEGIN
  UPDATE recipes SET updated_at = ${NOW} WHERE id IN (OLD.recipe_id, NEW.recipe_id);
END;
CREATE TRIGGER ${table}_touch_ad AFTER DELETE ON ${table} BEGIN
  UPDATE recipes SET updated_at = ${NOW} WHERE id = OLD.recipe_id;
END;`;
}

export const migration0001 = `
CREATE TABLE recipes (
  id                 INTEGER PRIMARY KEY,
  uuid               TEXT NOT NULL UNIQUE,
  title              TEXT NOT NULL CHECK (length(trim(title)) > 0),
  source_attribution TEXT,
  servings           TEXT,
  prep_time_minutes  INTEGER CHECK (prep_time_minutes IS NULL OR prep_time_minutes >= 0),
  cook_time_minutes  INTEGER CHECK (cook_time_minutes IS NULL OR cook_time_minutes >= 0),
  status             TEXT NOT NULL DEFAULT 'needs_review'
                       CHECK (status IN ('needs_review', 'verified')),
  created_at         TEXT NOT NULL DEFAULT (${NOW}),
  updated_at         TEXT NOT NULL DEFAULT (${NOW})
);

CREATE TABLE recipe_images (
  id             INTEGER PRIMARY KEY,
  recipe_id      INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  page_index     INTEGER NOT NULL CHECK (page_index >= 0),
  original_path  TEXT NOT NULL,
  processed_path TEXT NOT NULL,
  width          INTEGER NOT NULL CHECK (width > 0),
  height         INTEGER NOT NULL CHECK (height > 0),
  rotation       INTEGER NOT NULL DEFAULT 0 CHECK (rotation IN (0, 90, 180, 270)),
  crop_json      TEXT,
  created_at     TEXT NOT NULL DEFAULT (${NOW}),
  UNIQUE (recipe_id, page_index)
);

CREATE TABLE ingredients (
  id         INTEGER PRIMARY KEY,
  recipe_id  INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL CHECK (position >= 0),
  quantity   TEXT,
  unit       TEXT,
  item       TEXT NOT NULL CHECK (length(trim(item)) > 0),
  notes      TEXT,
  confidence TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
  verified   INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  UNIQUE (recipe_id, position)
);

CREATE TABLE steps (
  id          INTEGER PRIMARY KEY,
  recipe_id   INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  step_order  INTEGER NOT NULL CHECK (step_order >= 1),
  instruction TEXT NOT NULL CHECK (length(trim(instruction)) > 0),
  confidence  TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
  verified    INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  UNIQUE (recipe_id, step_order)
);

CREATE TABLE margin_notes (
  id        INTEGER PRIMARY KEY,
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL CHECK (position >= 0),
  text      TEXT NOT NULL,
  UNIQUE (recipe_id, position)
);

CREATE TABLE uncertain_spans (
  id        INTEGER PRIMARY KEY,
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL CHECK (position >= 0),
  field     TEXT NOT NULL,
  raw_guess TEXT NOT NULL,
  reason    TEXT NOT NULL,
  resolved  INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0, 1)),
  UNIQUE (recipe_id, position)
);

CREATE TABLE tags (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0)
);

CREATE TABLE recipe_tags (
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  tag_id    INTEGER NOT NULL REFERENCES tags(id)    ON DELETE CASCADE,
  PRIMARY KEY (recipe_id, tag_id)
) WITHOUT ROWID;

CREATE TABLE extraction_runs (
  id                     INTEGER PRIMARY KEY,
  recipe_id              INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
  provider_kind          TEXT NOT NULL,
  model                  TEXT NOT NULL,
  started_at             TEXT NOT NULL,
  duration_ms            INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  outcome                TEXT NOT NULL CHECK (outcome IN ('success', 'error')),
  error_kind             TEXT,
  raw_response           TEXT,
  validation_issues_json TEXT,
  CHECK ((outcome = 'success') = (error_kind IS NULL))
);

CREATE TABLE app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE INDEX idx_images_recipe      ON recipe_images(recipe_id);
CREATE INDEX idx_ingredients_recipe ON ingredients(recipe_id);
CREATE INDEX idx_steps_recipe       ON steps(recipe_id);
CREATE INDEX idx_notes_recipe       ON margin_notes(recipe_id);
CREATE INDEX idx_spans_recipe       ON uncertain_spans(recipe_id);
CREATE INDEX idx_recipe_tags_tag    ON recipe_tags(tag_id);
CREATE INDEX idx_recipes_updated    ON recipes(updated_at DESC);
CREATE INDEX idx_runs_recipe        ON extraction_runs(recipe_id);

CREATE VIRTUAL TABLE recipes_fts USING fts5(
  title, ingredients, steps, notes, tags,
  tokenize = 'porter unicode61 remove_diacritics 2',
  prefix   = '2 3'
);

CREATE TRIGGER recipes_fts_ai AFTER INSERT ON recipes BEGIN
  INSERT INTO recipes_fts(rowid, title, ingredients, steps, notes, tags)
  VALUES (NEW.id, NEW.title, '', '', COALESCE(NEW.source_attribution, ''), '');
END;

CREATE TRIGGER recipes_fts_au AFTER UPDATE ON recipes BEGIN
  DELETE FROM recipes_fts WHERE rowid = NEW.id;
  INSERT INTO recipes_fts(rowid, title, ingredients, steps, notes, tags)
  SELECT NEW.id,
         NEW.title,
         COALESCE((SELECT group_concat(
                     COALESCE(quantity, '') || ' ' || COALESCE(unit, '') || ' ' ||
                     item || ' ' || COALESCE(notes, ''), char(10))
                   FROM ingredients WHERE recipe_id = NEW.id), ''),
         COALESCE((SELECT group_concat(instruction, char(10))
                   FROM steps WHERE recipe_id = NEW.id), ''),
         COALESCE(NEW.source_attribution, '') || char(10) ||
         COALESCE((SELECT group_concat(text, char(10))
                   FROM margin_notes WHERE recipe_id = NEW.id), ''),
         COALESCE((SELECT group_concat(t.name, ' ')
                   FROM recipe_tags rt JOIN tags t ON t.id = rt.tag_id
                   WHERE rt.recipe_id = NEW.id), '');
END;

CREATE TRIGGER recipes_fts_ad AFTER DELETE ON recipes BEGIN
  DELETE FROM recipes_fts WHERE rowid = OLD.id;
END;

${touchTriggers('ingredients')}
${touchTriggers('steps')}
${touchTriggers('margin_notes')}
${touchTriggers('recipe_tags')}

CREATE TRIGGER tags_touch_au AFTER UPDATE OF name ON tags BEGIN
  UPDATE recipes SET updated_at = ${NOW}
  WHERE id IN (SELECT recipe_id FROM recipe_tags WHERE tag_id = NEW.id);
END;
`;

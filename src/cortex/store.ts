// The index: one SQLite file that can always be rebuilt from the Markdown files.

import fs from 'node:fs'
import path from 'node:path'
import { SqliteDb } from './sqlite'

export type Db = SqliteDb

/** Bump when the tables or what goes into them change: the index is then rebuilt. Vectors are kept. */
export const SCHEMA_VERSION = 4

export interface IndexConfig {
  /** FTS5 tokenizer. Stemming ("porter …") is a choice the eval decides. */
  tokenizer: string
}

export const DEFAULT_CONFIG: IndexConfig = {
  tokenizer: 'unicode61 remove_diacritics 2',
}

const TABLES = `
create table if not exists meta(key text primary key, value text not null);

create table if not exists notes(
  id integer primary key,
  path text not null unique,
  lpath text not null,
  base text not null,
  title text not null,
  folder text not null,
  aliases text not null default '[]',
  props text not null default '{}',
  type text,
  status text,
  updated text,
  mtime real not null,
  size integer not null,
  hash text not null,
  lines integer not null default 0
);
create index if not exists notes_base on notes(base);
create index if not exists notes_lpath on notes(lpath);

create table if not exists chunks(
  id integer primary key,
  note_id integer not null,
  ord integer not null,
  heading text not null default '',
  line integer not null,
  text text not null,
  thash text not null
);
create index if not exists chunks_note on chunks(note_id);
create index if not exists chunks_thash on chunks(thash);

create table if not exists links(
  src integer not null,
  target text not null,
  heading text,
  embed integer not null default 0,
  line integer not null default 0,
  dst integer
);
create index if not exists links_src on links(src);
create index if not exists links_dst on links(dst);

create table if not exists props(
  note_id integer not null,
  key text not null,
  value text not null
);
create index if not exists props_note on props(note_id);
create index if not exists props_kv on props(key, value);

create table if not exists vectors(
  thash text not null,
  model text not null,
  dim integer not null,
  vec blob not null,
  primary key(thash, model)
) without rowid;
-- Which chunks have a vector for a model, answered from this index alone: the table's own key would
-- read every vector blob (1.5 s on 23k chunks against 60 ms).
create index if not exists vectors_model on vectors(model, thash);
`

function createFts(db: Db, cfg: IndexConfig): void {
  const tok = cfg.tokenizer.replace(/'/g, '')
  // Contentless: the words are indexed, the text itself lives in chunks/notes. One row per chunk
  // (rowid = chunk id) and one row per note (rowid = note id).
  db.exec(`
    create virtual table if not exists fts using fts5(title, aliases, headings, path, body,
      content='', contentless_delete=1, tokenize='${tok}');
    create virtual table if not exists nfts using fts5(title, aliases, headings, path, body,
      content='', contentless_delete=1, tokenize='${tok}');
  `)
}

export function openDb(indexDir: string, cfg: IndexConfig = DEFAULT_CONFIG, rebuild = false, file = 'index.sqlite'): Db {
  fs.mkdirSync(indexDir, { recursive: true })
  const db = new SqliteDb(path.join(indexDir, file))
  db.pragma('busy_timeout = 5000')
  // Deleted text is overwritten, not left in free pages.
  db.pragma('secure_delete = ON')
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('cache_size = -65536')
  db.pragma('temp_store = MEMORY')
  db.exec(TABLES)
  const get = db.prepare('select value from meta where key = ?').pluck()
  const version = Number(get.get('schema') || 0)
  const tokenizer = get.get('tokenizer') as string | undefined
  if (rebuild || version !== SCHEMA_VERSION || tokenizer !== cfg.tokenizer) {
    // Different shape or different word rules: start the derived tables again. Vectors are keyed
    // by the hash of the text they were made from, so they survive and are found again.
    db.exec(`
      drop table if exists fts;
      drop table if exists nfts;
      delete from notes; delete from chunks; delete from links; delete from props;
    `)
    const set = db.prepare('insert into meta(key, value) values (?, ?) on conflict(key) do update set value = excluded.value')
    set.run('schema', String(SCHEMA_VERSION))
    set.run('tokenizer', cfg.tokenizer)
  }
  createFts(db, cfg)
  return db
}

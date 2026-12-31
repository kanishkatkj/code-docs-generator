import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { after, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { tableDiagram } from '../src/documents/diagram.ts';
import { toMarkdown } from '../src/documents/markdown.ts';
import { overview } from '../src/documents/overview.ts';
import type { CodeMap } from '../src/map/index.ts';
import { map, problems } from './helpers.ts';

/** Tables as short text, like "orders: id int, user_id int > users(user_id)". */
const tables = (m: CodeMap) => m.tables!.map((t) => `${t.name}: ${t.columns.map((c) => `${c.name} ${c.type}`.trim()).join(', ')}${t.references.map((r) => ` > ${r.table}(${r.columns.join(', ')})`).join('')}`);
const read = (...files: string[]) => map(Object.fromEntries(files.map((sql, i) => [`db/${i + 1}.sql`, sql])));

const pg = new PGlite();
after(() => pg.close());

/** What a real Postgres has after running the same files. */
async function real(files: string[]): Promise<string[]> {
  await pg.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  for (const f of files) await pg.exec(f);
  const columns = await pg.query<{ t: string; c: string }>(`SELECT table_name t, column_name c FROM information_schema.columns JOIN information_schema.tables USING (table_schema, table_name) WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
  const links = await pg.query<{ t: string; to: string; c: string }>(`SELECT conrelid::regclass::text t, confrelid::regclass::text "to", (SELECT string_agg(attname, ', ' ORDER BY n) FROM unnest(conkey) WITH ORDINALITY k (a, n) JOIN pg_attribute ON attrelid = conrelid AND attnum = a) c FROM pg_constraint WHERE contype = 'f' AND conparentid = 0`);
  return [...columns.rows.map((r) => `${r.t}.${r.c}`), ...links.rows.map((r) => `${r.t.replaceAll('"', '')} > ${r.to.replaceAll('"', '')} by ${r.c}`)].sort();
}
const mine = (m: CodeMap) => m.tables!.flatMap((t) => [...t.columns.map((c) => `${t.name}.${c.name}`), ...t.references.map((r) => `${t.name} > ${r.table} by ${r.columns.join(', ')}`)]).sort();

test("this project's own tables are the same as in a real Postgres", async () => {
  const dir = new URL('../migrations/', import.meta.url);
  const files = await Promise.all((await readdir(dir)).sort().map((f) => readFile(new URL(f, dir), 'utf8')));
  const m = read(...files);
  assert.ok(m.tables!.length >= 8);
  assert.deepEqual(mine(m), await real(files));
});

test('tricky but valid SQL gives the same tables as a real Postgres', async () => {
  const files = [`
    -- CREATE TABLE in_a_comment (a int);
    /* CREATE TABLE nested /* CREATE TABLE deeper (a int); */ (a int); */
    CREATE TABLE users (id int PRIMARY KEY, name varchar(20) NOT NULL DEFAULT 'a, b); CREATE TABLE in_text (a int);', "full name" text, price numeric(10, 2) CHECK (price > (1 + 1)), key text, UNIQUE (name, key));
    create table if not exists users (other int);
    CREATE TABLE IF NOT EXISTS public."Orders" (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, buyer int CONSTRAINT buyer_rule REFERENCES users (id) ON DELETE CASCADE,
      seller int REFERENCES public.users ON DELETE SET NULL, tags text[] DEFAULT ARRAY['x', 'y'], at timestamp(3) with time zone DEFAULT now(), size int DEFAULT (1 + 2),
      "references" int, note character varying(10) COLLATE "C", CONSTRAINT positive CHECK (size > 0)
    );
    CREATE FUNCTION f() RETURNS void AS $body$ BEGIN CREATE TABLE in_function (a int); END; $body$ LANGUAGE plpgsql;
    CREATE TEMP TABLE for_now (a int);
    CREATE VIEW cheap AS SELECT id FROM users;
    CREATE TABLE pairs (a int, b int, PRIMARY KEY (a, b)); CREATE TABLE uses_pairs (x int, y int, FOREIGN KEY (x, y) REFERENCES pairs (a, b));
    CREATE TABLE tree (id int PRIMARY KEY, parent int REFERENCES tree);
    CREATE TABLE gone (id int PRIMARY KEY); CREATE TABLE kept (id int, gone_id int REFERENCES gone (id));
    CREATE TABLE parts (id int, year int) PARTITION BY RANGE (year);`, `
    ALTER TABLE users ADD COLUMN IF NOT EXISTS age int, ADD email text UNIQUE, DROP COLUMN price, ALTER COLUMN name TYPE text USING name::text;
    ALTER TABLE IF EXISTS never_was ADD a int;
    ALTER TABLE ONLY public."Orders" DROP CONSTRAINT buyer_rule, DROP CONSTRAINT IF EXISTS positive, RENAME_ME int;`.replace(', RENAME_ME int', ''), `
    ALTER TABLE users RENAME TO people; ALTER TABLE people RENAME age TO years; ALTER TABLE people RENAME COLUMN email TO mail;
    ALTER TABLE uses_pairs RENAME COLUMN x TO first; ALTER TABLE uses_pairs ADD CONSTRAINT person FOREIGN KEY (y) REFERENCES people (id) NOT VALID;
    ALTER TABLE kept DROP COLUMN gone_id; DROP TABLE IF EXISTS gone, never_was CASCADE;
    ALTER TABLE tree DROP CONSTRAINT tree_parent_fkey; ALTER TABLE tree ADD boss int REFERENCES people;
    CREATE TABLE a$b (é int, _x int);`];
  const m = read(...files);
  const truth = await real(files);
  assert.ok(truth.length > 25);
  assert.deepEqual(mine(m), truth);
  assert.deepEqual(problems(m), []);
  const types = Object.fromEntries(m.tables!.flatMap((t) => t.columns.map((c) => [`${t.name}.${c.name}`, c.type])));
  assert.deepEqual([types['people.name'], types['Orders.at'], types['Orders.note'], types['Orders.tags'], types['Orders.id']], ['text', 'timestamp(3) with time zone', 'character varying(10)', 'text[]', 'bigint']);
});

test('MySQL', () => {
  assert.deepEqual(tables(read(`
    # CREATE TABLE no (a int);
    CREATE TABLE \`users\` (\`id\` int(11) unsigned NOT NULL AUTO_INCREMENT COMMENT 'it\\'s, the id', \`kind\` enum('a','b') CHARACTER SET utf8 DEFAULT 'a', PRIMARY KEY (\`id\`), KEY \`idx\` (\`kind\`)) ENGINE=InnoDB;
    CREATE TABLE \`posts\` (\`id\` int, \`user\` int, FULLTEXT KEY \`t\` (\`id\`), CONSTRAINT \`fk\` FOREIGN KEY (\`user\`) REFERENCES \`users\` (\`id\`));`,
  'ALTER TABLE `posts` ADD COLUMN `title` text AFTER `id`, CHANGE `user` `author` bigint NOT NULL, MODIFY `id` bigint; ALTER TABLE `users` ADD (`a` int, `b` int), DROP KEY `idx`; RENAME TABLE `users` TO `people`;')),
  ['posts: id bigint, author bigint, title text > people(author)', "people: id int(11) unsigned, kind enum('a','b'), a int, b int"]);
  assert.deepEqual(tables(read('CREATE TABLE `a` (`x` int, CONSTRAINT `r` FOREIGN KEY (`x`) REFERENCES `b` (`y`)); ALTER TABLE `a` DROP FOREIGN KEY `r`;')), ['a: x int']);
});

test('a backtick in a comment does not make it MySQL', () => {
  assert.deepEqual(tables(read('-- See (`docs`).\nCREATE TABLE a (key text PRIMARY KEY, index int);')), ['a: key text, index int']);
});

test('SQLite, with a table that is rebuilt, and SQL Server', () => {
  assert.deepEqual(tables(read(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name); CREATE TABLE posts (user_id REFERENCES users(id));
    CREATE TABLE new_users (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO new_users SELECT * FROM users; DROP TABLE users; ALTER TABLE new_users RENAME TO users;`)),
  ['posts: user_id > users(user_id)', 'users: id INTEGER, name TEXT']);
  assert.deepEqual(tables(read('CREATE TABLE [dbo].[Users] ([Id] INT IDENTITY(1,1) NOT NULL, [Full Name] NVARCHAR(50))')), ['Users: Id INT, Full Name NVARCHAR(50)']);
});

test('a backup made by Postgres, with rows and commands for psql', () => {
  assert.deepEqual(tables(read(`\\restrict abc\nCREATE TABLE public.a (id integer NOT NULL);\nCOPY public.a (id) FROM stdin;\n1\tit's; CREATE TABLE no (x int);\n\\.\nCREATE TABLE public.b (id integer);\nALTER TABLE ONLY public.b\n    ADD CONSTRAINT b_fk FOREIGN KEY (id) REFERENCES public.a(id);`)), ['a: id integer', 'b: id integer > a(id)']);
});

test('files are read in the order of their numbers, without tests and undo files', () => {
  const m = map({
    'm/10_c.sql': 'ALTER TABLE a ADD c int;', 'm/2_b.sql': 'ALTER TABLE a ADD b int;\n-- migrate:down\nDROP TABLE a;', 'm/1_a.sql': '\nCREATE TABLE a (\n  x int\n);',
    'm/1_a.down.sql': 'DROP TABLE a;', 'm/3/down.sql': 'DROP TABLE a;', 'test/x.sql': 'CREATE TABLE t (a int);',
  });
  assert.deepEqual(tables(m), ['a: x int, b int, c int']);
  assert.deepEqual([m.tables![0].file, m.tables![0].lines, m.tables![0].columns[2].file], ['m/1_a.sql', [2, 4], 'm/10_c.sql']);
});

test('says what it could not follow, instead of leaving it out quietly', () => {
  const said = (m: CodeMap) => m.problems.filter((p) => p.kind === 'database').map((p) => p.message.split(/[,.]/)[0]);
  assert.deepEqual(said(read('CREATE TABLE a AS SELECT 1;', 'CREATE TABLE a (b int);', 'ALTER TABLE gone ADD x int;', 'CREATE TABLE c (LIKE a, d int);', 'DO $$ BEGIN ALTER TABLE a ADD z int; END $$;')), [
    'The columns of the table "a" come from something else', 'The table "a" is made more than once', 'The table "gone" is changed', 'Some columns of the table "c" are copied from another table', 'Tables are changed inside a block of code in this SQL file',
  ]);
  assert.deepEqual(said(map({ 'a.ts': 'db.run(`CREATE TABLE IF NOT EXISTS log (id int)`);\n// CREATE TABLE no' })), ['The table "log" is made by code']);
  assert.deepEqual(said(map({ 'schema.prisma': 'model User { id Int @id }' })), ['Uses Prisma for its data']);
  assert.deepEqual(said(map({ 'a.ts': `import mongoose from 'mongoose';` })), ['Uses Mongoose for its data']);
});

test('broken SQL never stops the map', () => {
  for (const sql of ['CREATE TABLE', 'CREATE TABLE a', 'CREATE TABLE a (', "CREATE TABLE a (b text DEFAULT 'x", 'CREATE TABLE a (b int REFERENCES', 'CREATE TABLE a (,,);', 'ALTER TABLE', 'ALTER TABLE a RENAME', '/* x', '$$', '"', '[a', ')))', 'CREATE TABLE a (CONSTRAINT', 'DROP TABLE', 'RENAME TABLE', 'ALTER TABLE a ADD', '\\', 'CREATE TABLE a (FOREIGN KEY (', 'COPY a FROM stdin;']) assert.ok(read('CREATE TABLE a (z int);', sql, sql.replace('CREATE TABLE a', 'CREATE TABLE q')).tables, sql);
  const start = performance.now();
  read("'".repeat(300_001), '('.repeat(300_000), 'CREATE TABLE a (x int);'.repeat(20_000), '$a$ $b$ '.repeat(20_000), '/*'.repeat(200_000));
  assert.ok(performance.now() - start < 8000);
});

test('the overview shows tables, and an old map without them still works', () => {
  const m = read('CREATE TABLE users (id int);\nCREATE TABLE orders (user_id int REFERENCES users, shop_id int REFERENCES shops);\nCREATE TABLE alone (id int);');
  const md = toMarkdown(overview({ name: 'x', map: m }));
  for (const part of ['| Database tables | 3 |', 'These are 2 of the 3 tables', '| `alone` | `id` int | Nothing |', '| `orders` | `user_id` int, `shop_id` int | `users` by `user_id`, `shops` by `shop_id` (not in the SQL files) | `db/1.sql:2` |', '| `orders` | `users` |', 'b0["orders<br/>2 columns"]', 'b0 --> b1']) assert.ok(md.includes(part), `${part}\n${md}`);
  assert.ok(!md.includes('["alone'));
  assert.ok(!toMarkdown(overview({ name: 'x', map: { ...m, tables: undefined } })).includes('## Database'));
  const many = read(...Array.from({ length: 30 }, (_, i) => `CREATE TABLE t${i} (id int, up int REFERENCES t${Math.floor(i / 2)});`));
  assert.equal(tableDiagram(many.tables!)!.boxes.length, 20);
});

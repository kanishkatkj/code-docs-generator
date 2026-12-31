import path from 'node:path';
import { toMarkdown } from './documents/markdown.ts';
import { overview } from './documents/overview.ts';
import { mapCode } from './map/index.ts';
import { readFolder } from './read-folder.ts';

const args = process.argv.slice(2);
const folder = args.find((a) => !a.startsWith('--'));
if (!folder) {
  console.error('Usage: npm run map -- <folder> [--json | --overview]');
  process.exit(1);
}
// npm runs this from the server folder, and INIT_CWD is where the person typed the command.
const start = performance.now();
const root = path.resolve(process.env.INIT_CWD ?? '', folder);
const map = mapCode(await readFolder(root));
if (args.includes('--json')) {
  console.log(JSON.stringify(map, null, 1));
} else if (args.includes('--overview')) {
  process.stdout.write(toMarkdown(overview({ name: path.basename(root), map })));
} else {
  const settings = [...new Set(map.settings.map((s) => s.name))].sort();
  console.log(`${map.files.length} files, ${map.symbols.length} symbols, ${map.links.length} links, ${map.calls.length} calls between files (${((performance.now() - start) / 1000).toFixed(1)} s)`);
  console.log(`\nPackages: ${Object.keys(map.packages).join(', ') || 'none'}`);
  console.log(`\nSettings: ${settings.join(', ') || 'none'}`);
  console.log(`\nRoutes: ${map.routes.length}`);
  for (const r of map.routes) {
    const guards = r.guards.map((g) => (g.conditional ? `${g.name}?` : g.name)).join(', ');
    console.log(`  ${r.method.padEnd(8)}${r.path}${r.conditional ? ' (sometimes)' : ''}  ${r.file}:${r.lines[0]}${guards ? `  [${guards}]` : ''}`);
  }
  console.log(`\nCould not work out: ${map.problems.length}`);
  for (const p of map.problems) console.log(`  ${p.file}:${p.lines[0]}  ${p.message}`);
}

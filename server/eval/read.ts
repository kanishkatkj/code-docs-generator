// Reads files of a project with the real AI and prints every statement with its quote, to judge by hand.
// Usage: node --env-file=../.env eval/read.ts <folder> [how many files]
import { chooseAi } from '../src/ai.ts';
import { mapCode } from '../src/map/index.ts';
import { readFolder } from '../src/read-folder.ts';
import { readFile, worthReading } from '../src/reader.ts';

const ai = chooseAi(process.env.AI_MODEL);
if (!ai) throw new Error('Set AI_MODEL to a model file.');
const files = await readFolder(process.argv[2]);
const map = mapCode(files);
const all = [...worthReading([...files].map(([path, content]) => ({ path, content })), map, ai.maxLength)].sort();
// Spread over the whole project, and the same ones every time.
const count = Math.min(Number(process.argv[3] ?? 10), all.length);
const chosen = Array.from({ length: count }, (_, i) => all[Math.floor((i * all.length) / count)]);
const reasons: Record<string, number> = {};
let kept = 0;
for (const file of chosen) {
  const start = Date.now();
  try {
    const { summary, tags, facts, rejected } = await readFile(ai.ask, file, files.get(file)!, map, AbortSignal.timeout(300_000));
    console.log(`\n## ${file} (${((Date.now() - start) / 1000).toFixed(1)} s)\n${summary}\n[${tags.join(', ')}]`);
    for (const f of facts) console.log(`+ ${f.statement}\n    ${f.lines.join('-')}: ${f.quote.replaceAll('\n', '\n    ')}`);
    for (const f of rejected) {
      console.log(`- (${f.reason}) ${f.statement}\n    ${f.quote.replaceAll('\n', '\n    ')}`);
      reasons[f.reason] = (reasons[f.reason] ?? 0) + 1;
    }
    kept += facts.length;
  } catch (err) {
    console.log(`\n## ${file} FAILED: ${err}`);
    reasons.failed = (reasons.failed ?? 0) + 1;
  }
}
console.log(`\n${chosen.length} files, ${kept} facts kept, left out:`, reasons);
process.exit();

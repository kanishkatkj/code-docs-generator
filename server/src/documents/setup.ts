import type { CodeMap } from '../map/types.ts';

type Lines = [number, number];

/** What a project's package.json says about running it. Nothing in here is a guess. */
export interface Setup {
  file: string;
  description?: { text: string; lines: Lines };
  /** The version of Node it asks for, like ">=24". */
  node?: string;
  license?: string;
  scripts: { name: string; command: string; lines: Lines }[];
  /** Needed to run it, without the ones that only help to build it. */
  dependencies: string[];
}

const MAX_SCRIPTS = 40;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const short = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : undefined);

/** Reads the package.json that is closest to the top of the project. */
export function setupOf(files: { path: string; content: string }[]): Setup | undefined {
  const depth = (p: string) => p.split('/').length;
  const [own] = files.filter((f) => /(^|\/)package\.json$/.test(f.path)).sort((a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path));
  if (!own) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(own.content.replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
  if (!isObject(json)) return undefined;
  const lines = own.content.split('\n');
  const lineOf = (key: string, after = 0): Lines => {
    const at = lines.findIndex((l, i) => i >= after && l.includes(`${JSON.stringify(key)}:`));
    return at < 0 ? [1, 1] : [at + 1, at + 1];
  };
  const scripts = isObject(json.scripts) ? json.scripts : {};
  const from = lineOf('scripts')[0] - 1;
  const description = short(json.description, 300);
  const node = isObject(json.engines) ? short(json.engines.node, 40) : undefined;
  const license = short(json.license, 60);
  return {
    file: own.path,
    ...(description && { description: { text: description, lines: lineOf('description') } }),
    ...(node && { node }),
    ...(license && license !== 'UNLICENSED' && { license }),
    // npm writes a test command that only fails into every new project.
    scripts: Object.entries(scripts).flatMap(([name, c]) => {
      const command = short(c, 300);
      return command && /^[\w:.-]{1,60}$/.test(name) && !command.includes('no test specified') ? [{ name, command, lines: lineOf(name, from) }] : [];
    }).slice(0, MAX_SCRIPTS),
    dependencies: isObject(json.dependencies) ? Object.keys(json.dependencies).filter((d) => d.length < 100).sort() : [],
  };
}

/** How to start a command from package.json. Some have a short form. */
export const run = (script: string) => (script === 'start' || script === 'test' ? `npm ${script}` : `npm run ${script}`);

/** The command that starts the program for someone who works on it. */
export function startScript({ scripts }: Setup): string | undefined {
  return ['dev', 'start:dev', 'develop', 'start', 'serve'].find((n) => scripts.some((s) => s.name === n));
}

/** Packages that only make sense together with a program or account outside of the project. */
const SERVICES: [name: string, packages: RegExp][] = [
  ['MongoDB', /^(mongoose|mongodb)$/], ['PostgreSQL', /^(pg|postgres|pg-promise)$/], ['MySQL', /^mysql2?$/], ['Redis', /^(redis|ioredis)$/],
  ['An email server', /^nodemailer$/], ['Mailgun', /^mailgun(\.|-|$)/], ['SendGrid', /^@sendgrid\//], ['Stripe', /^stripe$/], ['Twilio', /^twilio$/],
  ['Amazon Web Services', /^(aws-sdk|@aws-sdk\/.+)$/], ['Firebase', /^firebase(-admin)?$/], ['OpenAI', /^openai$/], ['Anthropic', /^@anthropic-ai\/sdk$/], ['RabbitMQ', /^amqplib$/], ['Elasticsearch', /^@elastic\/elasticsearch$/],
];

/** Services the program talks to, with the package that shows it. Tests don't count. */
export function services(map: CodeMap): { name: string; package: string; files: string[] }[] {
  const tests = new Set(map.files.filter((f) => f.test).map((f) => f.file));
  return SERVICES.flatMap(([name, pattern]) => {
    const found = Object.entries(map.packages).map(([p, files]) => [p, files.filter((f) => !tests.has(f))] as const).find(([p, files]) => pattern.test(p) && files.length);
    return found ? [{ name, package: found[0], files: found[1] }] : [];
  });
}

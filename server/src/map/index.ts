import type ts from 'typescript';
import { Project } from './project.ts';
import { findRoutes } from './routes.ts';
import { findSettings } from './settings.ts';
import { findCalls, findLinks, findSymbols } from './structure.ts';
import { stepFinder } from './steps.ts';
import { findTables } from './tables.ts';
import type { CodeMap, Problem } from './types.ts';

export type * from './types.ts';

/** Ways of building a server whose routes the map can't read yet. */
const OTHER_FRAMEWORKS: Record<string, string> = {
  next: 'Next.js', fastify: 'Fastify', koa: 'Koa', hono: 'Hono', '@nestjs/core': 'NestJS', '@hapi/hapi': 'hapi',
  '@remix-run/node': 'Remix', '@sveltejs/kit': 'SvelteKit', nuxt: 'Nuxt', '@trpc/server': 'tRPC', 'apollo-server': 'Apollo', '@apollo/server': 'Apollo',
};

/** Maps a codebase: its files, what is in them, and how they connect. Reads text only and never runs it. */
export function mapCode(files: Map<string, string>): CodeMap {
  const project = new Project(files);
  const { links, packages } = findLinks(project);
  const { tables, problems: unread } = findTables(files, project, packages);
  const { steps, follow } = stepFinder(project, tables);
  const { routes, problems } = findRoutes(project, follow);
  const { settings, problems: unclear } = findSettings(project);
  return {
    files: project.sources.map((s) => ({ file: project.name(s), lines: s.text.replace(/\n$/, '').split('\n').length, test: project.isTest(s) })),
    symbols: findSymbols(project),
    links,
    packages,
    calls: findCalls(project),
    settings,
    routes,
    tables,
    steps,
    problems: [...syntaxProblems(project), ...frameworkProblems(packages), ...problems, ...unclear, ...unread],
  };
}

function syntaxProblems(project: Project): Problem[] {
  return project.sources.flatMap((s) => {
    const [first] = project.program.getSyntacticDiagnostics(s) as ts.Diagnostic[];
    if (!first) return [];
    const line = s.getLineAndCharacterOfPosition(first.start ?? 0).line + 1;
    return [{ kind: 'syntax', message: 'This file has a syntax error, so parts of it may be missing.', file: project.name(s), lines: [line, line] }];
  });
}

function frameworkProblems(packages: Record<string, string[]>): Problem[] {
  return Object.entries(OTHER_FRAMEWORKS).filter(([name]) => packages[name])
    .map(([name, title]) => ({ kind: 'framework', message: `Uses ${title}. Its routes can't be read yet, only Express ones.`, file: packages[name][0], lines: [1, 1] }));
}

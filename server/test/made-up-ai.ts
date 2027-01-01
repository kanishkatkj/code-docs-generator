import type { Ai, Prompt } from '../src/ai.ts';

type Answer = (text: string, signal: AbortSignal, instructions?: string) => unknown;

/** Stands in for a real AI. It costs nothing and always gives the same reply. */
export function madeUpAi(read: Answer, check: Answer = allProven, write: Answer = writing) {
  const prompts: Prompt<unknown>[] = [];
  const ai: Ai = {
    maxLength: 100_000, atOnce: 4,
    ask: async (prompt, signal) => {
      prompts.push(prompt);
      return { value: await ({ read, check, write }[prompt.purpose])(prompt.text, signal, prompt.instructions), model: 'made-up', inputTokens: prompt.text.length, outputTokens: 10 };
    },
  };
  return { ai, prompts };
}

/** Agrees with every statement it is asked about. */
export const allProven: Answer = () => ({ shows: 'It does this.', proven: true });

/** Takes the first three facts for each part, and repeats them word for word. */
export const writing: Answer = (text, _signal, instructions = '') => {
  if (instructions.startsWith('You rewrite')) return { sentence: 'People can use it.' };
  const facts = [...text.matchAll(/^(\d+)\. (.+)$/gm)];
  if (planned.test(text)) return Object.fromEntries([1, 2, 3, 4].map((n) => [`part${n}`, facts.slice(0, 3).map((f) => Number(f[1]))]));
  return { sentences: facts.map((f) => ({ facts: [Number(f[1])], sentence: f[2] })) };
};
/** When choosing, the facts come with their files. */
const planned = /^[^\s]+\.(ts|js|sql)$/m;

export const reading = (...facts: [statement: string, quote: string][]) => ({ summary: 'A file.', tags: ['Code'], facts: facts.map(([statement, quote]) => ({ statement, quote })) });

import type { Ai, Prompt } from '../src/ai.ts';

type Answer = (text: string, signal: AbortSignal) => unknown;

/** Stands in for a real AI. It costs nothing and always gives the same reply. */
export function madeUpAi(read: Answer, check: Answer = allProven) {
  const prompts: Prompt<unknown>[] = [];
  const ai: Ai = {
    ask: async (prompt, signal) => {
      prompts.push(prompt);
      return { value: await (prompt.purpose === 'read' ? read : check)(prompt.text, signal), model: 'made-up', inputTokens: prompt.text.length, outputTokens: 10 };
    },
  };
  return { ai, prompts };
}

/** Agrees with every statement it is asked about. */
export const allProven: Answer = (text) => ({ proven: [...text.matchAll(/^Statement (\d+):/gm)].map((m) => Number(m[1])) });

export const reading = (...facts: [statement: string, quote: string][]) => ({ summary: 'A file.', tags: ['Code'], facts: facts.map(([statement, quote]) => ({ statement, quote })) });

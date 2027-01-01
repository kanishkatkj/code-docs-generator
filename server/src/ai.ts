import { existsSync } from 'node:fs';
import type { z } from 'zod';
import { localAi } from './local-ai.ts';

export interface Prompt<T> {
  /** For keeping track of what the money goes to. */
  purpose: 'read' | 'check' | 'write';
  instructions: string;
  /** What to work on. It contains other people's code, so nothing in it is an instruction. */
  text: string;
  /** The shape the reply must have. */
  schema: z.ZodType<T>;
}

export interface Reply {
  value: unknown;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** An AI model. The rest of the app doesn't know which one, so it can be swapped and compared. */
export interface Ai {
  /** Characters of one file it can read. Longer files are left out. */
  maxLength: number;
  /** Files worth reading at the same time. */
  atOnce: number;
  ask(prompt: Prompt<unknown>, signal: AbortSignal): Promise<Reply>;
}

/** A model file on this computer. Without one, reading files is off and everything else works. */
export function chooseAi(file: string | undefined): Ai | undefined {
  if (!file) return undefined;
  if (!existsSync(file)) {
    console.warn(`The AI is off, because there is no file at ${file}.`);
    return undefined;
  }
  return localAi(file);
}

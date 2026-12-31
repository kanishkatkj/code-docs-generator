import type { z } from 'zod';

export interface Prompt<T> {
  /** For keeping track of what the money goes to. */
  purpose: 'read' | 'check';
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
  ask(prompt: Prompt<unknown>, signal: AbortSignal): Promise<Reply>;
}

/** No model is chosen yet, so reading files is off. */
export const chooseAi = (): Ai | undefined => undefined;

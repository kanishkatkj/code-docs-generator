import path from 'node:path';
import { z } from 'zod';
import type { Ai } from './ai.ts';

/** Instructions, code and reply must all fit in this many tokens. More needs more memory on the graphics card. */
const CONTEXT = 16_384;
const MAX_REPLY = 3_000;

/** Runs a downloaded model on this computer, on the graphics card if it has one. Free, and the code never leaves the computer. */
export function localAi(file: string): Ai {
  let loading: ReturnType<typeof load> | undefined;
  async function load() {
    const { getLlama, LlamaChatSession, QwenChatWrapper } = await import('node-llama-cpp');
    // Only ready-made versions, so nothing is downloaded or compiled while the app runs.
    const llama = await getLlama({ logLevel: 'error' as never, build: 'never' });
    if (!llama.gpu) console.warn('No usable graphics card was found, so the AI will be very slow.');
    const model = await llama.loadModel({ modelPath: file });
    const sequence = (await model.createContext({ contextSize: CONTEXT })).getSequence();
    // Skips the model's long "thinking" text.
    const chatWrapper = new QwenChatWrapper({ thoughts: 'discourage' });
    return { llama, sequence, newChat: (systemPrompt: string) => new LlamaChatSession({ contextSequence: sequence, systemPrompt, chatWrapper, autoDisposeSequence: false }) };
  }
  const ready = () => (loading ??= load().catch((err) => { loading = undefined; throw err; }));

  // The model answers one question at a time, so the others wait in line.
  let line: Promise<unknown> = Promise.resolve();
  return {
    maxLength: 40_000,
    atOnce: 1,
    ask(prompt, signal) {
      const reply = line.then(async () => {
        signal.throwIfAborted();
        const { llama, sequence, newChat } = await ready();
        // The model can only write text that fits this shape.
        const grammar = await llama.createGrammarForJsonSchema(z.toJSONSchema(prompt.schema, { io: 'input' }) as never);
        const before = sequence.tokenMeter.getState();
        const chat = newChat(prompt.instructions);
        try {
          const text = await chat.prompt(prompt.text, { maxTokens: MAX_REPLY, signal, temperature: 0, grammar });
          const used = sequence.tokenMeter.diff(before);
          return { value: JSON.parse(text) as unknown, model: path.basename(file), inputTokens: used.usedInputTokens, outputTokens: used.usedOutputTokens };
        } finally {
          chat.dispose();
        }
      });
      line = reply.catch(() => {});
      return reply;
    },
  };
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseAi } from '../src/ai.ts';

test('without a model file the AI is off, and nothing breaks', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(chooseAi(undefined), undefined);
  assert.equal(chooseAi(''), undefined);
  assert.equal(chooseAi('no/such/model.gguf'), undefined);
  assert.equal(warn.mock.callCount(), 1);
});

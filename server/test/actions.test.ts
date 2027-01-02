import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actions } from '../src/actions.ts';

const texts = (...requests: string[][]) => actions(requests).map((a) => a.text);

test('says what people can do from the addresses of a program', () => {
  assert.deepEqual(texts(['GET /api/notes', 'POST /api/notes', 'PUT /api/notes/:id', 'DELETE /api/notes/:id']), ['People can see, add, change and delete notes.']);
  assert.deepEqual(texts(['GET /v1/articles/:slug/comments', 'POST /v1/articles/:slug/comments']), ['People can see and add comments for articles.']);
  assert.deepEqual(texts(['PATCH /api/stickyNotes/:id']), ['People can change sticky notes.']);
  assert.deepEqual(texts(['GET /sources', 'POST /sources/files', 'POST /sources/notes', 'DELETE /sources/:id']), ['People can see and delete sources, and add files and notes.']);
});

test('tells things together that people can do the same with, and keeps their sources', () => {
  assert.deepEqual(actions([['GET /quizzes', 'GET /users/:id'], ['GET /tags'], ['POST /orders']]), [
    { text: 'People can see quizzes, users and tags.', from: [0, 1] },
    { text: 'People can add orders.', from: [2] },
  ]);
  assert.deepEqual(texts(['GET /tags', 'GET /articles/:id/comments', 'GET /users', 'POST /notes', 'GET /notes']), ['People can see and add notes.', 'People can see tags, users and comments for articles.']);
});

test("says nothing about requests whose meaning isn't clear", () => {
  assert.deepEqual(texts(['POST /auth/login', 'GET /status', 'POST /search', 'GET /', 'POST /articles/:id/favorite', 'GET /articles/feed', 'POST /categories/move', 'POST /notes/:id', 'GET /a/:b/:c']), []);
});

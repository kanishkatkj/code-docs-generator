# knowledge-assistant: overview

Made from the code itself, version `1942cd1`, without AI.

## At a glance

| What | How many |
| --- | --- |
| Code files | 100, 19 of them tests |
| Lines of code | 11,759 |
| Routes | 56 |
| Settings | 17 |
| Packages | 24 |

## How it fits together

Each arrow goes from a folder to one that it uses, with the number of connections between their files if there is more than one. Tests and connections that only share types are left out.

```mermaid
flowchart TD
  accTitle: How the folders use each other
  b0["server<br/>2 files"]
  b1["server/eval<br/>15 files"]
  b2["server/src<br/>38 files"]
  b3["web<br/>1 file"]
  b4["web/src<br/>25 files"]
  b0 --> b2
  b1 -->|34| b2
```

<details>
<summary>All connections as text</summary>

| From | Uses |
| --- | --- |
| `server` | `server/src` |
| `server/eval` | `server/src` (34) |

</details>

These are the 14 files with the most connections. Each arrow goes from a file to one that it uses. Tests and connections that only share types are left out. To keep it readable, 10 arrows are left out where other arrows already lead the same way. The list below has all of them.

```mermaid
flowchart TD
  accTitle: How the most connected files use each other
  b0["compare.ts<br/>server/eval"]
  b1["corpus.ts<br/>server/eval"]
  b2["answer.ts<br/>server/src"]
  b3["app.ts<br/>server/src"]
  b4["auth.ts<br/>server/src"]
  b5["embed.ts<br/>server/src"]
  b6["extract.ts<br/>server/src"]
  b7["index.ts<br/>server/src"]
  b8["llm.ts<br/>server/src"]
  b9["log.ts<br/>server/src"]
  b10["search.ts<br/>server/src"]
  b11["syllabus.ts<br/>server/src"]
  b12["App.tsx<br/>web/src"]
  b13["api.ts<br/>web/src"]
  b0 --> b1
  b0 --> b8
  b1 --> b5
  b2 --> b11
  b3 --> b11
  b4 --> b9
  b6 --> b9
  b7 --> b3
  b7 --> b8
  b8 --> b9
  b10 --> b5
  b10 --> b6
  b11 --> b4
  b11 --> b10
  b12 --> b13
```

<details>
<summary>All connections as text</summary>

| From | Uses |
| --- | --- |
| [`server/eval/compare.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/eval/compare.ts) | [`server/eval/corpus.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/eval/corpus.ts), [`server/src/embed.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/embed.ts), [`server/src/llm.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/llm.ts) |
| [`server/eval/corpus.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/eval/corpus.ts) | [`server/src/embed.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/embed.ts) |
| [`server/src/answer.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/answer.ts) | [`server/src/embed.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/embed.ts), [`server/src/search.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/search.ts), [`server/src/syllabus.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/syllabus.ts) |
| [`server/src/app.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/app.ts) | [`server/src/auth.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts), [`server/src/log.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/log.ts), [`server/src/search.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/search.ts), [`server/src/syllabus.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/syllabus.ts) |
| [`server/src/auth.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts) | [`server/src/log.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/log.ts) |
| [`server/src/extract.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/extract.ts) | [`server/src/log.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/log.ts) |
| [`server/src/index.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts) | [`server/src/app.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/app.ts), [`server/src/embed.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/embed.ts), [`server/src/llm.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/llm.ts), [`server/src/log.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/log.ts) |
| [`server/src/llm.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/llm.ts) | [`server/src/log.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/log.ts) |
| [`server/src/search.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/search.ts) | [`server/src/embed.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/embed.ts), [`server/src/extract.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/extract.ts) |
| [`server/src/syllabus.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/syllabus.ts) | [`server/src/auth.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts), [`server/src/extract.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/extract.ts), [`server/src/log.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/log.ts), [`server/src/search.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/search.ts) |
| [`web/src/App.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/App.tsx) | [`web/src/api.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/api.ts) |

</details>

## Most used files

Good places to start reading, because much of the other code depends on them.

| File | Used by | Lines | What others can use from it |
| --- | --- | --- | --- |
| [`server/src/llm.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/llm.ts) | 27 files | 89 | `Prompt`, `Llm`, `CONTEXT_TOKENS`, `localLlm` |
| [`server/src/db.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/db.ts) | 24 files | 81 | `Queries`, `Db`, `openDb`, `migrate` |
| [`server/src/embed.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/embed.ts) | 17 files | 47 | `Embedder`, `localEmbedder`, `toVector` |
| [`web/src/api.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/api.ts) | 17 files | 287 | `User`, `Source`, `Category`, `SearchResult`, `FoundSticky` and 21 more |
| [`server/src/extract.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/extract.ts) | 13 files | 133 | `Page`, `UnreadableError`, `MAX_PAGES`, `NEEDS_HANDWRITING`, `cleanText` and 1 more |
| [`server/src/storage.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/storage.ts) | 13 files | 75 | `Range`, `Storage`, `diskStorage`, `S3Options`, `s3Storage` |
| [`server/src/log.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/log.ts) | 12 files | 4 | `logError` |
| [`server/src/answer.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/answer.ts) | 7 files | 422 | `Citation`, `Exchange`, `Progress`, `AskError`, `answerQuestion` and 4 more |
| [`server/src/chunk.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/chunk.ts) | 7 files | 74 | `Chunk`, `estimateTokens`, `splitPages` |
| [`server/src/compare.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/compare.ts) | 7 files | 289 | `Claim`, `findClaims`, `Relation`, `judge`, `MIN_SIMILARITY` and 3 more |

## Routes

Every request first passes through `unnamed function`, `sameOriginOnly`, `express.json`.

| Method | Path | Then passes through | Code |
| --- | --- | --- | --- |
| GET | `/api/health` | Nothing else | [`server/src/app.ts:87`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/app.ts#L87-L90) |
| POST | `/api/auth/signup` | `limiter` | [`server/src/auth.ts:99`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts#L99-L112) |
| POST | `/api/auth/login` | `limiter` | [`server/src/auth.ts:114`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts#L114-L127) |
| POST | `/api/auth/logout` | Nothing else | [`server/src/auth.ts:129`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts#L129-L139) |
| GET | `/api/auth/options` | Nothing else | [`server/src/auth.ts:142`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts#L142-L144) |
| GET | `/api/auth/me` | `requireUser` | [`server/src/auth.ts:146`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts#L146-L148) |
| POST | `/api/auth/demo` | `limiter` | [`server/src/auth.ts:150`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts#L150-L166) |
| GET | `/api/auth/account` | `requireUser` | [`server/src/auth.ts:168`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts#L168-L171) |
| POST | `/api/auth/delete-account` | `limiter`, `requireUser` | [`server/src/auth.ts:174`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts#L174-L186) |
| POST | `/api/auth/forgot` | `limiter` | [`server/src/auth.ts:193`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts#L193-L200) |
| POST | `/api/auth/reset` | `limiter` | [`server/src/auth.ts:221`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts#L221-L237) |
| GET | `/api/sources/:source/stickies` | `requireUser`, `ownPdfOnly` | [`server/src/stickies.ts:77`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/stickies.ts#L77-L80) |
| POST | `/api/sources/:source/stickies` | `requireUser`, `ownPdfOnly` | [`server/src/stickies.ts:82`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/stickies.ts#L82-L89) |
| PUT | `/api/sources/:source/stickies/:id` | `requireUser`, `ownPdfOnly` | [`server/src/stickies.ts:91`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/stickies.ts#L91-L99) |
| DELETE | `/api/sources/:source/stickies/:id` | `requireUser`, `ownPdfOnly` | [`server/src/stickies.ts:101`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/stickies.ts#L101-L104) |
| GET | `/api/sources` | `requireUser` | [`server/src/sources.ts:90`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/sources.ts#L90-L96) |
| POST | `/api/sources/notes` | `requireUser` | [`server/src/sources.ts:98`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/sources.ts#L98-L107) |
| POST | `/api/sources/files` | `requireUser`, `notTooBig`, `upload.array` | [`server/src/sources.ts:110`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/sources.ts#L110-L136) |
| GET | `/api/sources/:id` | `requireUser` | [`server/src/sources.ts:176`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/sources.ts#L176-L183) |
| PUT | `/api/sources/:id` | `requireUser` | [`server/src/sources.ts:185`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/sources.ts#L185-L200) |
| POST | `/api/sources/:id/retry` | `requireUser` | [`server/src/sources.ts:202`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/sources.ts#L202-L211) |
| GET | `/api/sources/:id/file` | `requireUser` | [`server/src/sources.ts:213`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/sources.ts#L213-L235) |
| DELETE | `/api/sources/:id` | `requireUser` | [`server/src/sources.ts:237`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/sources.ts#L237-L241) |
| POST | `/api/search` | `requireUser` | [`server/src/search.ts:112`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/search.ts#L112-L117) |
| GET | `/api/conversations` | `requireUser` | [`server/src/ask.ts:32`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/ask.ts#L32-L42) |
| GET | `/api/conversations/:id` | `requireUser` | [`server/src/ask.ts:54`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/ask.ts#L54-L59) |
| PUT | `/api/conversations/:id` | `requireUser` | [`server/src/ask.ts:61`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/ask.ts#L61-L68) |
| DELETE | `/api/conversations/:id` | `requireUser` | [`server/src/ask.ts:70`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/ask.ts#L70-L75) |
| POST | `/api/conversations` | `requireUser`, `limiter` | [`server/src/ask.ts:78`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/ask.ts#L78-L118) |
| GET | `/api/categories` | `requireUser` | [`server/src/categories.ts:29`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/categories.ts#L29-L34) |
| POST | `/api/categories` | `requireUser` | [`server/src/categories.ts:36`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/categories.ts#L36-L44) |
| PUT | `/api/categories/:id` | `requireUser` | [`server/src/categories.ts:46`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/categories.ts#L46-L58) |
| DELETE | `/api/categories/:id` | `requireUser` | [`server/src/categories.ts:61`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/categories.ts#L61-L64) |
| POST | `/api/categories/move` | `requireUser` | [`server/src/categories.ts:67`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/categories.ts#L67-L76) |
| POST | `/api/categories/organise` | `requireUser`, `limiter` | [`server/src/categories.ts:87`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/categories.ts#L87-L131) |
| POST | `/api/categories/keep` | `requireUser` | [`server/src/categories.ts:133`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/categories.ts#L133-L136) |
| POST | `/api/categories/go-back` | `requireUser` | [`server/src/categories.ts:138`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/categories.ts#L138-L159) |
| GET | `/api/comparisons` | `requireUser` | [`server/src/compare.ts:262`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/compare.ts#L262-L279) |
| POST | `/api/comparisons/:id/hide` | `requireUser` | [`server/src/compare.ts:281`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/compare.ts#L281-L286) |
| GET | `/api/quizzes` | `requireUser` | [`server/src/quizzes.ts:82`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/quizzes.ts#L82-L104) |
| GET | `/api/quizzes/:id` | `requireUser` | [`server/src/quizzes.ts:138`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/quizzes.ts#L138-L146) |
| POST | `/api/quizzes/:id/start` | `requireUser` | [`server/src/quizzes.ts:148`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/quizzes.ts#L148-L151) |
| POST | `/api/quizzes/:id/finish` | `requireUser` | [`server/src/quizzes.ts:153`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/quizzes.ts#L153-L160) |
| DELETE | `/api/quizzes/:id` | `requireUser` | [`server/src/quizzes.ts:162`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/quizzes.ts#L162-L165) |
| POST | `/api/quizzes/:id/answers` | `requireUser` | [`server/src/quizzes.ts:167`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/quizzes.ts#L167-L207) |
| POST | `/api/quizzes/questions/:id/remove` | `requireUser` | [`server/src/quizzes.ts:210`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/quizzes.ts#L210-L213) |
| POST | `/api/quizzes` | `requireUser`, `limiter` | [`server/src/quizzes.ts:225`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/quizzes.ts#L225-L297) |
| GET | `/api/syllabuses` | `requireUser` | [`server/src/syllabus.ts:44`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/syllabus.ts#L44-L46) |
| GET | `/api/syllabuses/:id` | `requireUser` | [`server/src/syllabus.ts:48`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/syllabus.ts#L48-L52) |
| DELETE | `/api/syllabuses/:id` | `requireUser` | [`server/src/syllabus.ts:54`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/syllabus.ts#L54-L57) |
| POST | `/api/syllabuses/:id/topics` | `requireUser` | [`server/src/syllabus.ts:59`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/syllabus.ts#L59-L73) |
| DELETE | `/api/syllabuses/:id/topics/:topic` | `requireUser` | [`server/src/syllabus.ts:75`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/syllabus.ts#L75-L83) |
| POST | `/api/syllabuses` | `requireUser`, `limiter` | [`server/src/syllabus.ts:125`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/syllabus.ts#L125-L155) |
| POST | `/api/syllabuses/:id/check` | `requireUser`, `limiter` | [`server/src/syllabus.ts:158`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/syllabus.ts#L158-L164) |
| GET | `/api/insights` | `requireUser` | [`server/src/insights.ts:14`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/insights.ts#L14-L20) |
| POST | `/api/insights/gaps/:id/dismiss` | `requireUser` | [`server/src/insights.ts:22`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/insights.ts#L22-L32) |

## Settings

Names only. Their values are not part of this document.

| Setting | Read in |
| --- | --- |
| `API_PORT` | [`server/src/index.ts:58`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L58) |
| `APP_URL` | [`server/src/index.ts:60`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L60) |
| `ASK_DAILY_LIMIT` | [`server/src/index.ts:59`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L59) |
| `DATABASE_URL` | [`server/src/index.ts:26`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L26) |
| `DEMO` | [`server/src/index.ts:39`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L39) |
| `LLM_FILE` | [`server/eval/answers.ts:13`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/eval/answers.ts#L13), [`server/eval/compare.ts:19`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/eval/compare.ts#L19), [`server/eval/pick.ts:6`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/eval/pick.ts#L6) and 6 more |
| `MAIL_FROM` | [`server/src/index.ts:46`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L46) |
| `MODEL_DIR` | [`server/get-handwriting.ts:6`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/get-handwriting.ts#L6), [`server/src/index.ts:49`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L49) |
| `NODE_ENV` | [`server/src/index.ts:16`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L16) |
| `PORT` | [`server/src/index.ts:58`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L58) |
| `S3_ACCESS_KEY_ID` | [`server/src/index.ts:33`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L33) |
| `S3_BUCKET` | [`server/src/index.ts:28`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L28), [`server/src/index.ts:30`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L30) |
| `S3_ENDPOINT` | [`server/src/index.ts:32`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L32) |
| `S3_REGION` | [`server/src/index.ts:31`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L31) |
| `S3_SECRET_ACCESS_KEY` | [`server/src/index.ts:34`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L34) |
| `SMTP_URL` | [`server/src/index.ts:46`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L46) |
| `STORAGE_LIMIT_MB` | [`server/src/index.ts:48`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/index.ts#L48) |

## Packages

Code from others that this project uses.

| Package | Used in |
| --- | --- |
| `@aws-sdk/client-s3` | [`server/src/storage.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/storage.ts) |
| `@electric-sql/pglite` | [`server/src/db.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/db.ts) |
| `@electric-sql/pglite-pgvector` | [`server/src/db.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/db.ts) |
| `@fontsource-variable/bricolage-grotesque` | [`web/src/main.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/main.tsx) |
| `@fontsource-variable/figtree` | [`web/src/main.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/main.tsx) |
| `@huggingface/transformers` | [`server/src/embed.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/embed.ts), [`server/src/handwriting-model.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/handwriting-model.ts), [`server/src/handwriting-worker.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/handwriting-worker.ts) |
| `@napi-rs/canvas` | [`server/eval/scan.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/eval/scan.ts), [`server/src/extract.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/extract.ts), [`server/src/ocr.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/ocr.ts) and 1 more |
| `@vitejs/plugin-react` | [`web/vite.config.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/vite.config.ts) |
| `express` | [`server/src/app.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/app.ts), [`server/src/ask.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/ask.ts), [`server/src/auth.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts) and 8 more |
| `express-rate-limit` | [`server/src/ask.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/ask.ts), [`server/src/auth.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/auth.ts), [`server/src/categories.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/categories.ts) and 2 more |
| `fflate` | [`server/src/docx.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/docx.ts), [`server/test/uploads.test.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/test/uploads.test.ts) |
| `multer` | [`server/src/app.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/app.ts), [`server/src/sources.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/sources.ts) |
| `node-llama-cpp` | [`server/src/llm.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/llm.ts) |
| `nodemailer` | [`server/src/mail.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/mail.ts) |
| `pdfjs-dist` | [`web/src/PdfReader.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/PdfReader.tsx) |
| `pg` | [`server/src/db.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/db.ts) |
| `react` | [`web/src/AccountPage.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/AccountPage.tsx), [`web/src/App.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/App.tsx), [`web/src/AskPage.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/AskPage.tsx) and 19 more |
| `react-dom` | [`web/src/PdfReader.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/PdfReader.tsx), [`web/src/main.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/main.tsx) |
| `react-router-dom` | [`web/src/App.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/App.tsx), [`web/src/AskPage.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/AskPage.tsx), [`web/src/AuthPage.tsx`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/src/AuthPage.tsx) and 12 more |
| `sharp` | [`server/src/pictures.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/pictures.ts), [`server/test/uploads.test.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/test/uploads.test.ts) |
| `tesseract.js` | [`server/src/ocr.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/ocr.ts) |
| `unpdf` | [`server/src/extract.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/extract.ts) |
| `vite` | [`web/vite.config.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/web/vite.config.ts) |
| `zod` | [`server/src/answer.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/answer.ts), [`server/src/app.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/app.ts), [`server/src/ask.ts`](https://github.com/kanishkatkj/knowledge-assistant/blob/1942cd17be4a8c20eb1f46ed56cff478c301f953/server/src/ask.ts) and 9 more |

## What's missing

This overview shows what can be read from the code without running it. It can't say why something was built this way.

Every route and setting that was noticed could be followed.

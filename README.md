# Code docs generator

[![Tests](https://github.com/kanishkatkj/code-docs-generator/actions/workflows/tests.yml/badge.svg)](https://github.com/kanishkatkj/code-docs-generator/actions/workflows/tests.yml)

When someone leaves a project, or a new person joins, most of what they need to know is somewhere in the code and hard to find. I'm building this to turn a codebase into documents people can use: a README, an architecture overview, reports for different readers, and a handover guide.

The rule I'm building it around: it should never say something about the code that it can't point to.

**This is a work in progress.** The first part is done: you give it a project and get a map of its routes, settings, files and packages. Every entry opens the lines of code behind it. From that map it makes its first document, a project overview with tables and diagrams. Here's the one for my knowledge assistant, [on GitHub](examples/knowledge-assistant.md) and [as a PDF](examples/knowledge-assistant.pdf).

An AI can also describe each file in words, with facts that link to the lines they come from. It's a free model that runs on your own computer, so the code isn't sent to anyone.

From those facts it writes summaries and reports. First it asks who they're for, like a developer, a salesperson, an older person or a child. The facts stay the same, and the words, length and pictures change. There's also a long technical paper, with an abstract, numbered figures and tables, and a list of sources. And it writes the three documents most projects need: a README, an architecture overview and a handover guide.

![The routes of a project, with what each request passes through first](screenshots/routes.jpg)

Click an entry and you see the code, which files use that file, and which files it uses:

![A file opened next to the list, with the lines of one route marked](screenshots/code.jpg)

Every route also has a diagram of what can happen during a request. This is a login:

![A login request passing its checks one by one, then the functions and database tables it can use](screenshots/request.jpg)

The overview shows where most of the code is:

![Bars for the lines of code in each folder and in the 10 longest files](screenshots/sizes.jpg)

How the most connected files use each other:

![A diagram of 14 files, with arrows from each file to the ones it uses](screenshots/diagram.jpg)

And how the database tables are connected:

![A diagram of database tables, with arrows from each table to the ones it points to](screenshots/database.jpg)

The project in the pictures is my [knowledge assistant](https://github.com/kanishkatkj/knowledge-assistant).

## What works now

- Open a ready-made example with one click: my knowledge assistant, with eight documents already written. It works without an AI and without an account
- Add a project from a public GitHub link, a folder on your computer or a ZIP file
- Use it without an account. Then a project is only in your browser, and is deleted after a day
- Or make an account with an email and password, or with GitHub, to keep your projects
- Choose a new password with a link by email if you forgot yours, or delete your account with everything in it
- Get an overview with tables of its routes, settings, packages, most used files and database tables, a chart of where most of the code is, and up to four diagrams. You can download it as a PDF, or as a Markdown file where GitHub shows the diagrams as pictures
- See its routes, and what a request passes through before it gets there, like a login check
- Follow a request step by step: its checks, the function that answers it, and the other functions and tables it can use
- See its settings, packages and files, with the most used files first
- Let an AI describe each file, with facts that were checked against the code
- Get a summary or a report of the whole project, written for the reader you choose. Each sentence has numbers that lead to the lines behind it. It can be saved as a PDF or Markdown file too
- Get a technical paper about the project: abstract, contents, method, structure, every main folder, requests, data, rules, tests, limits and sources, with numbered figures and tables that the text refers to
- Get a README for your project, an architecture overview, and a handover guide for whoever takes over the work
- Change what the AI wrote, sentence by sentence, and go back to its version if you want
- Let the AI write only one part again, and say what you want to read more about. You see the old and the new text, and choose which one stays
- Answer the questions the code can't, like why it was built this way. The answers appear in the documents
- Share one document with a private link. The other person doesn't need an account, and you can switch the link off
- See what the map couldn't work out. It has its own page, because a list that quietly leaves things out is worse than no list

It reads JavaScript and TypeScript. Routes only work for Express. For other frameworks, like Next.js or Fastify, it says that it can't read them.

## How it reads code

It uses the TypeScript compiler to understand the files, but never runs them. To find routes, it follows the code in the order it would run: through functions, loops and files that pass the app along to each other. There's no AI in this part, so the same code always gives the same map.

## The diagrams

A drawing of every connection in a project is unreadable. So there are small ones instead: how the folders use each other, the 14 files with the most connections, up to 20 database tables, and one request at a time. When a diagram gets crowded, an arrow is only left out if other arrows already lead to the same place. The text above it says how many are missing, and a list below has all of them.

I compared the file diagrams of this project and my knowledge assistant with a separate search for imports. All 40 connections were real, and none were missing.

The database tables come from the project's SQL files. They are followed in order, so a column that was added, renamed or deleted later is right too. To check this, I let a real Postgres run the SQL files of my knowledge assistant. It had the same 19 tables, 130 columns and 28 connections. A test does the same for this project's own tables, and for a file full of tricky SQL. MySQL, SQLite and SQL Server files work as well, but I only tested those with short examples.

A request diagram shows what *can* happen, because what really happens depends on the request. To check it, I sent 8 real requests to this app and recorded which functions ran. Of 124, the map had 112. Of the other 12, 10 were the database connection, which the code only knows by its description, one was a setting given to a package, and one was part of an error class. In a second check with 7 requests, it had every database table that was used.

The first try also showed a real mistake: checks added with `router.param`, which look at a part of the address like `:id`, were missing without a warning. They're in the map now.

## How good is the map?

I tried it on three open-source Express apps it had never seen, and compared the result with their code:

| | Routes found, first try | After fixes |
|---|---|---|
| [node-express-boilerplate](https://github.com/hagopj13/node-express-boilerplate) | 15 of 15 | 15 of 15 |
| [node-express-realworld-example-app](https://github.com/gothinkster/node-express-realworld-example-app) | 20 of 20 | 20 of 20 |
| [bulletproof-nodejs](https://github.com/santiq/bulletproof-nodejs) | 0 of 6 | 6 of 6 |
| Together | **35 of 41** | 41 of 41 |

The first column is the honest one, since the fixes were made for these same apps.

The missing routes at least came with a warning. The worst mistake didn't: in one app, a limit on login attempts was left out for 8 routes, and nothing showed that something was wrong. That's fixed now and has its own test.

On my knowledge assistant, the map has the same 56 routes as the running app.

## Checking what an AI says

An AI describes each file and lists facts about it. Every fact needs a quote from the code, and has to pass two checks:

1. The quote must be in the file, character for character. Only the spacing may differ. Normal code does this check, so a made-up quote can't get through. Quotes that are only a comment don't count, because comments can be wrong. An import or the first line of a function doesn't count either, because a name can promise anything.
2. A second AI call sees only one statement and its quote, and decides if the quote really proves it.

Facts that fail are kept apart with the reason, so I can measure how often it happens.

I tried the first version of the first check, which didn't allow other spacing yet, on the code of my knowledge assistant, with quotes I had a script make up. Of 13,782 quotes with a small change, like one wrong letter, it let none through. Of 3,463 real ones it accepted 3,194, all with the right lines. The rest were only comments, or text that appears in several places.

A real quote can still come with a wrong statement. To see how often, I let the AI (Qwen3 4B, a small model) read 16 files of an open-source app that wasn't used for tuning, and compared every fact that passed with the code:

| | Facts |
|---|---|
| Passed both checks | 63 |
| True | **59** |
| Wrong or misleading | 4 |

Of the 59 true ones, 6 said a little more than their lines show. The checks refused 18 others, and some of those were true. One of the 4 mistakes: it said tokens are blacklisted by default, when the line says `default: false`. So the facts are a good start, but open the lines when it matters. The summaries aren't checked at all, and the page says so.

Long files were a problem at first. For the two most important files of one app, where articles and passwords are handled, the AI listed no usable fact at all. It either answered with an empty list or copied the quotes badly. Now a long file is cut between its functions, and the AI sees about 60 lines at a time. If it still finds nothing in real code, it's asked again and has to name at least three facts. The password file went from 0 to 9 facts.

Asking about one statement at a time made a big difference. When the AI got all statements of a file in one list, it mostly accepted or refused all of them together.

## Writing for different readers

The app asks who a summary or report is for: a developer, a recruiter, a salesperson, someone without a technical background, an older person, a child, or someone you describe yourself.

A small model is bad at writing a whole report at once. It took the first facts it saw and glued them together. So the work is split into small steps:

1. A text starts with what people can do, like "People can see, add and delete quizzes". Normal code makes that sentence from the addresses in the map. The AI only helps with an address that doesn't follow the usual pattern, like `/login`. Then it chooses the facts for each part of the text.
2. It retells them for the reader, and has to name the facts behind every sentence. It can only name facts that exist.
3. Another AI call checks each sentence against only those facts.
4. Normal code checks the rest. Every number in a sentence must be in its facts. I added this after "expires after one month" got through, when the code says 60 days. Sentences for people who don't program can't have names from the code or technical words. They get one more try, and are left out if that doesn't help.

The titles are fixed, since nothing could check a made-up one. Tables and diagrams come from the map, not from the AI. A developer gets all of them, a child gets one simple picture, and an older person gets larger text.

To see how well it works, I let it write 9 texts about [bulletproof-nodejs](https://github.com/santiq/bulletproof-nodejs), for every kind of reader, and compared every sentence with the code. I hadn't used that app to tune the writing:

| | Sentences |
|---|---|
| Passed all checks | 106 |
| True | **88** |
| Wrong or misleading | 18 |

That's worse than for the facts about single files, because mistakes add up: a wrong fact can end up in several texts, and plain words are less exact. Some of the 18 came from one guess, that the options of a connection "ensure compatibility and performance". The code doesn't say why they're there. Facts that give reasons like this aren't used anymore. How facts are chosen has changed a lot since then too, and I haven't measured it again on an app that's new to it.

So these texts are a good first draft, and not something to send without reading it. Some sentences are also dull or sit in the wrong part. A bigger model would do better here, and the app is built so the model can be swapped.

## The technical paper

The paper is the long version, for someone technical who doesn't know the project. The AI only writes the sentences that have a number behind them. Everything else comes from normal code: the order, the figures and tables and their numbers, and the sections about method, tests and limits.

Each part is planned on its own, because the AI left the later ones nearly empty when it planned all of them together. The abstract is written last, and only from what the paper already says. A sentence like "the function returns a 404" gets its file added, since a paper talks about many functions.

It also says what it can't know. Why something was built this way, how well it works and what comes next aren't in the code, so the paper shows the author's answers, and lists the rest as open questions instead of making something up. The only plans it shows are the author's own TODO comments, word for word. And it names the files that no checked fact was found for.

To see how true it is, I let it read all of [node-express-boilerplate](https://github.com/hagopj13/node-express-boilerplate) and write the paper, and compared every sentence with the code:

| | Sentences |
|---|---|
| Passed all checks | 84 |
| True | **77** |
| Wrong or misleading | 7 |

It isn't worded the same each time. Two earlier tries on the same app had 61 of 64 and 66 of 75 right. In the second one, three sentences mixed up two plugins. Since then, the text about a folder is written file by file. I made that change after seeing those mistakes, so the 77 of 84 isn't a fully blind test.

Most of the 7 come from a fact that was already wrong. One says that every login address checks the request body, when one of them doesn't. Another says that the log has the visitor's address, which only happens in production. Writing a paper for that app took about 3 minutes, after 8 minutes for reading its 40 files.

## README, architecture and handover

Most of these three comes from normal code, because a wrong command is worse than a dull sentence. The commands are the ones in `package.json`, in the order they're needed. Node's version, the settings, the packages and services like a database come from the project too. The AI only writes what the program and its parts do.

- **README:** what it does, how to start it, settings, commands and addresses. The saved file has no source numbers, and its links lead to the files next to it, so it can go straight into the project.
- **Architecture overview:** how the folders use each other, what each one does, one request step by step, the data, and which outside services it needs.
- **Handover guide:** what to read first, where things are, how to add something with an example from the code, which rules to know, and which files to be careful with. It ends with questions only the author can answer, like who owns an account. They say "Not answered yet" until the author answers them in the app.

I let the AI write all three for the same app as above, and compared its sentences with the code:

| | Sentences |
|---|---|
| Passed all checks | 58 |
| True | **55** |
| Wrong or misleading | 3 |

This isn't a blind test either, because I improved how facts are chosen while looking at this app. One of the 3 says that a token is checked against the user's email, when it's the user's ID. Writing all three took about two and a half minutes.

The file to read first and the files to be careful with are a rule of thumb, from how many files use each other. I haven't tested yet if the guide really helps someone new.

## The ready-made example

Reading a project takes minutes and needs a graphics card, so there's an example to look at right away. It's my knowledge assistant, with the facts and documents the AI wrote about it. I didn't correct them, because an example should show what you really get.

Everyone gets a copy of their own, so they can change, share or delete everything in it. `server/eval/make-example.ts` makes the example file again, and a test checks that every quote and source in it is really in the code.

Making it was useful. The first summary began with "12,000 tokens" and never said that people can add notes, because the AI picked from a long list that started with helper files. That's why normal code writes the start now.

I compared the 174 sentences in its eight documents with the code. 167 were right, and 7 were wrong or not quite right. One says that a line saves the color of sticky notes, when it reads it. Many of the 174 are the same few sentences in different documents, and I improved the writing while looking at this project, so this says how good the example is, not how good the app is with other code.

## Changing a text

An edited sentence could say anything, so it can't keep its proof. Only sentences that are word for word the same keep their numbers. The others have none, and the top of the document says how many there are and that they weren't checked.

Changes are saved next to the AI's text, not over it, so you can always go back. Writing a document again replaces them, and the app warns you first. Answers belong to the project instead, so they stay, and every document that uses them shows the new ones right away. If a change or an answer seems to have a password or key in it, it isn't saved.

## Writing one part again

Asking the AI the same question again gives almost the same answer, so a part that is written again needs other facts. If you say what it should be about, like "sending emails", it gets the facts about that. Otherwise it gets ones the document doesn't have yet. An abstract is the exception: it still only uses what the rest of the paper says. The new sentences go through the same checks as the first time.

If no sentence passes, the old text stays and the page says so. An unrelated text would be worse than none, but a small model seldom admits that nothing fits. So normal code looks for the words first, and when a fact doesn't have all of them, the AI is asked about that one fact alone.

I tried it with six requests on the example. Three worked well or mostly: sending emails, limits for uploads, and comparing sources. Sharing documents rightly found nothing, because that app can't do it. "Sign in" found nothing either, because the facts say "log in". And for a dark mode that doesn't exist, it still wrote one unrelated sentence. That's why you see both texts before you choose.

## Sharing with a link

A link opens one document and nothing else. The server puts the document together and sends only that, so a visitor never gets the code, the other documents, or a sentence that was taken out. If the project came from GitHub, the source numbers lead to the code there. Otherwise they lead to the list of facts at the end.

The link has a long random part that can't be guessed, and search engines are asked not to list it. Anyone who gets the link can read the document, so it's only as private as the people who have it. It always shows the newest version. If you switch it off and on again, you get a new link and the old one stays dead.

## Reading in the background

Files are read in the background by a queue in the database. I stopped the server by force in the middle of 5 files. After a restart, all 5 were finished within 40 seconds, and nothing was saved twice.

## Opening code from strangers

A project can come from anyone, so:

- ZIP files are read in memory and never written to disk. Paths that lead out of the folder are refused, and a small ZIP that unpacks to something huge is stopped, even if it lies about its size.
- Each project is read in its own thread with a time limit. Code made to be slow or to crash the reader only fails its own request.
- Links only ever lead to GitHub.
- Files like `.env` are never opened. Passwords and keys inside other files are replaced by stars before anything is saved. This can miss some, so take real ones out first.
- From a folder, files like `.env` and installed packages aren't even sent. The server only gets their names, so it can say what was left out.
- People only see their own projects.

## Accounts

If you forget your password, you get a link by email. It works once, for an hour, and a new password logs out every other device. The page says the same thing whether or not the email has an account, so nobody can use it to find out who signed up. Only a hash of the link is saved, like for a login.

Deleting an account asks for the password again, in case someone else is at your computer. People who use GitHub have no password here, so they type their name. Projects, code, documents and shared links are deleted right away. The test for this looks up every table in the database, so a new one can't be forgotten.

## Running it

You'll need Node 24 or newer. There's no database to set up, since a small Postgres runs inside the app.

```
npm install
```

```
npm start
```

Then open http://localhost:3001 and add a project. You don't need an account.

It also works without the web page. This prints the map of a folder:

```
npm run map -- path/to/a/project
```

And this saves the overview as a file:

```
npm run -s map -- path/to/a/project --overview > overview.md
```

For the descriptions in words, you need a model file. I use [Qwen3 4B](https://huggingface.co/Qwen/Qwen3-4B-GGUF/blob/main/Qwen3-4B-Q4_K_M.gguf) (2.5 GB). It needs a graphics card with about 6 GB of memory, or a lot of patience. Copy `.env.example` to `.env`, set `AI_MODEL` to where the file is, and start the app again. On my laptop (RTX 4060), a short file takes about 10 seconds, and a long one up to a few minutes.

If you also want the "Continue with GitHub" button, you need a GitHub App. It's free:

1. [Create one](https://github.com/settings/apps/new). For the homepage use `http://localhost:3001`, and for the callback URL `http://localhost:3001/api/auth/github/callback`.
2. Untick "Active" under Webhook, and leave the permissions as they are.
3. Copy `.env.example` to `.env`, and fill in the client ID and a client secret from the app's page.
4. Start the app again.

On your own computer no email service is set up, so the link for a new password appears in the terminal where the app is running. To send real emails, set `SMTP_URL` and `MAIL_FROM` in `.env`. Any email service with SMTP should work. So far I've only tried it with a stand-in mail server in a test.

What you add is saved in the `data` folder on your own computer.

To run the tests: `npm test`. To check types: `npm run typecheck`. GitHub does both on every upload, and builds the web page too. The tests use a stand-in for GitHub, so they don't need the internet.

## What doesn't work yet

- Projects can have up to 500 code files and 2 MB of code.
- Pages that come from a package, like a ready-made dashboard, aren't in the list of routes.
- Database tables are only read from `.sql` files. For Prisma, Mongoose and similar tools, it says that it can't read them.
- A request can't be followed through everything. It stops where the code only describes what it will be given, which is common in projects that use dependency injection.
- The PDF has no letters for some languages, like Chinese or Arabic. It puts a ? in their place and says so.
- Private repos only work as a folder or ZIP.
- The AI is a small model. It can miss important things in a file, and it leaves out files with over 40,000 characters.
- It isn't online yet.

## What's next

1. Putting the app online.
2. After that, following a project as it changes, and noticing when a document stops being true.

## Built with

React and Vite on the front, Node and Express on the back, Postgres for data, TypeScript everywhere.

## Where things are

- `server/src/map`: reading the code. `routes.ts` is the part that follows an Express app, `steps.ts` finds what a request can use, and `tables.ts` follows the SQL files
- `server/src/documents`: the overview and the reports, their charts and diagrams, and turning it into Markdown. `edits.ts` keeps a person's changes apart from checked sentences, and `questions.ts` has the questions for the author
- `server/src/read-zip.ts`, `github.ts`: getting a project in safely
- `server/src/run-map.ts`, `map-worker.ts`: reading each project in its own thread
- `server/src/secrets.ts`: hiding passwords and keys
- `server/src/auth.ts`: accounts, guests, signing in with GitHub, new passwords and deleting an account
- `server/src/mail.ts`: sending emails
- `server/src/projects.ts`, `save.ts`: saving, listing and deleting projects
- `server/src/shared.ts`: what someone with a link gets
- `server/src/quotes.ts`: finding a quote in the code, or saying what's wrong with it
- `server/src/local-ai.ts`: running the AI model. `server/eval/read.ts` prints what it says about a project, to check by hand
- `server/src/reader.ts`: reading a file with an AI and checking its facts
- `server/src/writer.ts`: writing a summary or report for one reader, and checking its sentences. `actions.ts` says what people can do, without an AI, and `rewrite.ts` writes one part again
- `server/src/example.ts`, `server/example.json.gz`: the ready-made example
- `server/src/jobs.ts`: the background queue
- `server/src/db.ts`, `server/migrations`: the database and its tables
- `web/src`: the React app. `layout.ts` places the diagrams, `pdf.ts` turns a document into a PDF in the browser, and `folder.ts` picks the files to send from a folder
- `server/test`, `web/test`: the tests

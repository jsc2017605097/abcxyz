# Exam System MVP

A practical full-stack exam app with:

- Node.js + Express backend
- React + Tailwind frontend
- SQLite database
- Guest login with strict username rules
- Random one-question quiz flow with countdown and instant scoring
- Live leaderboard HUD
- Admin import page for TXT, DOC, DOCX, and PDF question files
- Apache Tika support through HTTP or CLI for document extraction

## Project structure

```text
exam-system/
  client/    React app with quiz UI and admin import page
  server/    Express API, SQLite setup, import parser
  docs/      Import template and rules
```

## Username rule

Usernames are normalized to lowercase and must match this rule:

```text
^[a-z0-9_]{3,16}$
```

That means:

- only lowercase letters
- numbers allowed
- underscore allowed
- no spaces
- 3 to 16 characters

## Question import format

See `docs/import-template.md`.

Example:

```text
Question 1: What is the capital of France?
A) Rome
B) Paris
C) Berlin
D) Madrid
Answer: B
```

## Tika support

TXT files are parsed directly.

For DOC, DOCX, or PDF import, the backend tries these options in order:

1. `TIKA_URL` HTTP endpoint, example `http://localhost:9998`
2. local `tika` CLI command

If neither is available, the admin import endpoint returns a helpful error.

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Run in development

```bash
npm run dev
```

- frontend: `http://localhost:5173`
- backend: `http://localhost:3001`

### 3. Optional Tika configuration

HTTP mode:

```bash
export TIKA_URL=http://localhost:9998
```

CLI mode:

Install Apache Tika CLI so `tika` is available in your shell.

## Production style build

Build the frontend:

```bash
npm run build
```

Start the backend:

```bash
npm run start
```

## Seed data

The backend auto-seeds a few demo questions on first start.

You can also run:

```bash
npm run seed
```

## Main API endpoints

- `POST /api/auth/guest`
- `GET /api/questions/next?userId=...`
- `POST /api/questions/answer`
- `GET /api/leaderboard`
- `POST /api/admin/import`
- `GET /api/admin/questions`

## Notes and limitations

- This is an MVP. Admin access is not protected.
- The quiz currently serves a random question each turn and does not prevent repeats.
- Background music and feedback sounds are generated in the browser with Web Audio, so no external media files are required.
- DOC, DOCX, and PDF import depends on Apache Tika availability.

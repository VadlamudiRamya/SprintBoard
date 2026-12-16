# Sprintboard: agile project management for small teams

Track work as **Project → User Story → Task**, for teams of about 3–10 people.

## Demo video


https://github.com/user-attachments/assets/1418296c-1d42-40b9-9a68-ae836c974a13


## Features

- Accounts with sign-in; per-project **owner** and **member** roles
- Create, edit, delete and archive projects; reorder stories and tasks; move tasks between stories
- Status, priority, story points, assignee and due date
- Home page, project **Overview** dashboard, task comments, search and filters, dark mode
- **Backlog** (hierarchy), **Board** (drag and drop by status), **My work**, **Team**
- **Background jobs** with retries: assignment notifications, due-date reminders, progress reports
- Protection against two people overwriting each other's edits
- REST API with interactive docs at `/api/docs`

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | React 19, React Router, Vite, TypeScript, plain CSS |
| Backend | Node.js, Express 5, TypeScript, Zod |
| Database | SQLite (better-sqlite3) |
| Jobs | Durable queue in SQLite, no extra services |
| Tests | Node test runner + Supertest |

## Setup

Needs **Node.js 22.12 or newer**.

```bash
npm install
npm run seed     # optional demo data
npm run dev      # web: http://localhost:5173   api: http://localhost:4000
```

Demo sign-in: `asha@example.com` / `demo-password-1` (also `ravi@example.com`, `meera@example.com`).
Without seed data, choose "Create an account".

### Production-style run (one server)

```bash
npm run build
REGISTRATION_CODE=pick-a-secret npm start      # http://localhost:4000
```

Set `NODE_ENV=production` behind HTTPS. See [.env.example](.env.example) for all settings.

```bash
docker build -t sprintboard .
docker run -p 4000:4000 -v sprintboard:/data -e REGISTRATION_CODE=pick-a-secret -e COOKIE_SECURE=false sprintboard
```

(`COOKIE_SECURE=false` is only for trying the container over plain HTTP.)

### Hosting a demo

[`render.yaml`](render.yaml) deploys the app to Render from this repository. After deploying, copy the
generated `REGISTRATION_CODE` from the service's environment settings to create accounts. On the free plan
the database is not persistent.

### Tests

```bash
npm test
npm run typecheck
```

### Seeing retries happen

Start with `DEMO_FAIL_REPORTS=true` and request a report. The first attempt fails, is logged, and is retried.

```bash
DEMO_FAIL_REPORTS=true npm run dev                      # macOS / Linux
$env:DEMO_FAIL_REPORTS="true"; npm run dev              # Windows PowerShell
```

## Documentation

- [Architecture and async workflow](docs/ARCHITECTURE.md)
- [API reference](docs/API.md) ([OpenAPI](docs/openapi.json))
- [Database schema](docs/DATABASE.md)
- [Design decisions and tradeoffs](docs/DECISIONS.md)
- [Security](docs/SECURITY.md)

## Project layout

```
server/src
  index.ts, app.ts     startup and middleware
  router.ts            declare a route once: validation + OpenAPI
  routes/              auth, projects, stories and tasks, reports and notifications
  jobs/                queue.ts (retries), handlers.ts, runner.ts
  schema.sql, repo.ts  tables and access-checked queries
server/test            API and queue tests
client/src             pages/, components/, api.ts, hooks.ts
```

## AI usage

I used an AI assistant (Claude) to generate the initial implementation, tests and documentation from the
assignment brief. The work was checked with the automated tests, the type checker and a browser walkthrough.

## What I would build next

1. Sprints, with a burndown chart
2. An activity history, and editing or deleting comments
3. Live updates (server-sent events) in place of polling
4. Email invitations, password reset and email notifications
5. Per-user time zones for due dates and reminders
6. Numbered database migrations, then PostgreSQL if one server is no longer enough
7. Search, filters and pagination
8. Browser end-to-end tests in CI

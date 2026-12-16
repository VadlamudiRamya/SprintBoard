# Architecture

```mermaid
flowchart LR
  B[React app] -->|JSON over HTTP, session cookie| A[Express API]
  A -->|reads and writes| D[(SQLite)]
  A -->|enqueue job in same transaction| D
  W[Worker loop] -->|claim, run, retry| D
```

The worker runs inside the API process by default. It can run separately (`RUN_WORKER=false` plus
`npm run worker`) because jobs are claimed atomically in the database.

## Request path

1. `helmet`, body size limit, origin check, rate limit on auth
2. `router.ts`: session lookup, id and body validation (Zod)
3. Route handler: access check joined on project membership, then a transaction
4. One error handler returns `{ error: { code, message } }`

## Background workflows

| Job | Trigger | Effect |
|---|---|---|
| `task.assigned` | A task is assigned to someone else | Notification to the assignee |
| `task.commented` | Someone comments on your task | Notification to the assignee |
| `reminders.scan` | Scheduled hourly by the worker | "Overdue / due today / due tomorrow" notices, at most one per task per day |
| `report.generate` | `POST /projects/:id/reports` (returns 202) | Builds a progress and workload report; client polls |

### Job lifecycle

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> running: claimed
  running --> succeeded
  running --> pending: error, attempts left (backoff)
  running --> failed: no attempts left
  running --> pending: worker died (stale after 5 min)
```

### Failure handling

| Problem | Handling |
|---|---|
| Handler throws | Its writes roll back. Retry after about 2s, 4s, 8s … (max 5 min, with jitter) |
| Keeps failing | Job is `failed` with `last_error`; a report is marked failed and can be retried from the UI |
| Process crashes mid-job | Job stays `running`, is recovered after 5 minutes, and counts as an attempt |
| Same event queued twice | Unique `dedupe_key` on jobs and notifications |
| Request fails after queuing | The job is in the same transaction, so it rolls back too |
| Data changed while queued | Handlers re-read current state (e.g. task reassigned, so no notice) |

Handlers are synchronous so their writes and the success mark commit together, giving exactly-once
database effects. Sending email or calling another service would break that guarantee: such handlers would
run outside the transaction with at-least-once delivery and an idempotency key.

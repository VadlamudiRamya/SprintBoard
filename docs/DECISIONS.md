# Design decisions and tradeoffs

| Decision | Why | Cost |
|---|---|---|
| SQLite | No setup, transactions, enough for 10 users | One writer at a time; one server |
| Queue in SQLite, not Redis/BullMQ | Nothing extra to run; atomic with the data change | Polling every second; limited throughput; synchronous handlers block the request loop when in-process |
| Hand-written SQL, no ORM | The schema and queries stay visible | Manual row mapping; no typed queries |
| Three fixed levels as three tables | Clear constraints and simple queries | Adding epics or subtasks needs a schema change |
| Tasks have no `project_id` | Project is derived through the story, so they cannot disagree | One extra join |
| Server sessions in a cookie, not JWT | Sign-out really revokes; token not readable by scripts | A database lookup per request |
| `version` column on edits | Stops silent overwrites (409) | Clients must send the version |
| Hard delete with cascade | Simple and predictable | No undo |
| Integer positions, renumbered on move | Easy to read and correct | Rewrites siblings; fine for small lists |
| Story status set by people | A story can be "in review" while all tasks are done | Can drift from task progress |
| Whole hierarchy in one response | One request renders Backlog and Board | Would need pagination for large projects |
| Polling in the UI | Simple and robust | Updates lag up to 15s (5s for notifications) |
| Routes declared once with Zod | Validation and API docs cannot drift | A small custom wrapper to learn |

## Known limitations

- Reminder dates are calculated in UTC.
- Saving a task and moving it to another story in the editor are two requests, not one transaction.
- Reordering is not version-checked; the last move wins.
- The schema is created on startup. There are no migrations yet.

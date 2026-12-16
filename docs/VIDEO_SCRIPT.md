# Screen recording script (about 5 minutes)

Before recording: delete `server/data`, run `npm run seed`, then start with `DEMO_FAIL_REPORTS=true`
(see README) and open http://localhost:5173 with the terminal visible. Speak in your own words.

| Time | Show | Say |
|---|---|---|
| 0:00 | Home page | "This is Sprintboard, an agile project tool for small teams. The frontend is React with TypeScript and Vite. The backend is Node with Express 5. Data is stored in SQLite." |
| 0:30 | Sign in as Asha, projects list | "Users see only projects they belong to, with task progress." |
| 0:50 | Customer Portal: Overview, then Backlog | "The hierarchy is Project, then User Story, then Task." Add a story, add a task under it, reorder with the arrows. |
| 1:40 | Open a task | Set assignee Ravi, a due date and priority, add a comment, move it to another story. "Every edit sends a version number, so two people cannot silently overwrite each other." |
| 2:20 | Board tab | Drag a card to another column; filter by assignee. |
| 2:50 | Reports tab, then terminal | Click Generate report. "The API returns 202 and queues a job." Point at the failed first attempt in the terminal. "The worker retries with exponential backoff and then succeeds." |
| 3:40 | Notifications; sign in as Ravi in a private window | Show the assignment notification. "Reminders for due and overdue tasks are also sent in the background." |
| 4:10 | Team tab, My work | "Owners manage members; members see their own work." |
| 4:30 | /api/docs | "API docs are generated from the same schemas that validate requests." |
| 4:45 | Editor: `schema.sql`, `jobs/queue.ts` | "The job is written in the same transaction as the change, so it cannot be lost. Sessions are HttpOnly cookies and passwords are hashed with scrypt." |
| 5:00 | README "What I would build next" | "Next I would add sprints, comments and live updates." |

To record on Windows: Snipping Tool (Win+Shift+S, then the video option) with the microphone on, or OBS Studio.
Save as `docs/demo.mp4` and keep it under 100 MB (GitHub's limit per file); 1080p or 720p is enough.

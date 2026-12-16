# API reference

Interactive docs: `/api/docs` · Machine readable: [openapi.json](openapi.json). Both are generated from the
same schemas that validate requests, so they cannot drift. Regenerate this file with `npm run docs:openapi`.

## Conventions

- JSON in and out. Base path `/api`.
- Auth is an HttpOnly session cookie set by register/login.
- Errors: `{ "error": { "code": "bad_request", "message": "...", "details": [...] } }`
- Updates (`PATCH`) must send the `version` you read. A stale version returns **409**.
- A project you are not a member of returns **404**, not 403.
- Long work returns **202** with a resource to poll.

## Endpoints

### Auth

| Method | Path | Purpose | Status codes |
|---|---|---|---|
| POST | `/api/auth/register` | Create an account and sign in | 201, 400, 403, 409, 429 |
| POST | `/api/auth/login` | Sign in | 200, 400, 401, 429 |
| POST | `/api/auth/logout` | Sign out and revoke the session | 204 |
| GET | `/api/auth/me` | Current user | 200, 401 |

### Projects

| Method | Path | Purpose | Status codes |
|---|---|---|---|
| GET | `/api/projects` | Projects you belong to, with task progress | 200, 401 |
| POST | `/api/projects` | Create a project (you become owner) | 201, 400, 401 |
| GET | `/api/projects/{projectId}` | Project with its members | 200, 401, 404 |
| PATCH | `/api/projects/{projectId}` | Edit or archive a project (owner) | 200, 400, 401, 403, 404, 409 |
| DELETE | `/api/projects/{projectId}` | Delete a project and everything in it (owner) | 204, 401, 403, 404 |
| GET | `/api/projects/{projectId}/hierarchy` | Full Project → User Story → Task tree | 200, 401, 404 |
| POST | `/api/projects/{projectId}/sprint/complete` | Complete the active sprint, optionally returning unfinished stories to backlog | 200, 400, 401, 404 |
| GET | `/api/search` | Search projects, user stories, and tasks you can access | 200, 400, 401 |
| GET | `/api/projects/{projectId}/activity` | Project activity timeline derived from stories, tasks, comments, and reports | 200, 400, 401, 404 |

### Members

| Method | Path | Purpose | Status codes |
|---|---|---|---|
| POST | `/api/projects/{projectId}/members` | Add a registered user by email (owner) | 201, 400, 401, 403, 404, 409 |
| DELETE | `/api/projects/{projectId}/members/{userId}` | Remove a member (owner) or leave a project; their tasks are unassigned | 204, 400, 401, 403, 404 |

### User stories

| Method | Path | Purpose | Status codes |
|---|---|---|---|
| POST | `/api/projects/{projectId}/stories` | Add a story to a project | 201, 400, 401, 404 |
| GET | `/api/stories/{storyId}` | A story with its tasks | 200, 401, 404 |
| PATCH | `/api/stories/{storyId}` | Edit a story | 200, 400, 401, 404, 409 |
| DELETE | `/api/stories/{storyId}` | Delete a story and its tasks | 204, 401, 404 |
| POST | `/api/stories/{storyId}/move` | Reorder within the backlog | 200, 400, 401, 404 |

### Tasks

| Method | Path | Purpose | Status codes |
|---|---|---|---|
| POST | `/api/stories/{storyId}/tasks` | Add a task to a story | 201, 400, 401, 404 |
| GET | `/api/tasks/{taskId}` | A single task | 200, 401, 404 |
| PATCH | `/api/tasks/{taskId}` | Edit a task, change status or assignee | 200, 400, 401, 404, 409 |
| DELETE | `/api/tasks/{taskId}` | Delete a task | 204, 401, 404 |
| POST | `/api/tasks/{taskId}/move` | Reorder a task or move it to another story in the same project | 200, 400, 401, 404 |
| GET | `/api/me/tasks` | Tasks assigned to you across projects | 200, 400, 401 |

### Comments

| Method | Path | Purpose | Status codes |
|---|---|---|---|
| GET | `/api/tasks/{taskId}/comments` | Comments on a task, oldest first | 200, 400, 401, 404 |
| POST | `/api/tasks/{taskId}/comments` | Comment on a task | 201, 400, 401, 404 |
| PATCH | `/api/comments/{commentId}` | Edit your comment | 200, 400, 401, 403, 404 |
| DELETE | `/api/comments/{commentId}` | Delete a comment (author or project owner) | 204, 401, 403, 404 |

### Reports

| Method | Path | Purpose | Status codes |
|---|---|---|---|
| POST | `/api/projects/{projectId}/reports` | Request a progress report (generated in the background) | 202, 401, 404 |
| GET | `/api/projects/{projectId}/reports` | Project reports (paginated) | 200, 400, 401, 404 |
| GET | `/api/reports/{reportId}` | Poll one report | 200, 401, 404 |
| POST | `/api/reports/{reportId}/retry` | Retry a failed report | 202, 401, 404, 409 |

### Notifications

| Method | Path | Purpose | Status codes |
|---|---|---|---|
| GET | `/api/notifications` | Your notifications (paginated) | 200, 400, 401 |
| POST | `/api/notifications/read-all` | Mark all as read | 204, 401 |

## Example

```bash
# sign in (saves the cookie)
curl -c jar -H 'Content-Type: application/json' \
  -d '{"email":"asha@example.com","password":"demo-password-1"}' http://localhost:4000/api/auth/login

# the whole hierarchy of project 1
curl -b jar http://localhost:4000/api/projects/1/hierarchy

# request a report, then poll it
curl -b jar -X POST http://localhost:4000/api/projects/1/reports
curl -b jar http://localhost:4000/api/reports/1
```

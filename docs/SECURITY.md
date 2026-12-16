# Security notes

## In place

- **Passwords:** scrypt with a random salt, constant-time comparison, minimum 10 characters
- **Sessions:** random 256-bit token in an HttpOnly, SameSite=Strict cookie (Secure in production); only its hash is stored; expiry and server-side sign-out
- **Authorization:** every project, story, task and report lookup is joined to membership; outsiders get 404. Owner-only actions are checked on the server. Assignees must be members
- **Input:** strict Zod schemas reject unknown fields; SQL uses bound parameters; 50 KB body limit
- **XSS:** React escapes output; Content-Security-Policy and other headers from helmet
- **CSRF:** SameSite=Strict plus an Origin check on state-changing requests
- **Abuse:** rate limit on sign-in and registration; user cap; registration code required in production
- **Errors:** unexpected errors are logged on the server and return a generic message
- **Enumeration:** sign-in gives the same message and similar timing for unknown emails

## Not covered yet

- No email verification, password reset or multi-factor sign-in
- Registration and "add member" reveal whether an email is registered (limited by the registration code and project ownership)
- No audit log
- Rate limit counters are in memory, per process
- The database file is not encrypted; protect the disk and backups
- HTTPS must be provided by a reverse proxy or host
- `/api/docs` is public; it describes the API but exposes no data
- Dependencies should be checked regularly with `npm audit`

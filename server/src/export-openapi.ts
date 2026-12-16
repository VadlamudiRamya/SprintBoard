import { writeFileSync } from 'node:fs';
import { createApp } from './app.ts';
import { openDatabase } from './db.ts';

const { openapi } = createApp(openDatabase(':memory:'));
writeFileSync(new URL('../../docs/openapi.json', import.meta.url), JSON.stringify(openapi, null, 2));

const rows = Object.entries(openapi.paths).flatMap(([path, ops]) =>
  Object.entries(ops as Record<string, any>).map(([method, op]) =>
    ({ tag: op.tags[0], line: `| ${method.toUpperCase()} | \`/api${path}\` | ${op.summary} | ${Object.keys(op.responses).join(', ')} |` })));
const tables = [...Map.groupBy(rows, (r) => r.tag)].map(([tag, list]) =>
  `### ${tag}\n\n| Method | Path | Purpose | Status codes |\n|---|---|---|---|\n${list.map((r) => r.line).join('\n')}\n`);

writeFileSync(new URL('../../docs/API.md', import.meta.url), `# API reference

Interactive docs: \`/api/docs\` · Machine readable: [openapi.json](openapi.json). Both are generated from the
same schemas that validate requests, so they cannot drift. Regenerate this file with \`npm run docs:openapi\`.

## Conventions

- JSON in and out. Base path \`/api\`.
- Auth is an HttpOnly session cookie set by register/login.
- Errors: \`{ "error": { "code": "bad_request", "message": "...", "details": [...] } }\`
- Updates (\`PATCH\`) must send the \`version\` you read. A stale version returns **409**.
- A project you are not a member of returns **404**, not 403.
- Long work returns **202** with a resource to poll.

## Endpoints

${tables.join('\n')}
## Example

\`\`\`bash
# sign in (saves the cookie)
curl -c jar -H 'Content-Type: application/json' \\
  -d '{"email":"asha@example.com","password":"demo-password-1"}' http://localhost:4000/api/auth/login

# the whole hierarchy of project 1
curl -b jar http://localhost:4000/api/projects/1/hierarchy

# request a report, then poll it
curl -b jar -X POST http://localhost:4000/api/projects/1/reports
curl -b jar http://localhost:4000/api/reports/1
\`\`\`
`);
console.log('Wrote docs/openapi.json and docs/API.md');

import { createApp } from './app.ts';
import { assertSafeConfig, config } from './config.ts';
import { openDatabase } from './db.ts';
import { startWorker } from './jobs/runner.ts';

assertSafeConfig();
const db = openDatabase(config.databasePath);
const { app } = createApp(db);
const stopWorker = config.runWorkerInProcess ? startWorker(db, config.workerPollMs) : () => {};
const server = app.listen(config.port, () => {
  console.log(`API on http://localhost:${config.port}  (docs at /api/docs)`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopWorker();
    server.close(() => { db.close(); process.exit(0); });
    server.closeAllConnections();
  });
}

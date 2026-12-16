/** Standalone worker: run the API with RUN_WORKER=false and this alongside it. */
import { config } from './config.ts';
import { openDatabase } from './db.ts';
import { startWorker } from './jobs/runner.ts';

const db = openDatabase(config.databasePath);
startWorker(db, config.workerPollMs);
console.log('Worker started');

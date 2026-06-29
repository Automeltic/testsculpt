import { join } from 'path';
import { ConfigManager } from '../config/ConfigManager';
import { getDatabase } from '../db/DatabaseLayer';
import { TestWatcher } from '../watcher/TestWatcher';

export interface WatchOptions {
  schedule?: string;
}

export async function watchCommand(rootPath: string, options: WatchOptions): Promise<void> {
  const config = ConfigManager.load(rootPath);
  if (options.schedule) {
    config.schedule = options.schedule;
  }
  const db = getDatabase(process.env.TESTSCULPT_DB_PATH || join(rootPath, '.testsculpt.sqlite'));
  const watcher = new TestWatcher({
    rootPath,
    config,
    db,
    onRegenerate: (filePath) => console.log(`Regenerated tests for ${filePath}`),
  });
  watcher.start();

  if (config.schedule) {
    const { Scheduler } = require('../scheduler/Scheduler');
    const scheduler = new Scheduler({ rootPath, config, db });
    scheduler.start();
  }

  process.on('SIGINT', () => {
    watcher.stop();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    watcher.stop();
    process.exit(0);
  });
}
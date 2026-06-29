import { join } from 'path';
import { ConfigManager } from '../config/ConfigManager';
import { getDatabase } from '../db/DatabaseLayer';
import { DashboardServer } from '../dashboard/DashboardServer';

export interface DashboardOptions {
  port?: number;
  host?: string;
}

export async function dashboardCommand(rootPath: string, options: DashboardOptions): Promise<void> {
  const config = ConfigManager.load(rootPath);
  const db = getDatabase(process.env.TESTSCULPT_DB_PATH || join(rootPath, '.testsculpt.sqlite'));

  const port = options.port || parseInt(process.env.TESTSCULPT_DASHBOARD_PORT || '4173', 10);
  const host = options.host || process.env.TESTSCULPT_DASHBOARD_HOST || 'localhost';

  const server = new DashboardServer({
    db,
    port,
    host,
    staticDir: join(__dirname, 'web-dist'),
  });
  await server.start();

  process.on('SIGINT', () => {
    server.stop();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    server.stop();
    process.exit(0);
  });
}
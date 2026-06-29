import { TestSculptConfig } from '../config/ConfigManager';
import { generateForProject } from '../cli/GenerateCommand';

export interface SchedulerOptions {
  rootPath: string;
  config: TestSculptConfig;
  db: import('../db/DatabaseLayer').DatabaseLayer;
}

interface CronParts {
  minute: string;
  hour: string;
  dayOfMonth: string;
  month: string;
  dayOfWeek: string;
}

export class Scheduler {
  private opts: SchedulerOptions;
  private timer: NodeJS.Timeout | null = null;

  constructor(opts: SchedulerOptions) {
    this.opts = opts;
  }

  start(): void {
    const cron = this.opts.config.schedule;
    if (!cron) return;

    const intervalMs = this.cronToInterval(cron);
    if (intervalMs <= 0) return;

    this.timer = setInterval(async () => {
      try {
        console.log('[scheduler] Running scheduled regeneration...');
        await generateForProject(this.opts.rootPath, this.opts.config, this.opts.db, false);
      } catch (e) {
        console.error('[scheduler] Regeneration failed:', (e as Error).message);
      }
    }, intervalMs);

    console.log(`Scheduler started with cron expression: ${cron} (every ${Math.round(intervalMs / 60000)} minutes)`);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private parseCron(expr: string): CronParts | null {
    const parts = expr.trim().split(/\s+/);
    if (parts.length !== 5) return null;
    return {
      minute: parts[0],
      hour: parts[1],
      dayOfMonth: parts[2],
      month: parts[3],
      dayOfWeek: parts[4],
    };
  }

  private cronToInterval(expr: string): number {
    const parts = this.parseCron(expr);
    if (!parts) return 0;

    // Simplified: support */N minute patterns and common expressions
    if (parts.minute.startsWith('*/')) {
      const n = parseInt(parts.minute.slice(2), 10);
      if (!isNaN(n) && n > 0) return n * 60 * 1000;
    }
    if (parts.minute === '0' && parts.hour.startsWith('*/')) {
      const n = parseInt(parts.hour.slice(2), 10);
      if (!isNaN(n) && n > 0) return n * 60 * 60 * 1000;
    }
    // Default: treat as hourly
    if (parts.minute === '0') return 60 * 60 * 1000;
    // Numeric minute: run every hour at that minute (approximate as every hour)
    const min = parseInt(parts.minute, 10);
    if (!isNaN(min)) return 60 * 60 * 1000;

    return 0;
  }
}
import express, { Request, Response } from 'express';
import { join } from 'path';
import { existsSync } from 'fs';
import { DatabaseLayer } from '../db/DatabaseLayer';

export interface DashboardOptions {
  db: DatabaseLayer;
  port: number;
  host: string;
  staticDir?: string;
}

export class DashboardServer {
  private opts: DashboardOptions;
  private app: express.Application;
  private server: ReturnType<express.Application['listen']> | null = null;

  constructor(opts: DashboardOptions) {
    this.opts = opts;
    this.app = express();
    this.app.use(express.json());
    this.setupRoutes();
    this.setupStatic();
  }

  private setupRoutes(): void {
    this.app.get('/api/health', (_req: Request, res: Response) => {
      const projects = this.opts.db.listProjects();
      const latest = projects.length > 0 ? this.opts.db.getLatestCoverage(projects[0].id) : null;
      res.json({ status: 'ok', dbConnected: true, lastGeneration: latest?.run_timestamp || null });
    });

    this.app.get('/api/projects', (_req: Request, res: Response) => {
      res.json(this.opts.db.listProjects());
    });

    this.app.get('/api/projects/:id', (req: Request, res: Response) => {
      const id = parseInt(req.params.id, 10);
      const projects = this.opts.db.listProjects();
      const project = projects.find((p) => p.id === id);
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      res.json(project);
    });

    this.app.get('/api/projects/:id/sources', (req: Request, res: Response) => {
      const id = parseInt(req.params.id, 10);
      res.json(this.opts.db.getSourceFiles(id));
    });

    this.app.get('/api/projects/:id/functions', (req: Request, res: Response) => {
      const id = parseInt(req.params.id, 10);
      res.json(this.opts.db.getFunctionsByProject(id));
    });

    this.app.get('/api/projects/:id/test-files', (req: Request, res: Response) => {
      const id = parseInt(req.params.id, 10);
      res.json(this.opts.db.getTestFiles(id));
    });

    this.app.get('/api/projects/:id/test-cases', (req: Request, res: Response) => {
      const id = parseInt(req.params.id, 10);
      res.json(this.opts.db.getAllTestCases(id));
    });

    this.app.get('/api/projects/:id/coverage', (req: Request, res: Response) => {
      const id = parseInt(req.params.id, 10);
      res.json(this.opts.db.getLatestCoverage(id));
    });

    this.app.get('/api/projects/:id/coverage/history', (req: Request, res: Response) => {
      const id = parseInt(req.params.id, 10);
      res.json(this.opts.db.getCoverageHistory(id));
    });

    this.app.post('/api/projects/:id/regenerate', (req: Request, res: Response) => {
      const id = parseInt(req.params.id, 10);
      const projects = this.opts.db.listProjects();
      const project = projects.find((p) => p.id === id);
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      res.json({
        status: 'queued',
        jobId: `job-${Date.now()}`,
        estimatedFiles: this.opts.db.getSourceFiles(id).length,
      });
    });

    this.app.put('/api/test-files/:id/override', (req: Request, res: Response) => {
      const id = parseInt(req.params.id, 10);
      const isOverride = req.body?.isManualOverride === true;
      this.opts.db.setTestFileManualOverride(id, isOverride);
      res.status(204).end();
    });

    this.app.delete('/api/test-cases/:id', (req: Request, res: Response) => {
      const id = parseInt(req.params.id, 10);
      this.opts.db.deleteTestCase(id);
      res.status(204).end();
    });
  }

  private setupStatic(): void {
    const staticDir = this.opts.staticDir || join(__dirname, 'web-dist');
    if (existsSync(staticDir)) {
      this.app.use(express.static(staticDir));
      this.app.get('*', (_req: Request, res: Response) => {
        res.sendFile(join(staticDir, 'index.html'));
      });
    }
  }

  start(): Promise<void> {
    return new Promise((resolve) => {
      this.server = this.app.listen(this.opts.port, this.opts.host, () => {
        console.log(`TestSculpt dashboard running at http://${this.opts.host}:${this.opts.port}`);
        resolve();
      });
    });
  }

  stop(): void {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }
}
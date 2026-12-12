import express, { Request, Response } from 'express';
import chokidar from 'chokidar';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import {
  HardBlockError,
  ItemState,
  ReqDriveStore,
  SyncConflictError,
  TransitionBlockReason,
} from '../core/index.js';
import { GitHubClient } from '../github/client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface RunningServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

export async function startWebServer(
  store: ReqDriveStore,
  port = 4321
): Promise<RunningServer> {
  const app = express();
  app.use(express.json());

  const gh = new GitHubClient();
  let lastBlockedMerges: { id: string; pr: string; reasons: TransitionBlockReason[] }[] = [];

  // SSE clients for live file-change updates
  const sseClients = new Set<Response>();
  const broadcastUpdate = () => {
    const payload = `event: update\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`;
    for (const res of sseClients) {
      res.write(payload);
    }
  };

  // Watch requirements/ directory for external edits (e.g., AI agents or text editors)
  let debounceTimer: NodeJS.Timeout | null = null;
  const watcher = chokidar.watch(store.requirementsRoot, {
    ignoreInitial: true,
    persistent: true,
  });
  watcher.on('all', () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(broadcastUpdate, 120);
  });

  const refreshPendingPrsInBackground = () => {
    void store
      .listItems()
      .then((items) => {
        const knownIds = new Set(items.map((i) => i.id.toUpperCase()));
        return gh.fetchPendingPrs(store.repoRoot, true, knownIds);
      })
      .then(() => {
        broadcastUpdate();
      })
      .catch(() => undefined);
  };

  // Warm pending PR cache on server start without blocking startup
  refreshPendingPrsInBackground();

  app.get('/api/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    res.write(`event: connected\ndata: {}\n\n`);
    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  app.get('/api/state', async (_req: Request, res: Response) => {
    try {
      const items = await store.listItems();
      const issues = await store.validate();
      const config = await store.loadConfig();
      const currentUser = (await store.resolveDefaultAuthor('')) || undefined;
      res.json({
        repoName: path.basename(store.repoRoot),
        repoRoot: store.repoRoot,
        currentUser,
        config,
        items,
        prs: gh.getAllCached(),
        pendingPrs: gh.getCachedPendingPrs(),
        blockedMerges: lastBlockedMerges,
        issues,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/items', async (req: Request, res: Response) => {
    try {
      const created = await store.createItem(req.body);
      broadcastUpdate();
      if (created.sync?.prUrl) refreshPendingPrsInBackground();
      res.status(201).json(created);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/items/:id', async (req: Request, res: Response) => {
    try {
      const updated = await store.updateItem(String(req.params.id), req.body);
      broadcastUpdate();
      if (updated.sync?.prUrl) refreshPendingPrsInBackground();
      res.json(updated);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/items/:id', async (req: Request, res: Response) => {
    try {
      const sync = await store.deleteItem(String(req.params.id));
      broadcastUpdate();
      if (sync) {
        res.status(200).json({ deleted: String(req.params.id), sync });
      } else {
        res.status(204).end();
      }
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/items/:id/move', async (req: Request, res: Response) => {
    try {
      const { state, force, reason, author } = req.body as {
        state: ItemState;
        force?: boolean;
        reason?: string;
        author?: string;
      };
      const moved = await store.moveState(String(req.params.id), state, {
        force,
        reason,
        author,
      });
      broadcastUpdate();
      if (moved.sync?.prUrl) refreshPendingPrsInBackground();
      res.json(moved);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/items/:id/reset-override', async (req: Request, res: Response) => {
    try {
      const updated = await store.resetParentOverride(String(req.params.id));
      broadcastUpdate();
      res.json(updated);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/items/:id/criteria', async (req: Request, res: Response) => {
    try {
      const { text } = req.body as { text: string };
      const updated = await store.addCriterion(String(req.params.id), text);
      broadcastUpdate();
      res.json(updated);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/items/:id/criteria/:index', async (req: Request, res: Response) => {
    try {
      const idx = parseInt(String(req.params.index), 10);
      const { checked } = req.body as { checked?: boolean };
      const updated = await store.toggleCriterion(String(req.params.id), idx, checked);
      broadcastUpdate();
      res.json(updated);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/items/:id/verify', async (req: Request, res: Response) => {
    try {
      const { author, pr, body } = req.body as {
        author?: string;
        pr?: string;
        body: string;
      };
      const updated = await store.addVerificationEntry(String(req.params.id), {
        author,
        pr,
        body,
      });
      broadcastUpdate();
      res.json(updated);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/items/:id/prs', async (req: Request, res: Response) => {
    try {
      const { url } = req.body as { url: string };
      const updated = await store.linkPr(String(req.params.id), url);
      // Fetch PR info in background / eagerly
      await gh.fetchPrInfo(url, true);
      broadcastUpdate();
      res.json(updated);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/sync', async (_req: Request, res: Response) => {
    try {
      const result = await gh.syncStore(store, {
        forceRefresh: true,
        applyMergeSync: true,
      });
      lastBlockedMerges = result.blockedMerges;
      broadcastUpdate();
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Serve built React frontend from dist/web
  const webDistDir = path.resolve(__dirname, '../web');
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  } else {
    app.get('/', (_req: Request, res: Response) => {
      res.send(
        '<h1>ReqDrive API running</h1><p>Frontend not built yet. Run <code>npm run build</code>.</p>'
      );
    });
  }

  return new Promise((resolve) => {
    const httpServer = app.listen(port, '127.0.0.1', () => {
      const addr = httpServer.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        url: `http://127.0.0.1:${actualPort}`,
        port: actualPort,
        close: async () => {
          await watcher.close();
          for (const client of sseClients) {
            client.end();
          }
          await new Promise<void>((resClose) => httpServer.close(() => resClose()));
        },
      });
    });
  });
}

function handleError(res: Response, err: unknown) {
  if (err instanceof HardBlockError) {
    res.status(409).json({
      error: 'HARD_BLOCK',
      itemId: err.itemId,
      targetState: err.targetState,
      message: err.message,
      reasons: err.reasons,
    });
    return;
  }
  if (err instanceof SyncConflictError) {
    res.status(409).json({
      error: 'SYNC_CONFLICT',
      defaultBranch: err.defaultBranch,
      conflictingFiles: err.conflictingFiles,
      message: err.message,
    });
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  res.status(400).json({ error: 'BAD_REQUEST', message });
}

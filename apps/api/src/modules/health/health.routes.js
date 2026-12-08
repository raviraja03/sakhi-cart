import { Router } from 'express';
import { liveness, readiness } from './health.service.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({ success: true, data: liveness() });
});

healthRouter.get('/health/ready', async (req, res) => {
  const { ready, checks } = await readiness();
  res.status(ready ? 200 : 503).json({
    success: ready,
    data: { status: ready ? 'ready' : 'not_ready', checks },
    meta: { requestId: req.id },
  });
});

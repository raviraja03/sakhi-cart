import { Router } from 'express';
import { jobStatus } from '../../jobs/index.js';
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

// Background jobs (worker monitoring): 503 when a job has stopped running, keeps failing or never ran, whichever process
// runs it. Point an uptime monitor at it alongside /health/ready. Only job names, states and times are shown.
healthRouter.get('/health/jobs', async (req, res) => {
  let jobs;
  try {
    jobs = await jobStatus();
  } catch {
    return res.status(503).json({ success: false, data: { status: 'unknown', jobs: [] }, meta: { requestId: req.id } });
  }
  const healthy = jobs.every((j) => ['ok', 'disabled'].includes(j.status));
  res.status(healthy ? 200 : 503).json({ success: healthy, data: { status: healthy ? 'ok' : 'degraded', jobs }, meta: { requestId: req.id } });
});

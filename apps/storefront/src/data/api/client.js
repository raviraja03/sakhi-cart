/**
 * Mock API plumbing. Every call goes through `respond()` so the UI experiences realistic latency
 * and failures. In Milestone 2 these functions are replaced by real /api/v1 requests; the UI and
 * query hooks do not change.
 */

export class ApiError extends Error {
  constructor(code, message, status = 500, details = null) {
    super(message);
    this.details = details;
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const isTest = import.meta.env.MODE === 'test';

function searchParams() {
  return typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search);
}

/**
 * Demo switches (URL query): `?demoError=1` makes every call fail, `?demoSlow=1` adds ~2s latency.
 * They exist so the loading and error states can be demonstrated to a client.
 */
export function demoFlags() {
  const p = searchParams();
  return { error: p.get('demoError') === '1', slow: p.get('demoSlow') === '1' };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs `compute` after a simulated delay. Results are cloned so callers can never mutate demo data. */
export async function respond(compute, { delay } = {}) {
  const flags = demoFlags();
  if (!isTest) {
    const base = delay ?? 180 + Math.random() * 320;
    await wait(flags.slow ? base + 2000 : base);
  }
  if (flags.error) throw new ApiError('DEMO_ERROR', 'Simulated server error (demoError=1).', 500);
  return structuredClone(compute());
}

export const notFound = (what) => new ApiError('NOT_FOUND', `${what} not found.`, 404);

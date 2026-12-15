export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const LONG_RUNNING_ACTION_TYPES = new Set([
  'chronicle_action',
  'generate_character_art',
  'session_plan_action',
  'story_action',
  'bestiary_action',
  'spell_action',
  'exploration_action',
  'job_action',
]);

export async function apiFetch<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown> | null = null,
  methodOverride?: string,
  timeoutMs?: number,
): Promise<T> {
  const actionType = body && typeof body.type === 'string' ? body.type : '';
  const effectiveTimeoutMs = timeoutMs ?? (LONG_RUNNING_ACTION_TYPES.has(actionType) ? 110_000 : 30_000);
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), effectiveTimeoutMs) : null;

  const opts: RequestInit = {
    method: methodOverride || (body ? 'POST' : 'GET'),
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...(controller ? { signal: controller.signal } : {}),
  };
  if (body && opts.method !== 'GET') {
    opts.body = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(path, opts);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Request timed out — check your connection and try again.', 408);
    }
    throw new ApiError('Network error — unable to reach Tower server.', 0);
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
  const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

export async function sendGameAction<T = Record<string, unknown>>(
  type: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  return apiFetch<T>('/api/action', { type, payload });
}

export function escHtml(str: unknown): string {
  return String(str ?? '').replace(/[<>&"']/g, (c) => (
    { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c] || c
  ));
}

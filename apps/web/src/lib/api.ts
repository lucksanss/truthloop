export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
let onSessionLost: (code: string) => void = () => {};
export const setSessionLost = (fn: (code: string) => void) => { onSessionLost = fn; };

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'offline', 'No connection. Check your internet and try again.');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!res.ok) {
    if (data.error === 'session_expired' || (data.error === 'account_disabled' && path !== '/auth/login')) onSessionLost(data.error);
    throw new ApiError(res.status, data.error ?? 'server_error', data.message ?? 'The server is not responding. Try again.');
  }
  return data as T;
}

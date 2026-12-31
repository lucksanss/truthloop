import { useEffect, useState } from 'react';
import { api } from './api';

/** Titles that players chose for themselves, by user id. Reloaded when the game phase changes. */
export function useTitles(refreshOn?: unknown): Record<string, string> {
  const [titles, setTitles] = useState<Record<string, string>>({});
  useEffect(() => { api<{ titles: Record<string, string> }>('/titles').then((r) => setTitles(r.titles), () => {}); }, [refreshOn]);
  return titles;
}

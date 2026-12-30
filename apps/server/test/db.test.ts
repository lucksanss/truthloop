import { X509Certificate } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { caFor } from '../src/db';

describe('database certificate', () => {
  it('uses the bundled certificates only for hosted Supabase', () => {
    const bundled = caFor('postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres')!;
    const certs = bundled.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g)!;
    expect(certs).toHaveLength(2);
    for (const c of certs) expect(new X509Certificate(c).subject).toContain('Supabase');
    expect(caFor('postgresql://postgres:pw@db.ref.supabase.co:5432/postgres')).toBe(bundled);
    expect(caFor('postgres://postgres@127.0.0.1:54329/postgres')).toBeUndefined();
    expect(caFor('postgres://a.supabase.com:pw@evil.test/postgres')).toBeUndefined();
  });
  it('prefers a certificate from the environment and restores its newlines', () => {
    expect(caFor('postgres://u:p@x.pooler.supabase.com/db', 'line1\\nline2')).toBe('line1\nline2');
  });
});

import type { Me } from '@truthloop/shared';
import { createMovie } from '../src/lounge';
describe('movie presenter slot', () => {
  it('frees itself when the presenter stops checking in', () => {
    let t = 0;
    const movie = createMovie(() => t);
    const a = { id: 'a', displayName: 'A' } as Me, b = { id: 'b', displayName: 'B' } as Me;
    expect(movie.claim(a)).toBe(true);
    t = 44_000; expect(movie.claim(b)).toBe(false);
    t = 46_000; expect(movie.status().presenter).toBeNull();
    expect(movie.claim(b)).toBe(true);
  });
});

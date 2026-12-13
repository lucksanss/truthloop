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

// TEST ONLY. A small stand-in for the Supabase Auth endpoints the server calls.
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import express from 'express';
import pg from 'pg';

export async function startFakeSupabase(databaseUrl: string, port = 0) {
  const db = new pg.Pool({ connectionString: databaseUrl });
  const app = express();
  app.use(express.json());
  const hash = (p: string, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(p, salt, 32).toString('hex')}`;
  const user = (id: string, email: string) => ({ id, email, aud: 'authenticated', role: 'authenticated', created_at: new Date().toISOString(), app_metadata: {}, user_metadata: {} });
  app.post('/auth/v1/admin/users', async (req, res) => {
    const id = randomUUID();
    await db.query('insert into auth.users values ($1,$2,$3)', [id, req.body.email, hash(req.body.password)]);
    res.json(user(id, req.body.email));
  });
  app.put('/auth/v1/admin/users/:id', async (req, res) => {
    await db.query('update auth.users set password_hash=$2 where id=$1', [req.params.id, hash(req.body.password)]);
    res.json(user(req.params.id, ''));
  });
  app.get('/auth/v1/admin/users/:id', async (req, res) => {
    const row = (await db.query('select * from auth.users where id=$1', [req.params.id])).rows[0];
    if (row) res.json(user(row.id, row.email)); else res.status(404).json({ msg: 'User not found' });
  });
  app.delete('/auth/v1/admin/users/:id', async (req, res) => {
    await db.query('delete from auth.users where id=$1', [req.params.id]);
    res.json({});
  });
  app.post('/auth/v1/token', async (req, res) => {
    const row = (await db.query('select * from auth.users where email=$1', [req.body.email])).rows[0];
    if (!row || hash(req.body.password, row.password_hash.split(':')[0]) !== row.password_hash) {
      res.status(400).json({ code: 'invalid_credentials', msg: 'Invalid login credentials' });
      return;
    }
    res.json({ access_token: 'test', token_type: 'bearer', expires_in: 3600, refresh_token: 'test', user: user(row.id, row.email) });
  });
  const server = await new Promise<ReturnType<typeof app.listen>>((done) => { const s = app.listen(port, '127.0.0.1', () => done(s)); });
  const address = server.address() as { port: number };
  return { url: `http://127.0.0.1:${address.port}`, async close() { server.closeAllConnections(); server.close(); await db.end(); } };
}

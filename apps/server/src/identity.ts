import { createClient } from '@supabase/supabase-js';

/** Password storage and verification is delegated to Supabase Auth. Runs on the server only. */
export function createIdentity(url: string, serviceKey: string) {
  const client = () => createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const admin = client().auth.admin;
  return {
    async create(email: string, password: string): Promise<string> {
      const { data, error } = await admin.createUser({ email, password, email_confirm: true });
      if (error || !data.user) throw new Error('identity create failed');
      return data.user.id;
    },
    async setPassword(id: string, password: string) {
      const { error } = await admin.updateUserById(id, { password });
      if (error) throw new Error('identity update failed');
    },
    async remove(id: string) {
      const { error } = await admin.deleteUser(id);
      if (error) throw new Error('identity delete failed');
    },
    async verify(email: string, password: string): Promise<boolean> {
      // A throwaway client, so a user session never replaces the service-role credentials.
      const { data, error } = await client().auth.signInWithPassword({ email, password });
      if (error && (error.status ?? 500) >= 500) throw new Error('identity provider unavailable');
      return !error && !!data.user;
    },
  };
}
export type Identity = ReturnType<typeof createIdentity>;

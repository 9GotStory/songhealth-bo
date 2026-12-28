import { env } from 'cloudflare:workers';

/** Bindings that complete `other` just before a request's first write, after it has read what it needs. */
export function envWithOverlap(other: () => Promise<void>): Cloudflare.Env {
  const DB = new Proxy(env.DB, {
    get(db, key) {
      if (key === 'batch') {
        return async (statements: D1PreparedStatement[]) => {
          await other();
          return db.batch(statements);
        };
      }
      const value: unknown = Reflect.get(db, key);
      return typeof value === 'function' ? (value.bind(db) as unknown) : value;
    },
  });
  return { ...env, DB };
}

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
      if (key === 'prepare') {
        // A write on its own, outside a batch.
        return (sql: string) => {
          const statement = db.prepare(sql);
          const bind = statement.bind.bind(statement);
          statement.bind = (...values) => {
            const bound = bind(...values);
            const run = bound.run.bind(bound);
            bound.run = async <T>() => {
              await other();
              return run<T>();
            };
            return bound;
          };
          return statement;
        };
      }
      const value: unknown = Reflect.get(db, key);
      return typeof value === 'function' ? (value.bind(db) as unknown) : value;
    },
  });
  return { ...env, DB };
}

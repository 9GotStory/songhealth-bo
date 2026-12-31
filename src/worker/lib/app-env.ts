import type { StaffIdentity } from '@shared/schemas/staff';

// Shared by every Hono instance. Add request-scoped `Variables` here.
export interface AppEnv {
  Bindings: Cloudflare.Env;
  Variables: {
    /** Who is signed in. Not set on the routes that `app.ts` declares public. */
    staff: StaffIdentity;
    /** Names their session without opening it. Set together with `staff`. */
    sessionHash: string;
  };
}

import { liff } from '@line/liff/core';
import GetIDToken from '@line/liff/get-id-token';
import IsInClient from '@line/liff/is-in-client';
import IsLoggedIn from '@line/liff/is-logged-in';
import Login from '@line/liff/login';
import Logout from '@line/liff/logout';
import OpenWindow from '@line/liff/open-window';

// Only the parts that `line.ts` uses. The full package would also load scripts from LINE's servers,
// which the Content-Security-Policy in `public/_headers` refuses.
liff.use(new GetIDToken());
liff.use(new IsInClient());
liff.use(new IsLoggedIn());
liff.use(new Login());
liff.use(new Logout());
liff.use(new OpenWindow());

export { liff };

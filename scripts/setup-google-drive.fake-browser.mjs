// Stands in for the browser while setup-google-drive.test.ts runs the wizard, and for the System
// Owner who answers Google's consent screen in it.
import fs from 'node:fs';

const address = process.argv.at(-1);
const stateFile = process.env.FAKE_GOOGLE;
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
state.opened.push(address);
fs.writeFileSync(stateFile, JSON.stringify(state));

if (address.startsWith('http://127.0.0.1:')) {
  const toGoogle = await fetch(address, { redirect: 'manual' });
  const asked = Object.fromEntries(new URL(toGoogle.headers.get('location')).searchParams);
  state.consent.asked = asked;
  fs.writeFileSync(stateFile, JSON.stringify(state));

  const answer = (parameters) =>
    fetch(`${asked.redirect_uri}?${new URLSearchParams(parameters)}`, { redirect: 'manual' });
  if (state.consent.forged) await answer({ code: 'forged-code', state: 'forged-state' });
  await answer(
    state.consent.allowed
      ? { code: state.consent.code, state: asked.state }
      : { error: 'access_denied', state: asked.state },
  );
}

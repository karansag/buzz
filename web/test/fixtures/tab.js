// A stand-in for the hub's side of the extra tabs (agent_swarm/tab_frames.py):
// each opening gets its own path, and every answer there is in the sandbox.
import { readFileSync } from 'node:fs';

export const SANDBOX = "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox";
const script = readFileSync(new URL('../../public/static/tab-frame.js', import.meta.url), 'utf8');
const text = { contentType: 'text/plain', body: 'no such page' };

/** `answer(name, path)`: the page's HTML, or what `route.fulfill` takes. Returns
 * what was asked for, and the openings: delete one, and the hub has forgotten it. */
export async function mockTabs(page, answer = () => '<!doctype html><input id=q>', { rights = {}, rule = "" } = {}) {
  const openings = new Map(), asked = [];
  await page.route('**/api/tabs/*/open', r => {
    const name = new URL(r.request().url()).pathname.split('/')[3], secret = `secret-${openings.size + 1}`.padEnd(32, 'x');
    openings.set(secret, name);
    return r.fulfill({ json: { src: `/tabs/${name}/${secret}/`, copy: false, actions: [], ...rights[name] } });
  });
  await page.route(url => url.pathname.startsWith('/tabs/'), async r => {
    const [, , name, secret, ...rest] = new URL(r.request().url()).pathname.split('/'), path = rest.join('/');
    asked.push(`${name}/${path}`);
    const headers = { 'content-security-policy': SANDBOX + rule };
    if (openings.get(secret) !== name) return r.fulfill({ ...text, status: 404, headers });
    if (await r.request().headerValue('origin') === 'null') headers['access-control-allow-origin'] = 'null';
    if (path === 'buzz-tab-frame.js') return r.fulfill({ contentType: 'text/javascript', body: script, headers });
    const given = await answer(name, path);
    const sent = typeof given === 'string'
      ? { contentType: 'text/html', body: `<!doctype html><script src="/tabs/${name}/${secret}/buzz-tab-frame.js"></script>${given}` }
      : given;
    return r.fulfill({ ...sent, headers });
  });
  return { openings, asked };
}
export const inTab = page => page.frameLocator('iframe.tab-frame');

/** Keys pressed in the frame that take it away or hide it: Playwright would wait
 * without end for the frame's word on the key's way up. So: down, see it work, up. */
export async function pressInTab(page, keys, seen) {
  const all = keys.split('+');
  for (const key of all) await page.keyboard.down(key);
  await seen();
  for (const key of all.reverse()) await page.keyboard.up(key);
}

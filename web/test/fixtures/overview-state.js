// A state for the overview: something of every kind that waits, teams of
// several sizes, tasks closed at several times, and a machine that is away.
import { fixture, now } from './mobile-state.js';
const agent = (user_id, team_id, status, extra = {}) => ({ user_id, team_id, node: extra.node || 'willow-linux', flavor: extra.flavor || 'claude', model: 'claude-opus-5-5', pane_alive: true,
  tmux_pane: `%${user_id.length}`, pane_label: 'work:0.0', registered_at: now - 9000, summaries: [{ text: extra.does || `Working on ${user_id}'s task`, ts: now - 60, source: 'agent' }],
  activity: { status, since: now - 600, detail: extra.detail, error: extra.error } });
const message = (user_id, id, minutes, why, content, extra = {}) => ({ user_id, why, message: { id, ts: now - minutes * 60, content, context: null, notify: false }, ...extra });
export function overview() {
  const teams = [['alpha', 9], ['bravo', 5], ['charlie', 3], ['delta', 1]].map(([name, size], i) => ({ id: i + 1, name, queen: `${name}-1`, members: Array.from({ length: size }, (_, n) => `${name}-${n + 1}`) }));
  const recipients = teams.flatMap(t => t.members.map((id, n) => agent(id, t.id, n % 3 ? 'idle' : 'working', { flavor: n % 2 ? 'codex' : 'claude', node: n % 4 ? 'willow-linux' : 'willow-mbp' })));
  recipients.push(agent('owl', null, 'working'), agent('fox', null, 'idle'));
  const set = (id, activity) => Object.assign(recipients.find(r => r.user_id === id).activity, activity);
  set('alpha-2', { status: 'needs_attention', detail: 'Do you want to run npm install?' });
  set('charlie-2', { status: 'idle', error: 'API Error: 529 overloaded' });
  const done = (id, minutes, title, note) => ({ id, title, status: 'done', assignee: 'bravo-1', created_at: now - 9e4, updated_at: now - minutes * 60, note, depends_on: [], attachments: [] });
  return { ...fixture(), recipients, teams,
    nodes: [{ name: 'willow-linux', connected: true, local: true, harnesses: ['claude'] }, { name: 'willow-mbp', connected: true, harnesses: ['claude'] },
      { name: 'attic', connected: false, last_seen: now - 7200, harnesses: [] }],
    stuck: [{ user_id: 'bravo-2', minutes: 12, why: 'its input line holds text that is not sent', running: true, waiting: 3 }],
    waiting: [message('owl', 903, 4, 'question', 'The draft is ready.\n\nShall I send it to the **reviewer** now?'),
      message('alpha-1', 902, 50, 'question', `${Array.from({ length: 14 }, (_, i) => `Point ${i + 1}: what I found in this part.`).join('\n\n')}\n\nWhich of the two do you want, A or B?`),
      message('fox', 901, 70, 'last', 'All 214 tests pass. I stop here.'), message('bravo-1', 900, 90, 'last', 'Landed.')],
    tasks: [done(60, 5, 'Fix the tests that fail at night', 'The clock was wrong. See **bravo-1**.'), done(61, 40, 'Write the notes', 'Done.'), done(62, 60 * 30, 'An old one', 'Long ago.'),
      { id: 63, title: 'Tidy the store', status: 'picked_up', assignee: 'charlie-2', created_at: now, updated_at: now, depends_on: [], attachments: [] }] };
}

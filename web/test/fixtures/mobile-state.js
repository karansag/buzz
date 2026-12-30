export const now = Date.now()/1000;
export const names = ['stoat','numbat-claude-opus-karansmbp','hoopoe-codex-gpt5-karanslinux','ferret','hedgehog','smew','tapir','jerboa'];
export const image = 'b'.repeat(64)+'.png';
export const file = 'a'.repeat(64)+'.file.mobile-layout-review-with-a-long-filename.txt';
export function fixture() { return {
 now, recipients: names.map((user_id,i)=>({user_id, node:i%2?'karans-mbp':'karans-linux', flavor:i%2?'claude':'codex', model:i%2?'claude-opus-5-5':'gpt-6.1-sol', pane_alive:true, tmux_pane:`%${100+i}`, pane_label:'agent-swarm:0.'+i, registered_at:now-1000, team_id:i<3?1:null, activity:{status:['working','needs_attention','idle','unknown'][i%4]}, summaries:[{text:'Reviewing mobile dashboard navigation',ts:now,source:'agent'},{text:'Earlier: checking task controls',ts:now-50,source:'agent'}]})).concat([{user_id:'stopped-agent',node:'karans-mbp',flavor:'codex',pane_alive:false,registered_at:now-1000,summaries:[]}]),
 nodes:[{name:'karans-linux',connected:true,local:true,harnesses:['codex','claude']},{name:'karans-mbp',connected:true,harnesses:['codex','claude']}],
 teams:[{id:1,name:'agent-swarm',queen:'stoat',members:names.slice(0,3)}],
 tasks:[{id:73,title:'Make the dashboard mobile friendly',description:'Review phone and tablet layouts, task assignment, and attachments.',assignee:'stoat',status:'picked_up',created_at:now-1000,updated_at:now,depends_on:[],attachments:[file,image],worktree:'/Users/karan/agent-swarm-task-73'}, {id:74,title:'Long path regression',description:'/Users/karan/'+('very-long-path-component-'.repeat(8)),status:'open',created_at:now,updated_at:now,depends_on:[73],attachments:[]}, {id:72,title:'Preserve working halos',status:'done',assignee:names[2],created_at:now-2000,updated_at:now-500,note:'Verify green halos in the roster.',depends_on:[],attachments:[]}],
 messages:[{id:1,sender:'owner',recipient:'stoat',content:'Please review mobile layouts.\n\n```\n'+('long_terminal_line_'.repeat(20))+'\n```',ts:now,status:'delivered',attachments:[file,image]},{id:2,sender:'stoat',recipient:'owner',content:'Testing phone and tablet navigation.',ts:now,status:'delivered',attachments:[]}]
}; }
// One page of an agent's conversation, mirroring the hub's
// /api/agents/<id>/messages: newest first without `after`, oldest first with
// it, and centred on the id with `around`. A test that needs a long
// conversation puts it in state.history; /api/state keeps state.messages, as
// the real activity feed only holds recent traffic.
const ownerChat = m => m.sender === 'owner' || m.recipient === 'owner';
const inScope = (m, scope) => !scope || ownerChat(m) === (scope === 'owner');
export function historyPage(state, user, params) {
  const limit = Math.max(1, Math.min(500, Number(params.get('limit') || 300)));
  const all = (state.history || state.messages).filter(m => m.sender === user || m.recipient === user);
  const scope = params.get('scope');
  const mine = all.filter(m => inScope(m, scope));
  const around = Number(params.get('around') || 0);
  const before = Number(params.get('before') || Infinity);
  const after = Number(params.get('after') || 0);
  if (around) {
    if (scope === 'owner' && all.some(m => m.id === around && !ownerChat(m)))
      return { messages: [], has_more: false, peer_target: true };
    const half = Math.max(1, Math.floor(limit / 2));
    const older = mine.filter(m => m.id <= around).sort((a, b) => b.id - a.id).slice(0, half + 1);
    const newer = mine.filter(m => m.id > around).sort((a, b) => a.id - b.id).slice(0, half);
    return { messages: [...older.slice(0, half).reverse(), ...newer], has_more: older.length > half };
  }
  if (params.has('after')) {
    const rows = mine.filter(m => m.id > after).sort((a, b) => a.id - b.id).slice(0, limit + 1);
    return { messages: rows.slice(0, limit), has_more: rows.length > limit };
  }
  const rows = mine.filter(m => m.id < before).sort((a, b) => b.id - a.id);
  let end = limit;
  const opening = scope === 'owner' && !params.has('before');
  if (opening) {
    const sends = rows.slice(0, 300).filter(m => m.sender === 'owner');
    for (const m of sends) if (m === sends[0] || ['held', 'pending'].includes(m.status))
      end = Math.max(end, rows.indexOf(m) + 1);
  }
  return { messages: rows.slice(0, end), has_more: rows.length > end,
    has_peers: opening ? all.some(m => !ownerChat(m)) : undefined };
}

// What /api/chats returns: one row per owner conversation, newest first;
// with a query only conversations with a matching message, sorted by it.
function ownerChats(state, params) {
  const words = (params.get('q') || '').toLowerCase().split(/\s+/).filter(Boolean);
  const queens = params.get('queens') === 'true'
    ? new Set((state.teams || []).map(t => t.queen).filter(Boolean)) : null;
  const by = new Map();
  for (const m of [...(state.ownerHistory || []), ...(state.history || []), ...state.messages]) {
    if ((m.sender !== 'owner' && m.recipient !== 'owner') || m.sender === m.recipient) continue;
    const agent = m.sender === 'owner' ? m.recipient : m.sender;
    if (queens && !queens.has(agent)) continue;
    const c = by.get(agent) || { agent, last: null, count: 0, match: null, matches: 0 };
    if (!by.has(agent)) by.set(agent, c);
    if (c.seen?.has(m.id)) continue;
    (c.seen ||= new Set()).add(m.id);
    c.count += 1;
    if (!c.last || m.ts > c.last.ts) c.last = m;
    if (words.length && words.every(w => `${m.context || ''} ${m.content || ''}`.toLowerCase().includes(w))) {
      c.matches += 1;
      if (!c.match || m.ts > c.match.ts) c.match = m;
    }
  }
  return [...by.values()].filter(c => !words.length || c.matches)
    .sort((a, b) => words.length ? b.match.ts - a.match.ts : b.last.ts - a.last.ts)
    .map(({ seen, ...c }) => c);
}

// Who an owner's comment can go to, as the hub works it out (comment_readers
// in db/tasks.py).
function readersOf(state, id) {
  const task = (state.tasks || []).find(t => t.id === id), team = (state.teams || []).find(t => t.id === task?.team_id);
  const reader = task?.assignee || team?.queen, first = reader ? [reader] : [];
  const known = name => state.recipients.some(r => r.user_id === name);
  const home = task?.team_id ?? state.recipients.find(r => r.user_id === task?.assignee)?.team_id;
  const queen = (state.teams || []).filter(t => t.id === home).map(t => t.queen).filter(known);
  return { assignee: first, queen, assignee_queen: [...new Set([...first, ...queen])], nobody: [], team: [...new Set([...first, ...(team?.members || [])])],
    thread: [...new Set([...first, ...(state.comments[id] || []).map(c => c.author).filter(known)])] };
}

// What the hub answers for a task's thread (task_thread in db/tasks.py).
export function threadPart(thread, params, readers = null) {
  const num = name => (params.has(name) ? Number(params.get(name)) : null);
  const limit = num('limit') ?? Infinity, seen = num('seen'), around = thread.findIndex(c => c.id === num('around'));
  let from = Math.max(0, thread.length - limit), to = thread.length;
  const above = id => { const i = thread.findIndex(c => c.id > id); return i < 0 ? thread.length : i; };
  if (num('before') !== null) { to = above(num('before') - 1); from = Math.max(0, to - limit); }
  if (num('after') !== null) from = above(num('after'));
  if (around >= 0 && around < from) from = Math.max(0, around - Math.floor(limit / 2));
  to = Math.min(to, from + limit);
  const comments = thread.slice(from, to), has = id => comments.some(c => c.id === id);
  return { comments, before: from, after: thread.length - to, newest: thread.at(-1) ?? null,
    first_new: seen === null ? null : thread.find(c => c.id > seen && c.author !== 'owner')?.id ?? null,
    quoted: thread.filter(c => !has(c.id) && comments.some(x => x.reply_to === c.id)).map(({ id, author, body }) => ({ id, author, body: body.slice(0, 300) })),
    last_ping_at: Math.max(0, ...thread.filter(c => c.kind === 'ping').map(c => c.created_at)) || null, readers };
}

export async function mock(page,state=fixture()) {
 await page.route('**/api/chats?*', r => r.fulfill({json: {chats: ownerChats(state, new URL(r.request().url()).searchParams)}}));
 await page.route('**/api/state',r=>r.fulfill({json:state}));
 await page.route('**/api/agents/*/messages?*', r => {
   const url = new URL(r.request().url());
   const user = decodeURIComponent(url.pathname.split('/')[3]);
   return r.fulfill({json: historyPage(state, user, url.searchParams)});
 });
 // How many messages really sit between two ids: message ids are global, so a
 // conversation's ids are sparse and a distance between two pages is often
 // nothing at all.
 await page.route('**/api/agents/*/messages/count?*', r => {
   const url = new URL(r.request().url());
   const user = decodeURIComponent(url.pathname.split('/')[3]);
   const after = Number(url.searchParams.get('after'));
   const before = Number(url.searchParams.get('before'));
   const mine = (state.history || state.messages).filter(m => m.sender === user || m.recipient === user);
   return r.fulfill({json: {count: mine.filter(m => inScope(m, url.searchParams.get("scope")) && m.id > after && m.id < before).length}});
 });
 // Task threads: state.comments[taskId] holds each one. A post from the page
 // is the owner's, and goes to the agents of its kind (`to`).
 state.comments ||= {};
 await page.route(/\/tasks\/\d+\/comments(\?|$)/, r => {
   const url = new URL(r.request().url()), id = Number(url.pathname.split('/')[2]);
   const thread = state.comments[id] ||= [];
   if (r.request().method() === 'GET') return r.fulfill({json: threadPart(thread, url.searchParams, readersOf(state, id))});
   const {to, client_id, ...post} = r.request().postDataJSON();
   const kinds = readersOf(state, id), author = thread.find(c => c.id === post.reply_to)?.author;
   const readers = to === 'author' ? (kinds.thread.includes(author) ? [author] : kinds.assignee) : kinds[to];
   const comment = {id: 9000 + thread.length, task_id: id, author: 'owner', created_at: Date.now() / 1000,
     attachments: [], kind: 'comment', readers, ...post};
   thread.push(comment);
   const task = state.tasks.find(t => t.id === id);
   Object.assign(task, {comment_count: thread.length, last_comment_at: comment.created_at});
   return r.fulfill({status: 201, json: {ok: true, comment,
     deliveries: readers.map(recipient => ({ok: true, status: 'delivered', recipient}))}});
 });
 await page.route('**/tasks?compact=true', r => r.fulfill({json: {tasks: state.tasks}}));
 await page.route(/\/teams\/\d+\/tasks\?done_limit=10$/, r => r.fulfill({json: {tasks: state.tasks.filter(t => t.team_id === Number(r.request().url().split('/').at(-2)))}}));
 await page.route('**/api/peek/**',r=>r.fulfill({json:{pane_label:'agent-swarm:0.1',text:'Reviewing mobile layouts\n'+('long_output_'.repeat(45))}}));
 await page.route('**/attachments/**',r => r.request().url().endsWith('.png')
   ? r.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#f2a93b"/></svg>',contentType:'image/svg+xml'})
   : r.fulfill({body:'mobile QA attachment',contentType:'text/plain'}));
 return state;
}

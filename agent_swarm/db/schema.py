"""The tables, and the check that a database file has their columns."""

from __future__ import annotations

import sqlite3


SCHEMA = """
CREATE TABLE IF NOT EXISTS push_devices (
    id TEXT PRIMARY KEY, app TEXT NOT NULL, vendor TEXT, name TEXT NOT NULL,
    environment TEXT NOT NULL, token TEXT NOT NULL, enabled INTEGER NOT NULL,
    kinds TEXT NOT NULL, registered_at REAL NOT NULL, replaced_by TEXT,
    last_at REAL, result TEXT, public_key TEXT, key_version INTEGER,
    UNIQUE(environment, app, token)
);
CREATE TABLE IF NOT EXISTS push_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, app TEXT NOT NULL,
    event TEXT NOT NULL, at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS push_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT, device TEXT NOT NULL, event TEXT NOT NULL,
    kind TEXT NOT NULL, agent TEXT, message INTEGER, question INTEGER, task INTEGER,
    created REAL NOT NULL, due REAL, tried REAL, result TEXT,
    UNIQUE(device, event)
);
CREATE INDEX IF NOT EXISTS push_due ON push_queue(due) WHERE due IS NOT NULL;
CREATE INDEX IF NOT EXISTS push_recent ON push_queue(device, tried);

CREATE TABLE IF NOT EXISTS recipients (
    user_id     TEXT PRIMARY KEY,
    tmux_pane   TEXT NOT NULL,
    agent_id    TEXT,
    model       TEXT,
    flavor      TEXT,
    instructions TEXT,
    message_prefix TEXT,
    submit_key  TEXT,
    registered_at REAL NOT NULL,
    owner_note  TEXT,
    -- The folder the agent's harness last ran in: where resuming its
    -- session starts it again, long after its pane is gone.
    cwd         TEXT,
    team_id     INTEGER,
    -- tmux_pane holds the pane id (%N); tmux_server is the tmux server that
    -- issued it; pane_label is the last-known session:window.pane, display only.
    tmux_server TEXT,
    pane_label  TEXT,
    -- The machine the agent's pane is on.
    node        TEXT,
    -- Changes when the handle passes to a harness in another place without
    -- a launch Buzz made (db.held). A held message keeps the lineage it was
    -- sent to and is never typed into another one.
    lineage     TEXT,
    -- The harness process that registered, "pid:start time" (occupant), when
    -- its client said it. NULL: not known.
    harness_process TEXT,
    -- A reservation: a handle imported from another hub, holding its history
    -- until the agent registers here. It has no pane yet, so it is offline,
    -- and prune leaves it alone.
    reserved    INTEGER NOT NULL DEFAULT 0,
    -- The reasoning effort the harness last showed, as the harness names it.
    effort      TEXT,
    -- 1 when that level was set for this agent (by Buzz, or "this session
    -- only" in its pane) and did not come from the owner's default. Only a
    -- pinned level is passed again when the session is resumed.
    effort_pinned INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS retired_agents (
    archive_id TEXT PRIMARY KEY,
    original_id TEXT NOT NULL,
    agent_id TEXT,
    retired_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_retired_agent_id ON retired_agents(agent_id);
CREATE INDEX IF NOT EXISTS idx_retired_original_id ON retired_agents(original_id);

CREATE TABLE IF NOT EXISTS messages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    sender      TEXT NOT NULL,
    recipient   TEXT NOT NULL,
    context     TEXT,
    content     TEXT NOT NULL,
    ts          REAL NOT NULL,
    delivery_error TEXT,
    status      TEXT,
    -- NULL for automation. Only a human chat send carries a seen id (0 if unknown).
    owner_seen  INTEGER,
    asks        TEXT,
    reply_to    INTEGER,
    notify      INTEGER NOT NULL DEFAULT 0,
    from_phone  INTEGER NOT NULL DEFAULT 0,
    attachments TEXT,
    client_id   TEXT,
    -- The handle the sender named, kept as it was: renames move `recipient`
    -- only, so a retry under a client id is matched against this.
    requested_recipient TEXT,
    -- A held message (status 'held') was stored before any input reached the
    -- agent's pane; the hub delivers it, oldest first, once the agent is
    -- ready. held_reason says what it waits for; reminder is the owner-reply
    -- reminder policy the sender asked for (1, 0, or NULL for the default).
    held_since  REAL,
    held_reason TEXT,
    reminder    INTEGER,
    -- 1 once the owner asked to cancel it while the hub was typing it
    -- (held.cancel): it ends as cancelled if nothing reached the pane.
    cancel_wanted INTEGER NOT NULL DEFAULT 0,
    -- 1 once the message is seen as its own user turn in the agent's
    -- transcript (history_key names that turn, so no other message can use
    -- it), or the owner marked it seen; a restart or switch then knows it
    -- reached the session. typed_* record what was typed, when, and into
    -- which session of which harness; lineage is the recipient's when sent.
    in_history  INTEGER NOT NULL DEFAULT 0,
    typed_at    REAL,
    typed_text  TEXT,
    typed_session TEXT,
    typed_flavor TEXT,
    history_key TEXT,
    -- 1 while a restart or switch waits for this message in the transcript.
    history_wait INTEGER NOT NULL DEFAULT 0,
    lineage     TEXT,
    -- The sending agent's lineage and session at the send, so a later
    -- failure is not reported to another agent under its handle.
    sender_lineage TEXT,
    sender_session TEXT,
    -- Bumped from counters.message_rev by the triggers below on every insert
    -- and update, so /api/state can send only the messages that changed.
    rev         INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_messages_recipient_ts
    ON messages(recipient, ts DESC);
-- The newest messages overall (/api/state), and one conversation's pages
-- walked from each side by id (see _CONVERSATION_PAGE).
CREATE INDEX IF NOT EXISTS idx_messages_ts ON messages(ts);
CREATE INDEX IF NOT EXISTS idx_messages_sender_id ON messages(sender, id);
CREATE INDEX IF NOT EXISTS idx_messages_recipient_id ON messages(recipient, id);
-- The Chats list (owner_chats): count and newest message per conversation,
-- from each side, without reading rows (ts sits after the long content).
CREATE INDEX IF NOT EXISTS idx_messages_sender_recipient_ts ON messages(sender, recipient, ts);
CREATE INDEX IF NOT EXISTS idx_messages_recipient_sender_ts ON messages(recipient, sender, ts);
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_client
    ON messages(sender, client_id) WHERE client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_reply_to ON messages(reply_to) WHERE reply_to IS NOT NULL;
-- The hold queue: each agent's held messages, oldest first.
CREATE INDEX IF NOT EXISTS idx_messages_held ON messages(recipient, id) WHERE status='held';

-- Counters that only go up. message_rev stamps message rows: a changed row
-- gets the next value, so "rev > N" is every row changed since a poll saw N.
-- A plain MAX(rev) + 1 would reuse a number once its row was deleted.
CREATE TABLE IF NOT EXISTS counters (
    name        TEXT PRIMARY KEY,
    value       INTEGER NOT NULL
);
INSERT OR IGNORE INTO counters(name, value) VALUES('message_rev', 0);
-- Client ids of owner messages discarded before the hub had them. A send
-- that arrives later under one is not stored and never typed.
CREATE TABLE IF NOT EXISTS withdrawn_sends (
    client_id    TEXT PRIMARY KEY,
    withdrawn_at REAL NOT NULL
);

CREATE TRIGGER IF NOT EXISTS messages_rev_insert AFTER INSERT ON messages BEGIN
    UPDATE counters SET value = value + 1 WHERE name = 'message_rev';
    UPDATE messages SET rev = (SELECT value FROM counters WHERE name = 'message_rev') WHERE id = NEW.id;
END;
-- Any update but the trigger's own (which changes rev) bumps the row. A
-- reply shows its parent's sender and text, so a change to those bumps the
-- replies too. The triggers' own updates set rev to a fresh counter value,
-- so the WHEN guard keeps them from firing messages_rev_update again.
CREATE TRIGGER IF NOT EXISTS messages_rev_update AFTER UPDATE ON messages
WHEN NEW.rev IS OLD.rev BEGIN
    UPDATE counters SET value = value + 1 WHERE name = 'message_rev';
    UPDATE messages SET rev = (SELECT value FROM counters WHERE name = 'message_rev') WHERE id = NEW.id;
END;
-- A reply whose parent is deleted (retention) loses its preview: bump it too.
CREATE TRIGGER IF NOT EXISTS messages_rev_parent_gone AFTER DELETE ON messages BEGIN
    UPDATE counters SET value = value + 1 WHERE name = 'message_rev';
    UPDATE messages SET rev = (SELECT value FROM counters WHERE name = 'message_rev') WHERE reply_to = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS messages_rev_parent AFTER UPDATE OF sender, content ON messages
WHEN NEW.sender IS NOT OLD.sender OR NEW.content IS NOT OLD.content BEGIN
    UPDATE counters SET value = value + 1 WHERE name = 'message_rev';
    UPDATE messages SET rev = (SELECT value FROM counters WHERE name = 'message_rev') WHERE reply_to = NEW.id;
END;

CREATE TABLE IF NOT EXISTS tasks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    title       TEXT NOT NULL,
    description TEXT,
    assignee    TEXT,
    status      TEXT NOT NULL DEFAULT 'open',
    worktree    TEXT,
    worktree_node TEXT,
    note        TEXT,
    created_at  REAL NOT NULL,
    updated_at  REAL NOT NULL,
    team_id     INTEGER,
    attachments TEXT
);

-- A task's running thread: progress from its agent, questions and answers
-- from the owner. kind is 'comment' for an ordinary post; other kinds (a
-- ping for news) are drawn and limited differently.
CREATE TABLE IF NOT EXISTS task_comments (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id     INTEGER NOT NULL,
    author      TEXT NOT NULL,
    body        TEXT NOT NULL,
    created_at  REAL NOT NULL,
    attachments TEXT,
    kind        TEXT NOT NULL DEFAULT 'comment',
    -- The agents an owner's comment went to, a JSON list; NULL on older rows.
    readers     TEXT,
    -- The page's own id for a post, so a repeat adds nothing.
    client_id   TEXT,
    -- The comment of the same task this one answers.
    reply_to    INTEGER
);
CREATE INDEX IF NOT EXISTS idx_task_comments_task ON task_comments(task_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_task_comments_client
    ON task_comments(author, client_id) WHERE client_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS teams (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    queen       TEXT,
    created_at  REAL NOT NULL,
    position    REAL NOT NULL DEFAULT 0
);

DROP TABLE IF EXISTS board_reads;
DROP TABLE IF EXISTS board_posts;

CREATE TABLE IF NOT EXISTS meta (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nodes (
    name        TEXT PRIMARY KEY,
    token_hash  TEXT,
    created_at  REAL NOT NULL,
    last_seen   REAL,
    version     TEXT,
    tmux_server TEXT,
    harnesses   TEXT,
    code        TEXT
);

CREATE TABLE IF NOT EXISTS service_senders (
    name       TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE
);

-- Which team's queen a service may message besides the owner. Only the owner
-- gives one. It ends with the service or the team.
CREATE TABLE IF NOT EXISTS service_grants (
    name       TEXT NOT NULL,
    team_id    INTEGER NOT NULL,
    PRIMARY KEY (name, team_id)
);

-- Bundles already taken in, so importing the same export twice does not
-- duplicate its tasks and history.
CREATE TABLE IF NOT EXISTS imports (
    source_id   TEXT PRIMARY KEY,
    node        TEXT NOT NULL,
    imported_at REAL NOT NULL,
    report      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_deps (
    task_id     INTEGER NOT NULL,
    depends_on  INTEGER NOT NULL,
    PRIMARY KEY (task_id, depends_on)
);

-- What each agent says it is doing ("source" agent), or what its harness
-- wrote into the tmux pane title ("title"). Newest row is the current one.
CREATE TABLE IF NOT EXISTS summaries (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT NOT NULL,
    text        TEXT NOT NULL,
    source      TEXT NOT NULL,
    ts          REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_summaries_user_ts ON summaries(user_id, ts);

-- Where each agent was last seen running, unless Buzz stopped it there
-- (see db/sightings.py).
CREATE TABLE IF NOT EXISTS pane_sightings (
    user_id     TEXT PRIMARY KEY,
    node        TEXT,
    tmux_pane   TEXT NOT NULL,
    tmux_server TEXT,
    seen_at     REAL NOT NULL,
    settled     INTEGER NOT NULL DEFAULT 0  -- the pane's end was settled (reported, if there was open work)
);

-- Agents that cannot take their held messages now (see db/blockages.py).
CREATE TABLE IF NOT EXISTS blockages (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,  -- one blockage, also after a rename; never used again
    user_id      TEXT NOT NULL UNIQUE,
    blocked      REAL NOT NULL DEFAULT 0,     -- seconds it was seen blocked
    head         INTEGER NOT NULL,            -- the oldest message that waits
    why          TEXT,                        -- NULL: its machine is away, or Buzz stopped it
    down         REAL NOT NULL DEFAULT 0,     -- seconds it was seen not running, though Buzz did not stop it
    told_at      REAL,                        -- when the owner was told
    screen_saved INTEGER NOT NULL DEFAULT 0
);

-- One decision per stable blockage id. Never store terminal or model text.
CREATE TABLE IF NOT EXISTS unblock_looks (
    id INTEGER PRIMARY KEY, agent TEXT NOT NULL, started REAL NOT NULL,
    question TEXT NOT NULL, rule TEXT, key TEXT, result TEXT NOT NULL,
    updated REAL NOT NULL, called REAL, fallback REAL, failures TEXT
);
CREATE TABLE IF NOT EXISTS unblock_input (
    pane TEXT PRIMARY KEY, touched REAL NOT NULL
);

-- The newest snapshot each node posted, so a machine that lost its disk, or
-- never saved one, can still be restored from the hub (#546).
CREATE TABLE IF NOT EXISTS node_snapshots (
    node        TEXT PRIMARY KEY,
    -- The snapshot's own stamp, ISO 8601 with its offset, as restore writes it.
    taken_at    TEXT NOT NULL,
    snapshot    TEXT NOT NULL
);

-- Each time the hub typed /compact into an idle agent's pane (see
-- agent_swarm/idle_compact.py). The row is written before the typing, so a
-- crash cannot repeat it. result: sent, compacted, not confirmed, failed.
CREATE TABLE IF NOT EXISTS idle_compactions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT NOT NULL,
    flavor      TEXT NOT NULL,
    idle_since  REAL NOT NULL,
    tokens      INTEGER,
    claimed_at  REAL NOT NULL,
    result      TEXT NOT NULL,
    detail      TEXT,
    finished_at REAL
);
CREATE INDEX IF NOT EXISTS idx_idle_compactions_user ON idle_compactions(user_id, id);

-- The latest restart or switch of each agent, written before its pane is
-- respawned. Until the new harness registers from that pane (state
-- 'registered'), messages to the agent are held. generation counts launches
-- per agent; expected_session is the session id the launch resumes, when
-- the harness keeps it; expected_argv is the tokens the new foreground
-- process must carry (JSON list); resume_used is set once the one message
-- allowed before an agy resume registers has gone out. token is a random
-- value only the launched process gets (AGENT_SWARM_LAUNCH): a registration
-- counts only when it sends it back. respawned is set once the pane runs
-- (or may run) the new process.
CREATE TABLE IF NOT EXISTS launches (
    user_id     TEXT PRIMARY KEY,
    generation  INTEGER NOT NULL,
    kind        TEXT NOT NULL,
    node        TEXT,
    tmux_pane   TEXT NOT NULL,
    tmux_server TEXT,
    flavor      TEXT NOT NULL,
    expected_session TEXT,
    expected_argv TEXT,
    started_at  REAL NOT NULL,
    state       TEXT NOT NULL,
    registered_at REAL,
    resume_used INTEGER NOT NULL DEFAULT 0,
    token       TEXT NOT NULL,
    -- 0: not yet, or the hub stopped before it knew; 1: yes; 2: maybe (no answer).
    respawned   INTEGER NOT NULL DEFAULT 0,
    -- The harness registered from the launched pane without the token.
    untokened   INTEGER NOT NULL DEFAULT 0,
    -- The earlier launch, never registered, that this one replaced (JSON row).
    prior       TEXT,
    -- What the agent was before the switch (JSON of recipients.SESSION_FIELDS):
    -- the way back, see recipients.WAY_BACK. Later tries keep it.
    source      TEXT,
    -- The lineage `source` is a session of, and when the switch away from it
    -- began. Later tries keep both.
    source_lineage TEXT,
    switched_at REAL,
    -- A conversation that agy gets after its start (JSON, see held.first).
    first       TEXT
);

-- Source ids survive message retention and task deletion. A closed key
-- remains occupied so a later scan cannot bring back a dismissed item.
CREATE TABLE IF NOT EXISTS waiting_runs (
    run_id TEXT PRIMARY KEY,
    digest TEXT NOT NULL,
    through INTEGER NOT NULL,
    ts REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS waiting_token (
    id INTEGER PRIMARY KEY CHECK(id=1),
    digest TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS waiting_entries (
    owner_reopened INTEGER NOT NULL DEFAULT 0,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version INTEGER NOT NULL DEFAULT 1,
    source_agent TEXT NOT NULL,
    message_id INTEGER,
    task_id INTEGER,
    task_ids TEXT NOT NULL DEFAULT '[]',
    key TEXT NOT NULL,
    action_needed TEXT NOT NULL,
    created_at REAL NOT NULL,
    origin TEXT NOT NULL,
    added_by TEXT NOT NULL,
    reason TEXT,
    state TEXT NOT NULL DEFAULT 'open',
    maybe_answered INTEGER NOT NULL DEFAULT 0,
    reply_message_id INTEGER,
    closed_at REAL,
    closed_by TEXT,
    close_reason TEXT,
    UNIQUE(message_id, key)
);
CREATE UNIQUE INDEX IF NOT EXISTS waiting_task ON waiting_entries(task_id) WHERE state='open';
CREATE INDEX IF NOT EXISTS waiting_agent ON waiting_entries(source_agent, state);
CREATE INDEX IF NOT EXISTS waiting_state ON waiting_entries(state, closed_at);

-- Messages the owner pinned in the dashboard.
CREATE TABLE IF NOT EXISTS pins (
    message_id  INTEGER PRIMARY KEY,
    pinned_at   REAL NOT NULL
);
"""


# Columns added since the migrations up to f424a0b were removed: (table,
# column, definition). connect() adds each one a database lacks.
ADDED_COLUMNS = (
    ("waiting_entries", "owner_reopened", "INTEGER NOT NULL DEFAULT 0"),
    ("messages", "owner_seen", "INTEGER"),
    ("messages", "asks", "TEXT"),
    ("recipients", "effort", "TEXT"),
    ("recipients", "effort_pinned", "INTEGER NOT NULL DEFAULT 0"),
    ("messages", "requested_recipient", "TEXT"),
    ("messages", "rev", "INTEGER NOT NULL DEFAULT 0"),
    ("messages", "held_since", "REAL"),
    ("messages", "held_reason", "TEXT"),
    ("messages", "cancel_wanted", "INTEGER NOT NULL DEFAULT 0"),
    ("messages", "reminder", "INTEGER"),
    ("messages", "in_history", "INTEGER NOT NULL DEFAULT 0"),
    ("messages", "typed_at", "REAL"),
    ("messages", "from_phone", "INTEGER NOT NULL DEFAULT 0"),
    ("messages", "typed_text", "TEXT"),
    ("messages", "typed_session", "TEXT"),
    ("messages", "typed_flavor", "TEXT"),
    ("messages", "history_key", "TEXT"),
    ("messages", "history_wait", "INTEGER NOT NULL DEFAULT 0"),
    ("messages", "lineage", "TEXT"),
    ("messages", "sender_lineage", "TEXT"),
    ("messages", "sender_session", "TEXT"),
    ("recipients", "lineage", "TEXT"),
    ("recipients", "harness_process", "TEXT"),
    ("launches", "source", "TEXT"),
    ("launches", "source_lineage", "TEXT"),
    ("launches", "switched_at", "REAL"),
    ("launches", "first", "TEXT"),
    ("task_comments", "readers", "TEXT"),
    ("task_comments", "client_id", "TEXT"),
    ("task_comments", "reply_to", "INTEGER"),
    ("nodes", "code", "TEXT"),
    ("pane_sightings", "settled", "INTEGER NOT NULL DEFAULT 0"),
)


def _add_columns(conn: sqlite3.Connection) -> None:
    """Add the ADDED_COLUMNS an existing table lacks. A table that does not
    exist yet is left for SCHEMA to create."""
    for table, column, definition in ADDED_COLUMNS:
        have = {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}
        if have and column not in have:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
    conn.commit()


def _check_columns(conn: sqlite3.Connection) -> None:
    """Refuse a database that lacks a column SCHEMA names.

    `CREATE TABLE IF NOT EXISTS` leaves an existing table as it is, so a
    file from an older Buzz would otherwise fail later, in whichever query
    first names a missing column. The older column migrations were removed
    once every database had them; f424a0b is the last commit that has them.
    Columns newer than that are added by _add_columns, which runs first, so
    a database upgraded at f424a0b opens here.
    """
    fresh = sqlite3.connect(":memory:")
    try:
        fresh.executescript(SCHEMA)
        tables = [row[0] for row in fresh.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        missing = []
        for table in tables:
            want = {row[1] for row in fresh.execute(f"PRAGMA table_info({table})")}
            have = {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}
            # No columns: the table is not there yet, and SCHEMA creates it.
            if have:
                missing += [f"{table}.{col}" for col in sorted(want - have)]
    finally:
        fresh.close()
    if missing:
        raise RuntimeError(
            "this database is from an older Buzz and lacks " + ", ".join(missing)
            + "; open it once with Buzz at commit f424a0b to add them, then open it with this version"
        )

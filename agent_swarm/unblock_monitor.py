"""From a ten-minute blockage to one policy decision, or an owner notification."""
from __future__ import annotations

import threading
import time
from collections import deque

from . import db, nodes, stuck, unblock_judge as judge
from .db import unblock as store

LOOK_AFTER = 1200
VERIFY = 30
RUNNING = ("checking", "judging", "pressing")


class Monitor:
    def __init__(self, hub):
        self.hub = hub
        self.conn = hub.conn
        self.lock = threading.Lock()
        self.queue = deque()
        self.running = set()
        self.started = False

    def owner_input(self, recipient):
        store.touched(self.conn, recipient)

    def _start(self):
        threading.Thread(target=self._worker, name="buzz-unblock", daemon=True).start()

    def _worker(self):
        while True:
            with self.lock:
                if not self.queue:
                    self.started = False
                    return
                args = self.queue.popleft()
            ident = args[0]["id"]
            try:
                self._one(*args)
            except Exception:
                # Includes HTTP refusal, timeout and failure to read a node.
                # Exceptions from the terminal and provider are private.
                store.update(self.conn, ident, "ask: check interrupted")
            finally:
                with self.lock:
                    self.running.remove(ident)

    def _schedule(self, row, agent, setting, preflight):
        ident = row["id"]
        with self.lock:
            if ident in self.running:
                return
            if len(self.running) >= store.LIMIT:
                store.update(self.conn, ident, "ask: queue full")
                return
            start = not self.started
            self.started = True
            self.running.add(ident)
            self.queue.append((row, agent, setting, preflight))
        if start:
            self._start()

    def due(self, agents, rows, now):
        """Decisions run outside monitor ticks. Only finished asks may be grouped."""
        setting = store.setting(self.conn)
        by_id = {r["id"]: r for r in rows}
        events = store.active(self.conn)
        for ident, event in events.items():
            status = event["result"]
            if status in RUNNING:
                with self.lock:
                    if ident in self.running:
                        continue
                store.update(self.conn, ident, "ask: interrupted")
            elif status == "verifying":
                if ident not in by_id:
                    # A sleeping node is not success.
                    if ident not in {r["id"] for r in db.blockages(self.conn).values()}:
                        store.update(self.conn, ident, "cleared")
                elif now - event["updated"] >= VERIFY:
                    store.update(self.conn, ident, "ask: still blocked")
            elif status == "eligible" and ident not in by_id:
                if ident not in {r["id"] for r in db.blockages(self.conn).values()}:
                    store.update(self.conn, ident, "cleared before look")
        if not setting:
            return rows
        for row in rows:
            if row["blocked"] < stuck.LINE_AFTER:
                continue
            ident = row["id"]
            event = events.get(ident)
            if event is None and store.claim(self.conn, row):
                self._schedule(row, agents[row["user_id"]], setting, True)
            elif event and event["result"] == "eligible" and row["blocked"] >= LOOK_AFTER:
                self._schedule(row, agents[row["user_id"]], setting, False)
        events = store.active(self.conn)
        return [dict(r, why=events[r["id"]]["question"]) for r in rows
                if r["id"] in events and events[r["id"]]["result"].startswith("ask:")]

    def _one(self, row, agent, setting, preflight):
        hub, conn, ident, user = self.hub, self.conn, row["id"], row["user_id"]
        node = hub.node_of(agent)

        def finish(result, **details):
            store.update(conn, ident, result, **details)

        def current():
            r = db.get_recipient(conn, user)
            block = db.blockages(conn).get(user)
            head = db.held_heads(conn).get(user)
            return (not hub.drain_stop.is_set() and store.setting(conn) == setting
                    and node and hub.node_of(agent) is node and hub.same_agent(r, agent)
                    and all(r.get(k) == agent.get(k) for k in ("registered_at", "lineage", "agent_id", "flavor", "model"))
                    and not hub.pending_launch(user) and not store.recently_touched(conn, agent)
                    and head and head["head"] == row["head"] and not stuck.away(head["reason"])
                    and not stuck.says_nothing(head["reason"]) and block and block["id"] == ident
                    and block["why"] and block["told_at"] is None)

        policy = judge.policy()
        if not policy or not current():
            return finish("ask: no policy or no safe input")
        target = (agent["tmux_pane"], agent["tmux_server"], agent["flavor"], agent["agent_id"], agent["model"])
        offer = node.unblock_offer(*target)
        if not offer.key:
            return finish("ask: owner decision", question=offer.question)
        if preflight:
            return finish("eligible", question=offer.question)
        if not current() or policy != judge.policy():
            return finish("ask: changed before look")
        if not store.reserve(conn, ident):
            return finish("ask: hourly limit")
        store.update(conn, ident, "judging", question=offer.question)
        data = judge.request(policy, offer.prompt, agent["model"])
        try:
            answer = judge.claude(data)
        except (OSError, TimeoutError):
            answer = judge.Failure("timeout")
        if isinstance(answer, judge.Failure):
            store.failed(conn, ident, "Claude", answer.category)
            if not (current() and policy == judge.policy() and node.unblock_offer(*target) == offer
                    and current() and store.reserve(conn, ident, fallback=True)):
                return finish("ask: judge unavailable")
            answer = judge.pi(data)
        if isinstance(answer, judge.Failure):
            store.failed(conn, ident, "Pi", answer.category)
            return finish("ask: judge unavailable")
        if answer is None:
            return finish("ask: judge unavailable")
        choice = judge.parse(answer)
        if choice != (offer.rule, offer.key):
            return finish("ask: no matching decision", rule="ask")

        def dispatch():
            if not current() or policy != judge.policy():
                return nodes.Result("failed")
            store.update(conn, ident, "pressing", rule=offer.rule, key=offer.key)
            ok = node.unblock_choose(*target, offer.stamp, offer.rule, offer.key)
            return nodes.Result("ok" if ok else "unknown")

        outcome = hub.type_into(agent, node, dispatch)
        if outcome.status != "ok":
            return finish("ask: choice not confirmed")
        if offer.rule == "wait":
            return store.stopped_at_limit(conn, ident, {
                "sender": user, "recipient": "owner", "context": stuck.CONTEXT,
                "content": f"{user} reached a usage limit. Buzz chose Stop and wait.",
                "status": "delivered", "notify": stuck.FROM_HUB})
        finish("verifying")

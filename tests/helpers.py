"""Helpers shared by the test files."""


def register(client, pane="0:0.0", name=None, **fields) -> str:
    """Register an agent in a pane and return its handle.

    `name` asks for that handle; other fields go into the request as they
    are (model, flavor, agent_id, node). A field given as None is left out.
    """
    body = {"tmux_pane": pane, "requested_user": name, **fields}
    r = client.post("/register", json={k: v for k, v in body.items() if v is not None})
    assert r.status_code == 200, r.text
    return r.json()["user_id"]


def launches(client, monkeypatch, **said) -> list[str]:
    """A respawn starts a harness that registers at once with its launch's
    token, as the real one does. Returns the commands launched. `said`
    replaces what it registers with; a field given as None is left out."""
    from agent_swarm import db, tmux

    commands = []

    def respawn(pane, cwd=None, *, launch=None):
        commands.append(launch)
        conn = client.app.state.hub.conn
        user, = [r["user_id"] for r in db.list_recipients(conn) if r["tmux_pane"] == pane]
        row = db.held.launch(conn, user)
        register(client, pane, **{"flavor": row["flavor"], "agent_id": row["expected_session"] or "own-session",
                                  "launch": row["token"], **said})
        return True, None

    monkeypatch.setattr(tmux, "respawn_pane", respawn)
    return commands


def in_front(monkeypatch, pane: str, command: str) -> None:
    """A respawn succeeds, and then the pane shows `command`."""
    from agent_swarm import tmux

    table, respawned = tmux.pane_table(), []
    monkeypatch.setattr(tmux, "pane_table", lambda: {**table, pane: {
        **table[pane], **({"command": command} if respawned else {})}})
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: respawned.append(a) or (True, None))


def switch(client, user, **body):
    """Preview a switch and apply that plan, as the CLI and the dashboard do.
    A preview that is refused is sent all the same, for the refusal."""
    url = f"/agents/{user}/switch"
    seen = client.post(url, json={**body, "dry_run": True})
    fingerprint = seen.json()["plan"]["fingerprint"] if seen.status_code == 200 else None
    return client.post(url, json={**body, "fingerprint": fingerprint})

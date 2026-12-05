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

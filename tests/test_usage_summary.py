import httpx
from fastapi.testclient import TestClient

from agent_swarm.routes import usage
from agent_swarm.server import create_app

SOURCE = "http://usage.test/api/summary"
SUMMARY = {
    "providers": [
        {"id": "openai", "label": "OpenAI", "percent": 22, "resets_at": None, "severity": "normal",
         "fetched_at": "2026-11-30T14:05:00Z"},
        {"id": "google", "label": "Google", "percent": None, "resets_at": None,
         "severity": "normal", "error": "Weekly usage unavailable"},
    ],
    "fetched_at": "2026-11-30T14:00:00Z",
}


def test_usage_is_disabled_without_a_source(tmp_path, monkeypatch):
    monkeypatch.delenv("AGENT_SWARM_USAGE_URL", raising=False)
    app = create_app(tmp_path / "db.sqlite", monitor=False)
    owner = TestClient(app, client=("127.0.0.1", 40000))
    assert owner.get("/api/usage-summary").json() == {"providers": [], "configured": False}


def test_usage_is_owner_only_and_caches_success_and_failure(tmp_path, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_USAGE_URL", SOURCE)
    now = 1
    monkeypatch.setattr(usage, "monotonic", lambda: now)
    responses = iter([
        httpx.Response(503),
        httpx.Response(200, json=SUMMARY),
        httpx.Response(200, json={"providers": [{"percent": 101}]}),
        httpx.Response(200, json={**SUMMARY, "providers": []}),
    ])
    requests = []

    def respond(request):
        requests.append(request)
        return next(responses)

    client_type = httpx.AsyncClient
    transport = httpx.MockTransport(respond)
    monkeypatch.setattr(usage.httpx, "AsyncClient", lambda **kw: client_type(transport=transport, **kw))
    app = create_app(tmp_path / "db.sqlite", monitor=False)
    owner = TestClient(app, client=("127.0.0.1", 40000))
    token = owner.post("/nodes/laptop/token").json()["token"]
    node = TestClient(app, client=("100.64.0.9", 40000),
                      headers={"Authorization": f"Bearer {token}"})
    assert node.get("/api/usage-summary").status_code == 403
    assert not requests

    assert owner.get("/api/usage-summary").json() == {"providers": [], "error": "Usage summary unavailable"}
    now += usage.CACHE_SECONDS
    assert owner.get("/api/usage-summary").json() == SUMMARY
    assert owner.get("/api/usage-summary").json() == SUMMARY
    assert len(requests) == 2
    now += usage.CACHE_SECONDS
    assert owner.get("/api/usage-summary").json() == {**SUMMARY, "stale": True}
    assert owner.get("/api/usage-summary").json() == {**SUMMARY, "stale": True}
    assert len(requests) == 3
    now += usage.CACHE_SECONDS
    assert owner.get("/api/usage-summary").json() == {**SUMMARY, "providers": []}
    assert all(str(req.url) == SOURCE and "authorization" not in req.headers for req in requests)


def test_usage_forwards_only_gauge_fields_from_cached_limits():
    limit = {"label": "5-hour", "percent": None, "resets_at": None, "severity": "normal"}
    account = SUMMARY["providers"][0]
    body = {**SUMMARY, "providers": [{**account, "limits": [{**limit, "extra": "private"}]}]}
    result = usage.Summary.model_validate(body).model_dump(exclude_unset=True)
    assert result["providers"] == [{**account, "limits": [limit]}]
    assert usage.Summary.model_validate(SUMMARY).model_dump(exclude_unset=True) == SUMMARY

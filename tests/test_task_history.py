"""The dashboard's bounded lists and the full text behind them."""

import pytest


def _create(client, title, team=None):
    return client.post("/tasks", json={"title": title, "description": f"{title} details",
                                       "team_id": team}).json()["task"]["id"]


def _close(client, tid):
    response = client.patch(f"/tasks/{tid}", json={"status": "done", "note": f"verified {tid}"})
    assert response.status_code == 200


def test_compact_list_preserves_fields_and_can_restore_all_text(client):
    _create(client, "current")
    for i in range(3):
        _close(client, _create(client, f"closed {i}"))
    full = client.get("/tasks").json()["tasks"]
    short = client.get("/tasks?compact=true").json()["tasks"]
    assert len(short) == len(full) == 4
    ids = ",".join(str(t["id"]) for t in short if t.get("needs_text"))
    texts = client.get(f"/tasks/text?ids={ids}").json()["tasks"]
    assert len(texts) == 3
    for item, original in zip(short, full):
        if original["status"] == "done":
            assert "description" not in item and "note" not in item
            assert item.pop("needs_text")
            item.update(next(row for row in texts if row["id"] == item["id"]))
        assert item == original


@pytest.mark.parametrize("ids", ["", "0", "-1", "9" * 19, "a", "1,,2", "1," * 300 + "2"])
def test_task_text_rejects_bad_or_unbounded_lists(client, ids):
    assert client.get("/tasks/text", params={"ids": ids}).status_code == 422

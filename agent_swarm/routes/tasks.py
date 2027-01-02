"""Task management routes and assignment notifications."""

from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, HTTPException, Path, Query, Request
from pydantic import ConfigDict, Field

from .. import attachments, db
from ..db import push
from ..hub import OWNER, ActorFields, Hub, NOTE_GUIDANCE, read_json, snippet

# A task id in a path, bounded to SQLite's integer range: a larger one is a
# 422, not an overflow inside the query.
TaskId = Annotated[int, Path(ge=1, le=2**63 - 1)]
CommentId = Annotated[int | None, Query(ge=1, le=2**63 - 1)]


class TaskCreateReq(ActorFields):
    attachments: list[str] = Field(default_factory=list, max_length=attachments.MAX_PER_MESSAGE)
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1)
    description: str | None = None
    assignee: str | None = None
    team_id: int | None = None
    depends_on: list[int] | None = None


class TaskUpdateReq(ActorFields):
    model_config = ConfigDict(extra="forbid")

    status: Literal["open", "picked_up", "done"] | None = None
    title: str | None = Field(default=None, min_length=1)
    description: str | None = None
    assignee: str | None = None
    worktree: str | None = Field(default=None, min_length=1)
    worktree_node: str | None = Field(
        default=None,
        description="Machine the worktree path is on. The CLI sends its own node; "
        "omitted means the server's own.",
    )
    team_id: int | None = None
    depends_on: list[int] | None = None
    note: str | None = Field(
        default=None,
        description="How to verify the finished work: how to use it if it is a "
        "feature, how to reproduce if it is a fix, and where to look. Required "
        "to close a task, and kept on the task so it can be read later.",
    )


# A thread post can be long (a progress report, a plan); a message stays short.
MAX_COMMENT_LENGTH = 20_000


class TaskCommentReq(ActorFields):
    model_config = ConfigDict(extra="forbid")

    body: str = Field(min_length=1, max_length=MAX_COMMENT_LENGTH)
    attachments: list[str] = Field(default_factory=list, max_length=attachments.MAX_PER_MESSAGE)
    # The owner's alone: an agent's comment goes to nobody.
    to: Literal["assignee", "queen", "assignee_queen", "thread", "team", "nobody", "author"] | None = Field(
        default=None,
        description="Owner only: which agents get the comment. The hub works out who they are. "
        "'queen' leads the task's team, or the assignee's team when the task has none. "
        "'author' wrote the comment in reply_to, and is the default for a reply.",
    )
    client_id: str | None = Field(
        default=None, min_length=1, max_length=60,
        description="Owner only: the page's own id for the comment, so a repeat adds and sends nothing twice.",
    )
    reply_to: int | None = Field(
        default=None, ge=1, le=2**63 - 1, description="The comment of the same task that this one answers.",
    )


# Agents one comment is delivered to at the same time.
COMMENT_DELIVERIES = 8


def comment_message(task_id: int, body: str, readers: list[str], original: dict | None = None,
                    left_out: str | None = None) -> str:
    """The message an owner comment becomes in the assignee's pane.

    It quotes the comment and asks for the answer on the thread, so the
    exchange stays with the task rather than in chat. The task's title is
    left out: an agent can edit it, and this message is signed by the owner.
    With several readers it names them, so each knows who else was asked.
    `left_out` has the task while only the queen gets the comment: the queen is
    told, or it would think that agent knows.
    A reply names its `original` comment and how that starts, on one line.
    """
    to = f" (to {', '.join(readers)})" if len(readers) > 1 else ""
    if left_out:
        to = f", to you as queen ({left_out} has the task and did not get this)"
    reply = (f', in reply to comment {original["id"]} by {original["author"]}: "{snippet(original["body"], 200)}" '
             f"(buzz task-comments {task_id} shows all of it).\n\nThe owner says:" if original else ":")
    quoted = "\n".join(f"> {line}" if line else ">" for line in body.splitlines())
    return (
        f"The owner commented on task #{task_id}{to}{reply}\n\n{quoted}\n\n"
        f"Reply on the task thread, not in chat: buzz task-comment {task_id} --message \"...\""
    )


# The owner's "ping for update": one per task in this many seconds.
PING_INTERVAL = 10 * 60
PING_TEXT = ("Please post a short status update on this task: what is done, "
             "what is next, and anything blocking you.")


def _pinged_recently(last_ping_at: float) -> HTTPException:
    wait = last_ping_at + PING_INTERVAL - time.time()
    return HTTPException(
        status_code=429, headers={"Retry-After": str(max(1, int(wait) + 1))},
        detail={"error": "pinged recently", "last_ping_at": last_ping_at},
    )


def register_routes(app: FastAPI, hub: Hub) -> None:
    def _notify_assignment(task: dict, actor: str):
        def team_line(user_id: str) -> str:
            """Which team to report progress to, unless the assignee is its queen.

            The queen counts even when she is offline: she is who to report to.
            The other members are left to `buzz team`.
            """
            recipient = db.get_recipient(hub.conn, user_id)
            team = recipient and recipient.get("team_id") and db.get_team(hub.conn, recipient["team_id"])
            if not team or team.get("queen") == user_id:
                return ""
            if team.get("queen"):
                return f" Team '{team['name']}'; queen {team['queen']}: report progress to them."
            return f" Team '{team['name']}' (no queen)."

        tid = task["id"]
        hint = (
            f"Where relevant, work on branch task/{tid} in its own git worktree. "
            f"Start: buzz task-update {tid} --status picked_up (add --worktree "
            f"/absolute/path if you use one). "
            f"Keep `buzz status` current (\"testing #{tid}\", \"waiting on "
            f"review\"); end with \"done: #{tid}\". Close: buzz task-update {tid} "
            f"--status done --note \"...\" (the note is required). "
            f"Post progress on the task's thread: buzz task-comment {tid} --message \"...\"."
        )
        content = f"You are assigned task #{task['id']}: {task['title']}."
        if task.get("description"):
            content += f" Details: {task['description']}."
        content += f" {hint}{team_line(task['assignee'])}"
        try:
            hub.deliver_as(actor, task["assignee"], content, f"task #{task['id']}", task.get("attachments") or [])
        except HTTPException:
            pass  # assignee validated by callers; pane may still be gone

    def _notify_team_assignment(task: dict, actor: str):
        team = db.get_team(hub.conn, task["team_id"])
        if team is None:
            return
        context = f"task #{task['id']}"
        detail = f" Details: {task['description']}." if task.get("description") else ""
        if team["queen"]:
            content = (
                f"Task #{task['id']} for your team '{team['name']}': "
                f"{task['title']}.{detail} As queen, parcel it out with buzz "
                f"task-update {task['id']} --assignee <member>, then keep an eye on it."
            )
            targets = [team["queen"]]
        else:
            content = (
                f"Task #{task['id']} for your team '{team['name']}' (no queen yet): "
                f"{task['title']}.{detail} Whoever takes it: buzz task-update "
                f"{task['id']} --assignee <yourself>."
            )
            targets = team["members"]
        for target in targets:
            try:
                hub.deliver_as(actor, target, content, context, task.get("attachments") or [])
            except HTTPException:
                pass  # membership validated; a pane may still be gone

    def _require_registered_assignee(assignee: str | None):
        if assignee and db.get_recipient(hub.conn, assignee) is None:
            raise HTTPException(
                status_code=404,
                detail={"error": "assignee not registered", "assignee": assignee},
            )

    def _require_known_team(team_id: int | None):
        if team_id is not None and db.get_team(hub.conn, team_id) is None:
            raise HTTPException(
                status_code=404,
                detail={"error": "unknown team", "team_id": team_id},
            )

    @app.get("/tasks/{task_id}/comments")
    def task_comments(
        task_id: TaskId,
        limit: Annotated[int | None, Query(ge=0, le=200)] = None,
        before: CommentId = None,
        after: CommentId = None,
        around: CommentId = None,
        seen: CommentId = None,
    ):
        """The whole thread (the CLI), or with `limit` one part of it (the page)."""
        places = [p for p in (before, after, around) if p is not None]
        if len(places) > 1 or (places and limit is None):
            raise HTTPException(status_code=422, detail={"error": "give one of before, after and around, with a limit"})
        thread = db.task_thread(hub.conn, task_id, limit, before=before, after=after, around=around, seen=seen)
        if thread is None:
            raise HTTPException(status_code=404, detail={"error": "unknown task"})
        return read_json(thread)

    @app.post("/tasks/{task_id}/comments", status_code=201)
    def task_comment(task_id: TaskId, req: TaskCommentReq, request: Request):
        actor = hub.actor(request, req)
        body = req.body.strip()
        if not body:
            raise HTTPException(status_code=422, detail={"error": "a comment needs a body"})
        unknown = [name for name in req.attachments if attachments.resolve(hub.attachments_root, name) is None]
        if unknown:
            raise HTTPException(status_code=400, detail={"error": "unknown attachment", "attachments": unknown})
        # Only the owner's comments go anywhere. An agent's comment is read on
        # the dashboard, so an agent answering on the thread starts no loop.
        if actor != OWNER and (req.to or req.client_id):
            raise HTTPException(status_code=403, detail={"error": "only the owner chooses who gets a comment"})
        if req.to == "author" and req.reply_to is None:
            raise HTTPException(status_code=422, detail={"error": "'author' needs reply_to"})
        to = (req.to or ("author" if req.reply_to else "assignee")) if actor == OWNER else "nobody"
        try:
            comment = db.add_task_comment(hub.conn, task_id, actor, body, req.attachments, to=to,
                                          client_id=req.client_id, reply_to=req.reply_to)
        except db.CommentMismatch as exc:
            raise HTTPException(status_code=409, detail={"error": "that client_id belongs to another comment"}) from exc
        except db.NoSuchComment as exc:
            raise HTTPException(status_code=422, detail={"error": f"task #{task_id} has no comment {exc}"}) from exc
        if comment is None:
            raise HTTPException(status_code=404, detail={"error": "unknown task"})
        readers = comment["readers"]
        original = db.task_comment(hub.conn, comment["reply_to"]) if comment["reply_to"] else None

        kinds = db.comment_readers(hub.conn, task_id)
        left_out = next((a for a in kinds["assignee"] if a not in readers), None) if kinds and readers == kinds["queen"] else None

        phone = actor == OWNER and push.from_phone(hub.conn, request)

        def deliver(reader: str) -> dict:
            # The message itself asks for the answer on the thread, so the usual
            # "reply with buzz send --to owner" reminder is left off. The id
            # makes a repeated post report the message each agent already has,
            # with the text it had: the task may have changed hands since.
            client_id = f"task-comment:{comment['id']}:{reader}"
            sent = db.message_by_client_id(hub.conn, OWNER, client_id)
            text = sent["content"] if sent else comment_message(task_id, body, readers, original, left_out)
            try:
                delivery = hub.deliver_as(
                    OWNER, reader, text, f"task #{task_id}", req.attachments,
                    client_id=client_id, owner_reply_reminder=False, from_phone=phone,
                )
            except HTTPException as exc:
                delivery = {"ok": False, "status": "failed", "delivery_error": exc.detail}
            return {**delivery, "recipient": reader}

        # At the same time: one agent's slow pane must not hold up the others.
        with ThreadPoolExecutor(COMMENT_DELIVERIES) as pool:
            deliveries = list(pool.map(deliver, readers))
        return {"ok": True, "comment": comment, "deliveries": deliveries}

    @app.post("/tasks/{task_id}/ping", status_code=201)
    def task_ping(task_id: TaskId, _: None = Depends(hub.require_owner)):
        """Ask whoever holds a picked-up task for a status update on its thread.

        The ping is an owner comment of kind 'ping', delivered like any owner
        comment. It is refused, and nothing is stored, when the task is not
        picked up, when the agent is offline, or within PING_INTERVAL of the
        last ping, so the thread only shows pings that were sent.

        The first checks give a quick answer and pick the agent whose pane is
        looked at; that look is node I/O, so no lock is held across it. The
        write then checks the task again in its own transaction (see
        db.add_task_ping), so an edit or another ping in between is refused.
        """
        task = db.get_task(hub.conn, task_id)
        if task is None:
            raise HTTPException(status_code=404, detail={"error": "unknown task"})
        if task["status"] != "picked_up":
            raise HTTPException(status_code=409, detail={"error": "only a picked-up task can be pinged"})
        # The same reader add_task_comment picks: the assignee, else the team's queen.
        reader = task["assignee"]
        if not reader and task["team_id"] is not None:
            reader = (db.get_team(hub.conn, task["team_id"]) or {}).get("queen")
        if not reader:
            raise HTTPException(status_code=409, detail={"error": "nobody holds this task"})
        if task["last_ping_at"] is not None and time.time() - task["last_ping_at"] < PING_INTERVAL:
            raise _pinged_recently(task["last_ping_at"])
        recipient = db.get_recipient(hub.conn, reader)
        node = hub.node_of(recipient) if recipient else None
        reason = hub.offline(recipient, node, hub.try_snapshot(node)) if recipient else "not registered"
        if reason:
            raise HTTPException(
                status_code=409, detail={"error": f"{reader} is offline", "detail": reason, "recipient": reader},
            )
        try:
            comment = db.add_task_ping(hub.conn, task_id, OWNER, PING_TEXT, reader, PING_INTERVAL)
        except db.PingRefused as refused:
            if refused.reason == "recent":
                raise _pinged_recently(refused.last_ping_at) from refused
            if refused.reason == "unknown task":
                raise HTTPException(status_code=404, detail={"error": "unknown task"}) from refused
            raise HTTPException(status_code=409, detail={
                "error": "the task changed; reload it and ping again",
                "detail": "it is no longer picked up, or someone else holds it",
            }) from refused
        try:
            delivery = hub.deliver_as(
                OWNER, reader, comment_message(task_id, PING_TEXT, [reader]), f"task #{task_id}",
                owner_reply_reminder=False,
            )
        except HTTPException as exc:
            delivery = {"ok": False, "status": "failed", "delivery_error": exc.detail}
        delivery["recipient"] = reader
        return {"ok": True, "comment": comment, "delivery": delivery}

    @app.get("/tasks")
    def tasks_list(compact: bool = False):
        tasks = db.list_tasks(hub.conn)
        if compact:
            for t in tasks:
                if t["status"] == "done":
                    description = t.pop("description", None)
                    note = t.pop("note", None)
                    if description or note:
                        t["needs_text"] = True
        return read_json({"tasks": tasks})

    @app.get("/tasks/text")
    def tasks_text(ids: str = Query(..., max_length=6000, pattern=r"^[0-9]+(,[0-9]+)*$")):
        values = ids.split(",")
        if len(values) > 300 or any(len(v) > 19 or not 1 <= int(v) <= 2**63 - 1 for v in values):
            raise HTTPException(status_code=422, detail="Expected up to 300 task ids")
        return read_json({"tasks": db.task_texts(hub.conn, [int(v) for v in values])})

    # Every task id, for the dashboard to link "#N" only when task N exists.
    # GET /tasks has the same ids but weighs megabytes.
    @app.get("/tasks/ids")
    def tasks_ids():
        return read_json({"ids": db.task_ids(hub.conn)})

    @app.get("/tasks/{task_id}")
    def tasks_get(task_id: TaskId):
        task = db.get_task(hub.conn, task_id)
        if task is None:
            raise HTTPException(status_code=404, detail={"error": "unknown task"})
        return read_json({"task": task})

    @app.post("/tasks")
    def tasks_create(req: TaskCreateReq, request: Request):
        actor = hub.actor(request, req)
        _require_registered_assignee(req.assignee)
        _require_known_team(req.team_id)
        if not req.title.strip():
            raise HTTPException(status_code=400, detail={"error": "task title is required"})
        unknown = [name for name in req.attachments if attachments.resolve(hub.attachments_root, name) is None]
        if unknown:
            raise HTTPException(status_code=400, detail={"error": "unknown attachment", "attachments": unknown})
        try:
            task = db.create_task(
                hub.conn, req.title.strip(), req.description, req.assignee or None, req.team_id,
                attachments=req.attachments, depends_on=req.depends_on,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail={"error": str(exc)}) from exc
        if task["assignee"]:
            _notify_assignment(task, actor)
        elif task["team_id"]:
            _notify_team_assignment(task, actor)
        return {"ok": True, "task": task}

    @app.delete("/tasks/{task_id}")
    def tasks_delete(task_id: TaskId, _: None = Depends(hub.require_owner)):
        try:
            removed = db.delete_task(hub.conn, task_id)
        except ValueError as exc:
            raise HTTPException(status_code=409, detail={"error": str(exc)}) from exc
        if not removed:
            raise HTTPException(status_code=404, detail={"error": "unknown task"})
        return {"ok": True}

    @app.patch("/tasks/{task_id}")
    def tasks_update(task_id: TaskId, req: TaskUpdateReq, request: Request):
        actor = hub.actor(request, req)
        before = db.get_task(hub.conn, task_id)
        if before is None:
            raise HTTPException(status_code=404, detail={"error": "unknown task"})
        kwargs = {}
        if req.status is not None:
            kwargs["status"] = req.status
        if req.title is not None:
            if not req.title.strip():
                raise HTTPException(status_code=422, detail={"error": "a task needs a title"})
            kwargs["title"] = req.title.strip()
        if "description" in req.model_fields_set:
            kwargs["description"] = (req.description or "").strip() or None
        if "assignee" in req.model_fields_set:
            _require_registered_assignee(req.assignee)
            kwargs["assignee"] = req.assignee or None
        if "team_id" in req.model_fields_set:
            _require_known_team(req.team_id)
            kwargs["team_id"] = req.team_id
        if "worktree" in req.model_fields_set:
            kwargs["worktree"] = req.worktree
            kwargs["worktree_node"] = req.worktree_node or hub.fleet.local.name
        if "note" in req.model_fields_set:
            kwargs["note"] = (req.note or "").strip() or None
        if "depends_on" in req.model_fields_set:
            kwargs["depends_on"] = req.depends_on or []
        try:
            task = db.update_task(hub.conn, task_id, **kwargs)
        except db.TaskNoteRequired as exc:
            raise HTTPException(status_code=422, detail={"error": str(exc), "note": NOTE_GUIDANCE}) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail={"error": str(exc)}) from exc
        if task is None:
            raise HTTPException(status_code=404, detail={"error": "unknown task"})
        # A new holder hears about it; a task that comes to a team with no
        # holder (newly filed, or handed back) goes to the queen.
        if task["assignee"] and task["assignee"] != before["assignee"]:
            _notify_assignment(task, actor)
        elif task["team_id"] and not task["assignee"] and (
                task["team_id"] != before["team_id"] or before["assignee"]):
            _notify_team_assignment(task, actor)
        return {"ok": True, "task": task}

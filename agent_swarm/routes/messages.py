"""Messaging, chat history, and attachment routes."""

from __future__ import annotations

import asyncio
import logging
import re
import time
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, ConfigDict, Field

from .. import attachments, db, service_credentials
from .waiting import Id, offer
from ..db import decisions, messages as message_store, push, questions, services
from ..db.waiting import asks as ends_with_question
from ..hub import ActorFields, HELD_QUEUED, Hub, OWNER, Replayed, read_json

log = logging.getLogger(__name__)


class PinReq(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pinned: bool


ATTACHMENTS_FIELD = dict(
    default_factory=list,
    max_length=attachments.MAX_PER_MESSAGE,
    description="Names returned by POST /attachments. The dashboard shows "
    "them under the message; a recipient agent gets each as an absolute file "
    "path appended to the message.",
)


class SendReq(ActorFields):
    asks: str | None = None
    replaces: int | None = None
    model_config = ConfigDict(extra="forbid")

    recipient: str = Field(min_length=1)
    content: str = ""
    reply_to: int | None = Field(default=None, gt=0)
    context: str | None = None
    attachments: list[str] = Field(**ATTACHMENTS_FIELD)


class OwnerSendReq(BaseModel):
    seen_message_id: Id | None = None
    model_config = ConfigDict(extra="forbid")

    recipient: str = Field(min_length=1)
    content: str = ""
    reply_to: int | None = Field(default=None, gt=0)
    context: str | None = None
    attachments: list[str] = Field(**ATTACHMENTS_FIELD)
    client_id: str | None = Field(
        default=None, min_length=1, max_length=100,
        description="The dashboard's own id for this message. Sending the same "
        "id again (a retry after a lost answer) returns the first attempt's "
        "outcome instead of delivering a second copy.",
    )


class OwnerCancelReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_id: str = Field(min_length=1, max_length=100)


class NotifyReq(ActorFields):
    asks: str | None = None
    replaces: int | None = None
    model_config = ConfigDict(extra="forbid")

    content: str = Field(min_length=1, max_length=db.MAX_TEXT_LENGTH)
    context: str | None = None


class ServiceRegistration(ActorFields):
    model_config = ConfigDict(extra="forbid")

    token_hash: str = Field(pattern=r"^[a-f0-9]{64}$")


class ServiceGrant(ActorFields):
    model_config = ConfigDict(extra="forbid")

    team: str = Field(min_length=1)
    revoke: bool = False


SERVICE_CANNOT_READ = "a svc: sender is a program that only sends; it cannot read a reply"


class ServiceMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(pattern=f"^{service_credentials.NAME_PATTERN}$")
    recipient: str
    content: str = Field(min_length=1, max_length=64 * 1024)
    context: str | None = Field(default=None, max_length=db.MAX_TEXT_LENGTH)
    notify: bool = False


def with_question(content: str, asks: str | None) -> str:
    """The chat and notification must carry the question even when the list is full."""
    if not asks or not asks.strip():
        return content
    question = asks.strip()
    if not content.strip():
        return question

    def words(text):
        return re.sub(r"[\s*`_~#>]+", "", text.casefold())

    # Require a sentence boundary, so "Do not run?" cannot hide "Run?".
    label = words(question)
    if question in content and not label:
        return content
    if label and (any(words(line) == label for line in content.splitlines())
                  or re.search(r"(?:^|[.!?:。！？])" + re.escape(label) + r"(?=$|[.!?。！？]|(?<=[.!?。！？]))",
                               words(content))):
        return content
    return f"{content.rstrip()}\n\n**Question: {question}**"


def register_routes(app: FastAPI, hub: Hub) -> None:
    def _reply_original(reply_to: int | None) -> dict | None:
        if reply_to is None:
            return None
        original = db.get_message(hub.conn, reply_to)
        if original is None:
            raise HTTPException(status_code=422, detail={"error": f"no message {reply_to}"})
        return original

    def _checked_content(content: str, files: list[str]) -> str:
        """The message text, refusing an empty message or an unknown file."""
        content = content.strip()
        if not content and not files:
            raise HTTPException(
                status_code=422, detail={"error": "message needs text or an image"}
            )
        unknown = [name for name in files if attachments.resolve(hub.attachments_root, name) is None]
        if unknown:
            raise HTTPException(
                status_code=400,
                detail={"error": "unknown attachment", "attachments": unknown},
            )
        return content

    def _queen_target(spec: str) -> tuple[str, dict | None]:
        """Resolve a `queen:<team>` recipient to the team's current queen.

        <team> is a team id or a name, case-insensitive. Any other recipient
        passes through unchanged. Nothing is stored for a team that cannot be
        resolved: there is no agent to attach the message to.
        """
        if not spec.lower().startswith("queen:"):
            return spec, None
        team = hub.find_team(spec[len("queen:"):].strip())
        if not team["queen"]:
            raise HTTPException(status_code=409, detail={
                "error": "team has no queen", "team": team["name"], "team_id": team["id"]})
        return team["queen"], {"id": team["id"], "name": team["name"]}

    def check_question(mid, asks, notify):
        row = hub.conn.execute("SELECT asks,notify FROM messages WHERE id=?", (mid,)).fetchone()
        if not row or tuple(row) != (asks, notify):
            raise decisions.Conflict("client id already used with another question or send type")

    def reply_hint(sender):
        """How a worker answers what the owner wrote in the last day, if anything."""
        last = questions.owners_last(hub.conn, sender)
        if last and time.time() - last["ts"] < 86400:
            return (f"If this answers the owner's message {last['id']}, send it again with buzz send --to owner "
                    f"--reply-to {last['id']}")

    def hints(sender, content, asks, mid, replaces=None):
        lines, more = [], {}
        if asks is not None and not hub.conn.execute(
                "SELECT 1 FROM waiting_entries WHERE message_id=? AND origin IN ('agent','notify')", (mid,)).fetchone():
            try:
                decisions.plain(asks)
            except ValueError:
                lines.append("Message delivered. Question not added: use one plain line of up to 320 characters.")
            else:
                lines.append(f"Message delivered. Question not added: limit {decisions.MAX_OPEN}. Close settled ones with buzz waiting.")
        elif asks and offer(asks):
            lines.append("Use --asks for a decision you need, not a courtesy offer.")
        worker = questions.queen_of(hub.conn, sender)
        if not asks and worker and not questions.answers_owner(hub.conn, sender, mid):
            if ends_with_question(content):
                lines.append("The owner's list does not show this question. Ask your queen: "
                             f'buzz send --to-queen {worker["team_id"]} --message "..."')
                if line := reply_hint(sender):
                    lines.append(line + ".")
        elif not asks and content.rstrip().endswith("?"):
            lines.append('For a decision, add --asks "One question?" to send or notify.')
        gone = decisions.replaced(hub.conn, mid) if asks else {}
        # The same short words can be another decision, and only the agent knows.
        if equal := [f"{ident} (message {old})" if old else str(ident) for ident, old in gone.items() if ident != replaces]:
            lines.append(f"This took the place of your question {', '.join(equal)}, which had the same text. "
                         "If that was another decision, ask it again and name its subject.")
        if replaces is not None and replaces not in gone:
            lines.append(f"Question {replaces} was not replaced: that needs --asks and an open question of your own.")
        if asks is not None and (others := decisions.others(hub.conn, sender, mid)):
            more["other_open_questions"] = others
            lines.append("You have other open questions. Close each one that is settled or that asks the same as this one.")
        elif hint := decisions.hint(hub.conn, sender):
            lines.append(hint)
        return {**({"hint": " ".join(lines)} if lines else {}), **more}

    def ask_queen(sender, req, client_id=None, original=None) -> tuple[dict | None, str]:
        """Give a worker's question for the owner to its queen: (the answer to
        the worker, ""). (None, why) when the owner gets it, as do all other messages.

        A repeated client id goes where the first attempt went.
        """
        if not (req.asks or "").strip():
            return None, ""
        files, reply_to = getattr(req, "attachments", []), original and original["id"]
        content = _checked_content(with_question(req.content, req.asks), files)
        if "\0" in content:
            raise HTTPException(status_code=422, detail="message text must contain no NUL characters")
        context = f"question for the owner from {sender}" + (f" · {req.context}" if req.context else "")
        if earlier := client_id and db.message_by_client_id(hub.conn, sender, client_id):
            if earlier["recipient"] == OWNER:
                return None, ""
            check_question(earlier["id"], req.asks, False)
            queen = earlier["recipient"]
            hub.require_same(earlier, earlier.get("requested_recipient") or queen, content, context, files, reply_to)
            mid, status, err = hub.replayed(earlier)
        else:
            worker = questions.queen_of(hub.conn, sender)
            if (not worker or questions.answers_owner(hub.conn, sender, reply_to=reply_to)
                    or decisions.again(hub.conn, sender, req.asks, req.replaces)):
                return None, ""
            queen = worker["queen"]
            row = db.get_recipient(hub.conn, queen)
            node = hub.node_of(row)
            if reason := hub.offline(row, node, hub.try_snapshot(node, fresh=True)):
                return None, (f"This went to the owner: your queen {queen} cannot be reached "
                              f"({reason.removeprefix('recipient offline: ')}).")
            mid, status, err = hub.enqueue(sender, row, context, content, files, client_id, original, asks=req.asks)
            if status == "held" and (row := db.get_recipient(hub.conn, queen)):
                node = hub.node_of(row)
                if reason := hub.offline(row, node, hub.try_snapshot(node, fresh=True)):
                    # It stopped since the check. If the hub types it right now, wait for how that ends.
                    db.held.cancel(hub.conn, mid)
                    mid, status, err = hub.replayed(hub.withdrawn(mid))
                    if status == "cancelled":  # by the hub, not by the owner
                        db.set_message_status(hub.conn, mid, status, err := reason)
        if status in ("failed", "cancelled"):
            said = [f"NOT delivered to your queen {queen}, and the owner did not get it. Send it again."]
        else:
            said = [f"Your queen {queen} has this question, not the owner. {queen} answers you or asks the owner; "
                    f"ask {queen} if you need to ask again."]
            if status == "unknown":
                said = [f"This went to your queen {queen}, not to the owner, but Buzz does not know if it arrived. Ask {queen}."]
            elif status != "delivered":
                said.append(f"It is not typed for {queen} yet (see delivery_error); do not send it again.")
            if line := reply_hint(sender):
                said.append(f"{line}, and tell {queen} that it is settled.")
        if req.replaces is not None:
            said.append(f"Question {req.replaces} was not replaced: it is not an open question of your own.")
        return {"ok": status == "delivered", "status": status, "message_id": mid, "delivery_error": err,
                "recipient": queen, "hint": " ".join(said)}, ""

    def own_context(context):
        """The hub's alerts, in an agent's name, go past its queen: no agent may send one."""
        if context in questions.ALERTS:
            raise HTTPException(status_code=422, detail=f"nothing was sent: only the hub uses the context {context!r}. "
                                                        "Send it again with another --context, or without one")

    def to_owner(result: dict, why: str) -> dict:
        """The answer to the sender, with the reason why its queen did not get the question."""
        return {**result, "hint": f"{why} {result.get('hint', '')}".strip()} if why else result

    def _notify(sender: str, content: str, context: str | None, asks=None, client_id=None, replaces=None):
        if not content.strip() or "\0" in content:
            raise HTTPException(status_code=422, detail="notification text must be nonempty and contain no NUL characters")
        content = with_question(content, asks)
        try:
            mid = db.record_notification(hub.conn, sender, content, context, asks=asks, client_id=client_id, replaces=replaces)
        except db.DuplicateMessage as dup:
            mid = dup.existing["id"]
            check_question(mid, asks, True)
            hub.require_same(dup.existing, OWNER, content, context, [], None)
        except db.NotificationLimit as exc:
            raise HTTPException(status_code=429, detail=str(exc),
                                headers={"Retry-After": str(exc.retry_after)}) from exc
        return {"ok": True, "status": "delivered", "message_id": mid}

    @app.post("/notify")
    def notify(req: NotifyReq, request: Request,
               client_id: str | None = Header(None, alias="X-Buzz-Client-Id", min_length=1, max_length=100)):
        node = hub.claimed_node(request, req.node)
        sender = hub.caller(node, req.tmux_pane, req.agent_id, req.pane_verified, req.pane_in_tree, req.harness)
        own_context(req.context)
        asked, why = ask_queen(sender, req, client_id)
        if asked:
            return asked
        result = _notify(sender, req.content, req.context, req.asks, client_id, req.replaces)
        return to_owner({**result, **hints(sender, req.content, req.asks, result["message_id"], req.replaces)}, why)

    @app.post("/service-senders/{name}/token")
    def register_service(name: str, req: ServiceRegistration, request: Request):
        actor = hub.actor(request, req)
        if actor != OWNER:
            agent = db.get_recipient(hub.conn, actor) or {}
            team_id = agent.get("team_id")
            team = db.get_team(hub.conn, team_id) if team_id is not None else None
            if not team or team["queen"] != actor:
                raise HTTPException(status_code=403, detail="only the owner or a team queen can register a service")
        try:
            service_credentials.validate_name(name)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        if not services.register(hub.conn, name, req.token_hash):
            raise HTTPException(status_code=409, detail="service name or credential already registered")
        return {"ok": True, "sender": service_credentials.HANDLE_PREFIX + name}

    @app.delete("/service-senders/{name}/token")
    def revoke_service(name: str, _: None = Depends(hub.require_owner)):
        if not services.revoke(hub.conn, name):
            raise HTTPException(status_code=404, detail="unknown service sender")
        return {"ok": True}

    def _grants(name: str) -> dict:
        if not services.exists(hub.conn, name):
            raise HTTPException(status_code=404, detail="unknown service sender")
        teams = [db.get_team(hub.conn, team_id) for team_id in services.granted_teams(hub.conn, name)]
        return {"ok": True, "sender": service_credentials.HANDLE_PREFIX + name,
                "per_day": services.QUEEN_MESSAGES_PER_DAY,
                "teams": [{"id": t["id"], "name": t["name"]} for t in teams if t]}

    @app.get("/service-senders/{name}/grants")
    def service_grants(name: str, _: None = Depends(hub.require_owner)):
        return _grants(name)

    @app.post("/service-senders/{name}/grants")
    def grant_service(name: str, req: ServiceGrant, request: Request):
        """Let a service message the queen of one team, or end that."""
        if hub.actor(request, req) != OWNER:
            raise HTTPException(status_code=403, detail="only the owner can change what a service may do")
        _grants(name)
        team = hub.find_team(req.team.strip())
        done = (services.ungrant if req.revoke else services.grant)(hub.conn, name, team["id"])
        if not done:
            raise HTTPException(status_code=404 if req.revoke else 409, detail=(
                "the service has no permission for that team" if req.revoke else "the service or the team was just removed"))
        return {**_grants(name), "team": {"id": team["id"], "name": team["name"]}}

    def _service_to_queen(req: ServiceMessage) -> dict:
        """Queue a service's message for a team's queen, or refuse and store nothing.

        The hub's drainer types it, never this request: a sender that gave up
        waiting for its answer would send again what is still to be typed.
        """
        try:
            team = hub.find_team(req.recipient[len("queen:"):].strip(), among=services.granted_teams(hub.conn, req.name))
        except HTTPException as exc:
            if exc.status_code != 404:
                raise
            # The same words whether or not there is such a team.
            raise HTTPException(status_code=403, detail="the service has no permission to message that team's queen; "
                                "only the owner can give it (buzz service-grant)") from exc
        context = (req.context or "").strip() or None
        try:
            service_credentials.check_for_agent(req.content, context)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        queen = db.get_recipient(hub.conn, team["queen"]) if team["queen"] else None
        if queen is None:
            raise HTTPException(status_code=409, detail="nothing was sent: the team has no queen")
        stored = services.sent_lately(hub.conn, req.name, queen, req.content, context)
        if stored is None:
            node = hub.node_of(queen)
            if reason := hub.offline(queen, node, hub.try_snapshot(node, fresh=True)):
                raise HTTPException(status_code=409, detail="nothing was sent: the team's queen is not running "
                                    f"({reason.removeprefix('recipient offline: ')})")
            try:
                stored = services.hold_for_queen(hub.conn, req.name, team["id"], queen, req.content, context, HELD_QUEUED)
            except message_store.ServiceMessageLimit as exc:
                raise HTTPException(status_code=429, detail=f"nothing was sent: {services.QUEEN_MESSAGES_PER_DAY} "
                                    "messages to queens in 24 hours is the limit",
                                    headers={"Retry-After": str(exc.retry_after)}) from exc
            if stored is None:
                raise HTTPException(status_code=409, detail="nothing was sent: the team's queen or the permission "
                                    "changed just now; try again")
            hub.wake_drain(queen["user_id"])
        return {"ok": True, "status": stored["status"], "message_id": stored["id"],
                "team": {"id": team["id"], "name": team["name"]}}

    @app.post(service_credentials.DELIVERY_PATH)
    def service_delivery(req: ServiceMessage, request: Request):
        if request.state.principal.service != req.name:
            raise HTTPException(status_code=403, detail="a matching service token is required")
        to_queen = req.recipient.lower().startswith("queen:")
        if req.recipient != OWNER and (req.notify or not to_queen):
            raise HTTPException(status_code=403, detail="service senders can only message the owner, and notify nobody else; "
                                "a queen is addressed by team")
        sender = service_credentials.HANDLE_PREFIX + req.name
        if req.notify:
            if len(req.content) > db.MAX_TEXT_LENGTH:
                raise HTTPException(status_code=422, detail="notification text is too long")
            return _notify(sender, req.content, req.context)
        if not req.content.strip() or "\0" in req.content:
            raise HTTPException(status_code=422, detail="message text must be nonempty and contain no NUL characters")
        if to_queen:
            return _service_to_queen(req)
        try:
            mid = message_store.record_service_message(hub.conn, sender, req.content, req.context)
        except message_store.ServiceMessageLimit as exc:
            raise HTTPException(status_code=429, detail=str(exc),
                                headers={"Retry-After": str(exc.retry_after)}) from exc
        return {"ok": True, "status": "delivered", "message_id": mid}

    @app.post("/send")
    def send(req: SendReq, request: Request,
             client_id: str | None = Header(None, alias="X-Buzz-Client-Id", min_length=1, max_length=100)):
        node = hub.claimed_node(request, req.node)
        sender = hub.caller(node, req.tmux_pane, req.agent_id, req.pane_verified, req.pane_in_tree, req.harness)
        if req.asks and req.recipient != OWNER:
            raise HTTPException(422, "--asks requires --to owner")
        content = _checked_content(with_question(req.content, req.asks), req.attachments)
        files = req.attachments
        original = _reply_original(req.reply_to)
        target, via_team = _queen_target(req.recipient)
        if target.startswith(service_credentials.HANDLE_PREFIX):
            raise HTTPException(status_code=403, detail=SERVICE_CANNOT_READ)
        if target == OWNER:
            own_context(req.context)
            asked, why = ask_queen(sender, req, client_id, original)
            if asked:
                return asked
            # Messages to the human are recorded for the dashboard, not
            # injected into a pane.
            try:
                mid = db.record_message(
                    hub.conn, sender, OWNER, req.context, content, status="delivered",
                    attachments=files, reply_to=req.reply_to, client_id=client_id, asks=req.asks, replaces=req.replaces,
                )
            except db.DuplicateMessage as dup:
                mid = dup.existing["id"]
                check_question(mid, req.asks, False)
                hub.require_same(dup.existing, OWNER, content, req.context, files, req.reply_to)
            return to_owner({"ok": True, "status": "delivered", "message_id": mid, "delivered_to_pane": None,
                             "delivery_error": None, **hints(sender, content, req.asks, mid, req.replaces)}, why)
        recipient = db.get_recipient(hub.conn, target)
        try:
            if recipient is None:
                hub.missing_recipient(sender, target, req.context, content, files, req.reply_to, client_id)
            mid, status, err = hub.enqueue(sender, recipient, req.context, content, files, client_id, original)
        except Replayed as earlier:
            mid, status, err = hub.replayed(earlier.existing)
        return {
            "ok": status == "delivered",
            "status": status,
            "message_id": mid,
            "delivery_error": err,
            "delivered_to_pane": recipient["tmux_pane"] if recipient else None,
            **({"recipient": target, "team": via_team} if via_team else {}),
        }

    @app.get("/messages")
    def messages(user: str | None = None, limit: int = 50, id: int | None = None):
        if id is not None:
            # One message by id, e.g. the one an owner reply points at.
            found = db.get_message(hub.conn, id)
            if found is None:
                raise HTTPException(status_code=404, detail={"error": f"no message {id}"})
            return {"messages": [found]}
        return read_json({"messages": db.fetch_messages(hub.conn, user, limit)})

    @app.get("/api/chats")
    def owner_chats(q: str = Query("", max_length=1000), queens: bool = False,
                    _: None = Depends(hub.require_owner)):
        """One row per owner conversation; `queens` keeps current team queens."""
        agents = None
        if queens:
            agents = sorted({t["queen"] for t in db.list_teams(hub.conn) if t.get("queen")})
        return read_json({"chats": db.owner_chats(hub.conn, q, agents)})

    @app.get("/api/agents/{user_id}/messages")
    def agent_messages(user_id: str, limit: int = Query(300, ge=1, le=500),
                       before: int | None = Query(None, ge=1),
                       after: int | None = Query(None, ge=0),
                       around: int | None = Query(None, ge=1),
                       scope: Literal["owner", "peers"] = Query(...),
                       _: None = Depends(hub.require_owner)):
        if sum(option is not None for option in (before, after, around)) > 1:
            raise HTTPException(status_code=422, detail="Use only one of before, after or around")
        return read_json(db.agent_messages_page(hub.conn, user_id, limit, before, after, around, scope=scope))

    @app.post("/api/messages/{message_id}/pin")
    def pin_message(message_id: int, req: PinReq, _: None = Depends(hub.require_owner)):
        if not db.set_pinned(hub.conn, message_id, req.pinned):
            raise HTTPException(status_code=404, detail={"error": f"no message {message_id}"})
        return {"ok": True, "pins": db.list_pins(hub.conn)}

    @app.post("/api/messages/{message_id}/cancel")
    def cancel_message(message_id: int, _: None = Depends(hub.require_owner)):
        """Cancel a message for good: it is never typed, and a retry with its
        client id reports it cancelled. Refused once it was typed."""
        if db.held.cancel(hub.conn, message_id) is None:
            raise HTTPException(status_code=404, detail={"error": f"no message {message_id}"})
        found = hub.withdrawn(message_id)
        if found["status"] != "cancelled":
            raise HTTPException(status_code=409, detail={"error": {
                "pending": "the hub is typing it now; it is cancelled only if nothing reaches the agent",
                "unknown": "it was typed, and the agent may have it",
            }.get(found["status"], "the agent already has it")})
        return {"ok": True, "message": found}

    @app.post("/owner/cancel")
    def owner_cancel(req: OwnerCancelReq, _: None = Depends(hub.require_owner)):
        """Withdraw the dashboard's message by its client id, whether or not
        the hub has it yet. `status` says how it stands: only "cancelled"
        means that the agent does not get it."""
        message_id = db.held.withdraw(hub.conn, req.client_id)
        status = hub.withdrawn(message_id)["status"] if message_id else "cancelled"
        return {"ok": status == "cancelled", "status": status, "message_id": message_id}

    @app.post("/api/messages/{message_id}/seen")
    def message_seen(message_id: int, _: None = Depends(hub.require_owner)):
        """The owner checked a typed message: a restart or switch no longer
        waits to find it in the agent's transcript."""
        if not db.held.mark_seen(hub.conn, message_id):
            raise HTTPException(status_code=409, detail={
                "error": f"message {message_id} is not a delivered or unknown message"})
        return {"ok": True}

    @app.get("/api/agents/{user_id}/messages/count")
    def agent_messages_count(user_id: str, after: int = Query(..., ge=0), before: int = Query(..., ge=1),
                             scope: Literal["owner", "peers"] = Query(...),
                             _: None = Depends(hub.require_owner)):
        if before <= after:
            raise HTTPException(status_code=422, detail="before must be greater than after")
        return {"count": db.count_agent_messages_between(hub.conn, user_id, after, before, scope)}

    @app.get("/api/agents/{user_id}/messages/search")
    def search_agent_messages(user_id: str, q: str = Query("", max_length=1000),
                              limit: int = Query(100, ge=1, le=500),
                              offset: int = Query(0, ge=0),
                              _: None = Depends(hub.require_owner)):
        return db.search_agent_messages(hub.conn, user_id, q, limit, offset)

    @app.post("/owner/send")
    def owner_send(req: OwnerSendReq, request: Request, _: None = Depends(hub.require_owner)):
        if req.recipient.startswith(service_credentials.HANDLE_PREFIX):
            raise HTTPException(status_code=403, detail=SERVICE_CANNOT_READ)
        content = _checked_content(req.content, req.attachments)
        if req.client_id and (earlier := db.message_by_client_id(hub.conn, OWNER, req.client_id)):
            hub.require_same(earlier, req.recipient, content, req.context, req.attachments, req.reply_to)
            # A failed message is queued again in its own row. Any other
            # earlier attempt is reported as it stands, even if the recipient
            # has gone offline since: the agent may already have it. A
            # cancelled one stays cancelled, whatever retries arrive.
            if earlier["status"] == "failed":
                return hub.redeliver(earlier)
            if earlier["status"] == "held":
                # Without waiting: an attempt typing it now holds the lock.
                hub.drain(earlier["recipient"], until=earlier["id"], wait=0)
                earlier = db.get_message(hub.conn, earlier["id"])
            mid, status, err = hub.replayed(earlier)
            return {"ok": status == "delivered", "status": status,
                    "message_id": mid, "delivery_error": err}
        return hub.deliver_as(OWNER, req.recipient, content, req.context, req.attachments, req.client_id,
                              _reply_original(req.reply_to), owner_seen=req.seen_message_id or 0,
                              from_phone=push.from_phone(hub.conn, request))

    @app.post("/attachments")
    async def attachments_upload(request: Request, _: None = Depends(hub.require_owner)):
        """Store raw file bytes; raster images are inline, other files download."""
        declared = request.headers.get("content-length")
        if declared and declared.isdigit() and int(declared) > attachments.MAX_BYTES:
            raise HTTPException(status_code=413, detail={"error": "file too large"})
        data = bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data) > attachments.MAX_BYTES:
                raise HTTPException(status_code=413, detail={"error": "file too large"})
        from urllib.parse import unquote
        filename = unquote(request.headers.get("x-attachment-filename", "")) or None
        try:
            name = await asyncio.to_thread(attachments.save, hub.attachments_root, bytes(data), filename)
        except ValueError as exc:
            status = 413 if len(data) > attachments.MAX_BYTES else 415
            raise HTTPException(status_code=status, detail={"error": str(exc)})
        return {
            "ok": True,
            "name": name,
            "url": f"/attachments/{name}",
            "path": str(hub.attachments_root / name),
        }

    # One decode at a time. Waiters wait here, on the event loop, not in a
    # worker thread, so a queue of previews never starves other requests.
    decoding = asyncio.Lock()

    @app.get("/attachments/{name}/thumb")
    async def attachments_thumb(name: str):
        """A small preview of an image attachment (same access as the file).
        Images that have none (GIFs, small or undecodable ones) get the
        original; other files have no preview."""
        if attachments.resolve(hub.attachments_root, name) is None or not attachments.is_image(name):
            raise HTTPException(status_code=404, detail={"error": "no preview for this attachment"})
        root = hub.attachments_root
        try:
            thumb = await asyncio.to_thread(attachments.cached_thumbnail, root, name)
            if thumb == attachments.MISS:
                async with decoding:
                    # Again under the lock: the request ahead may have made it.
                    thumb = await asyncio.to_thread(attachments.cached_thumbnail, root, name)
                    if thumb == attachments.MISS:
                        thumb = await asyncio.to_thread(attachments.make_thumbnail, root, name)
        except OSError:
            log.exception("thumbnail of %s failed; serving the original", name)
            thumb = None
        if thumb is None:
            return attachments_get(name)
        return Response(thumb, media_type="image/webp", headers={
            "Cache-Control": "private, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        })

    @app.get("/attachments/{name}")
    def attachments_get(name: str):
        path = attachments.resolve(hub.attachments_root, name)
        if path is None:
            raise HTTPException(status_code=404, detail={"error": "unknown attachment"})
        return FileResponse(
            path,
            media_type=attachments.media_type(name),
            filename=None if attachments.is_image(name) else attachments.download_name(name),
            headers={
                "Cache-Control": "private, max-age=31536000, immutable",
                "X-Content-Type-Options": "nosniff",
            },
        )

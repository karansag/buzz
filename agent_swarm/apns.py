"""Send name-only alerts to Apple. No signing or HTTP/2 dependencies at hub startup."""

import asyncio
import base64
import json
import logging
import os
from pathlib import Path
import re
import stat
import time

import httpx

from .db import push

SERVERS = {"production": "https://api.push.apple.com", "sandbox": "https://api.sandbox.push.apple.com"}
TOPICS = {"light": "org.karansag.buzz", "full": "org.karansag.buzz.full"}
BODIES = {"question": "asks you something", "notify": "has news for you", "answer": "answered you",
          "attention": "needs attention", "test": "This is a test", "more": "More messages in Buzz"}
TOKEN = re.compile(r"(?:[a-fA-F0-9]{2}){16,256}")
# Only these fixed diagnostics can reach a log. An arbitrary response may contain a token.
REASONS = frozenset("""
BadCollapseId BadDeviceToken BadExpirationDate BadMessageId BadPriority BadTopic
DeviceTokenNotForTopic DuplicateHeaders IdleTimeout InvalidPushType MissingDeviceToken
MissingTopic PayloadEmpty TopicDisallowed BadCertificate BadCertificateEnvironment
ExpiredProviderToken Forbidden InvalidProviderToken MissingProviderToken UnrelatedKeyIdInToken
BadPath MethodNotAllowed ExpiredToken Unregistered PayloadTooLarge TooManyProviderTokenUpdates
TooManyRequests InternalServerError ServiceUnavailable Shutdown
""".split())
# HTTP/2 pooled connections can look live after the peer closes them. Reuse only within a burst.
KEEPALIVE = 0.75
log = logging.getLogger(__name__)


def _encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")


def _part(**fields):
    return _encode(json.dumps(fields, separators=(",", ":")).encode())


class SigningKey:
    def __init__(self, path, team, key_id):
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import ec

        if not all(re.fullmatch("[A-Z0-9]{10}", value) for value in (team, key_id)):
            raise ValueError("Invalid APNs key settings")
        if not path.is_absolute() or path.resolve().is_relative_to(Path(__file__).resolve().parents[1]):
            raise ValueError("Keep the key outside Buzz")
        with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as file:
            info = os.fstat(file.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
                raise ValueError("APNs key must be a private file with mode 600")
            key = serialization.load_pem_private_key(file.read(8192), password=None)
        if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
            raise ValueError("Expected an APNs signing key")
        self.key, self.team, self.key_id = key, team, key_id
        self.issued = self.cached = None

    def token(self):
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import ec, utils

        now = int(time.time())
        if self.cached is None or not 0 <= now - self.issued < 2400:
            data = _part(alg="ES256", kid=self.key_id) + b"." + _part(iss=self.team, iat=now)
            signature = self.key.sign(data, ec.ECDSA(hashes.SHA256()))
            r, s = utils.decode_dss_signature(signature)
            self.cached = (data + b"." + _encode(r.to_bytes(32) + s.to_bytes(32))).decode()
            self.issued = now
        return self.cached


def configured():
    path = os.environ.get("AGENT_SWARM_APNS_KEY")
    if not path:
        return None
    try:
        key = SigningKey(Path(path), os.environ["AGENT_SWARM_APNS_TEAM"], os.environ["AGENT_SWARM_APNS_KEY_ID"])
        return Sender(key)
    except Exception:
        # Never include a path, key or library exception in the log.
        log.error("Phone alerts disabled. Check the APNs settings, key permissions and dependencies.")
        return None


def payload(job, badge):
    kind = job["kind"]
    data = {k: job[k] if kind not in ("more", "test") else None for k in ("agent", "message", "task", "question")}
    name = data["agent"] or "Buzz"
    return {"aps": {"alert": {"title": name, "body": BODIES[kind]}, "sound": "default",
                    "thread-id": name, "badge": badge},
            "buzz": dict(data, device=job["device"], v=1, kind=kind)}


class Sender:
    def __init__(self, key, *, servers=SERVERS, timeout=8):
        import h2.connection  # noqa: F401 - fail closed before accepting registrations

        self.key, self.servers, self.timeout = key, servers, timeout
        # The high-level HTTPX client logs the entire URL. HPACK debug output
        # includes both the device path and the bearer header.
        for name in ("hpack.hpack", "hpack.table"):
            logging.getLogger(name).setLevel(logging.WARNING)
        self.transport = httpx.AsyncHTTPTransport(http1=False, http2=True, trust_env=False,
                                                  limits=httpx.Limits(keepalive_expiry=KEEPALIVE))

    async def close(self):
        await self.transport.aclose()

    async def send(self, job, target, badge):
        token = target["token"]
        if not TOKEN.fullmatch(token):
            return "invalid", None
        url = self.servers[target["environment"]] + "/3/device/" + token
        headers = {"authorization": "bearer " + self.key.token(), "apns-topic": TOPICS[target["app"]],
                   "apns-push-type": "alert", "apns-priority": "10", "apns-collapse-id": job["event"],
                   "apns-expiration": str(int(job["created"] + push.LIFETIME))}
        req = httpx.Request("POST", url, headers=headers, json=payload(job, badge),
                            # TCP and TLS each get a separate budget inside the overall deadline.
                            extensions={"timeout": {"connect": self.timeout / 3}})
        async with asyncio.timeout(self.timeout):
            response = await self.transport.handle_async_request(req)
            try:
                await response.aread()
            finally:
                await response.aclose()
        status = response.status_code
        if status == 200:
            return "accepted", None
        try:
            body = response.json()
        except ValueError:
            body = None
        reason = body.get("reason") if isinstance(body, dict) else None
        if not isinstance(reason, str) or reason not in REASONS:
            reason = "other"
        log.warning("APNs refused a phone alert (HTTP %d, %s).", status, reason)
        if status == 410 or (status == 400 and reason == "BadDeviceToken"):
            return "expired", None
        if status == 429:
            return "busy", 60
        if 500 <= status < 600:
            return "unavailable", 900
        return "refused", None

    async def deliver(self, conn, claimed):
        job, target, badge = claimed
        try:
            result, delay = await self.send(job, target, badge)
        except (httpx.ConnectError, httpx.ConnectTimeout):
            # No request bytes left the hub.
            result, delay = "offline", 60
        except Exception:
            # A timeout or lost response can mean Apple accepted the alert.
            result, delay = "unknown", None
        await asyncio.to_thread(push.finish, conn, job, target, result, delay)
        return result

    async def run(self, conn):
        backoff = 1
        while True:
            try:
                claimed = await asyncio.to_thread(push.claim, conn)
                if claimed:
                    await self.deliver(conn, claimed)
            except Exception:
                log.error("Could not process the phone alert queue.")
                backoff = min(60, backoff * 2)
                await asyncio.sleep(backoff)
                continue
            backoff = 1
            if claimed is None:
                await asyncio.sleep(1)

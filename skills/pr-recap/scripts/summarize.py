#!/usr/bin/env python3
"""Print one compact line per PR from gather.py output, for writing the recap by hand.

Usage: summarize.py PRS.json
Open PR line: repo#N|DRAFT/READY|CI|mergeable|review|thr=unresolved threads|rr=requested|rev=latest reviews|base|head|opened|updated|issues|title
"""
import json, re, sys

BAD = ("FAILURE", "ERROR", "TIMED_OUT", "CANCELLED")


def ci(p):
    c = p["commits"]["nodes"][0]["commit"]["statusCheckRollup"]
    if not c:
        return "noCI"
    nodes = c["contexts"]["nodes"]
    fails = sorted({x.get("name") or x.get("context") for x in nodes if (x.get("conclusion") or x.get("state")) in BAD})
    if fails:
        return "fail:" + ",".join(fails)[:80]
    # CheckRun carries `status`; a legacy StatusContext carries `state`.
    if any(
        x.get("status") in ("IN_PROGRESS", "QUEUED", "PENDING")
        or x.get("state") in ("PENDING", "EXPECTED")
        for x in nodes
    ):
        return "pending"
    return "green"


def issues(body):
    refs = re.findall(r"(?<![\w/])#(\d{3,6})\b|/issues/(\d+)", body or "")
    return sorted({a or b for a, b in refs})[:8]


d = json.load(open(sys.argv[1]))
for k, v in d.items():
    for p in sorted(v, key=lambda p: p["number"]):
        repo = p["repository"]["nameWithOwner"]
        arch = " ARCHIVED-REPO" if p["repository"].get("isArchived") else ""
        if k.endswith(":open"):
            thr = sum(1 for t in p["reviewThreads"]["nodes"] if not t["isResolved"])
            rr = [r["requestedReviewer"]["login"] for r in p["reviewRequests"]["nodes"] if r["requestedReviewer"]]
            rev = [(r["author"]["login"], r["state"]) for r in p["latestReviews"]["nodes"]]
            print(f'{repo}#{p["number"]}{arch}|{"DRAFT" if p["isDraft"] else "READY"}|{ci(p)}|{p["mergeable"]}|{p["reviewDecision"]}'
                  f'|thr={thr}|rr={rr}|rev={rev}|base={p["baseRefName"]}|head={p["headRefName"]}'
                  f'|opened={p["createdAt"][:10]}|updated={p["updatedAt"][:10]}|iss={issues(p["body"])}|{p["title"][:90]}')
        else:
            when = (p["mergedAt"] or p["closedAt"])[:10]
            print(f'{k.rsplit(":", 1)[1].upper()} {repo}#{p["number"]}|{when}|{p["title"][:100]}')

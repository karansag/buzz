#!/usr/bin/env python3
"""Fetch live PR state from GitHub for a themed PR recap.

Usage:
  gather.py OUT.json --since YYYY-MM-DD [--author karansag ...] [--repo owner/name ...]

Writes {"<repo>:open": [...], "<repo>:merged": [...], "<repo>:closed": [...]} using `gh api graphql`.
"merged" and "closed" cover PRs merged or closed (unmerged) on or after --since.
"""
import argparse, json, subprocess

DEFAULT_REPOS = [
    "marin-community/marin",
    "marin-community/tpu-inference",
    "marin-community/vllm",
    "vllm-project/tpu-inference",
    "marin-community/MarinSkyRL",
]
Q = """query($q:String!,$after:String){search(query:$q,type:ISSUE,first:50,after:$after){pageInfo{hasNextPage endCursor}nodes{... on PullRequest{
 number title url isDraft state mergeable reviewDecision createdAt updatedAt mergedAt closedAt headRefName baseRefName author{login}
 repository{nameWithOwner isArchived} body labels(first:10){nodes{name}}
 reviewRequests(first:5){nodes{requestedReviewer{... on User{login}}}}
 latestReviews(first:5){nodes{author{login} state}}
 reviewThreads(first:100){nodes{isResolved}}
 commits(last:1){nodes{commit{oid statusCheckRollup{state contexts(first:100){nodes{... on CheckRun{name conclusion status} ... on StatusContext{context state}}}}}}}
}}}}"""


def search(q):
    out, after = [], None
    while True:
        args = ["gh", "api", "graphql", "-f", f"query={Q}", "-f", f"q={q}"]
        if after:
            args += ["-f", f"after={after}"]
        d = json.loads(subprocess.run(args, capture_output=True, text=True, timeout=180, check=True).stdout)["data"]["search"]
        out += d["nodes"]
        if not d["pageInfo"]["hasNextPage"]:
            return out
        after = d["pageInfo"]["endCursor"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--since", required=True)
    ap.add_argument("--author", action="append", default=None)
    ap.add_argument("--repo", action="append", default=None)
    a = ap.parse_args()
    authors = a.author or ["karansag"]
    res = {}
    for r in a.repo or DEFAULT_REPOS:
        for kind, filt in (("open", "is:open"), ("merged", f"merged:>={a.since}"), ("closed", f"is:closed is:unmerged closed:>={a.since}")):
            nodes = []
            for au in authors:
                nodes += search(f"repo:{r} is:pr author:{au} {filt}")
            res[f"{r}:{kind}"] = nodes
    json.dump(res, open(a.out, "w"))
    for k, v in res.items():
        print(k, len(v))


if __name__ == "__main__":
    main()

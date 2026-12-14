#!/usr/bin/env python3
"""Render recent public GitHub activity as a `git log --oneline --graph`-style diff block
and splice it into README.md between the GIT-LOG markers.

Standard library only. Usage:
    GITHUB_TOKEN=... python .github/scripts/update_git_log.py            # update README.md
    GITHUB_TOKEN=... python .github/scripts/update_git_log.py --dry-run  # print the block only
"""

import datetime
import json
import os
import sys
import urllib.error
import urllib.request

USERNAME = os.environ.get("GIT_LOG_USER") or os.environ.get("GITHUB_REPOSITORY_OWNER") or "youngoat911"
TOKEN = os.environ.get("GITHUB_TOKEN")
README = os.environ.get("README_PATH", "README.md")
MAX_ENTRIES = 8
MAX_MSG = 60
START, END = "<!-- GIT-LOG:START -->", "<!-- GIT-LOG:END -->"
API = "https://api.github.com"


def api(path):
    """GET a GitHub API path (or full URL) and return parsed JSON, or None on 404/422."""
    url = path if path.startswith("http") else API + path
    req = urllib.request.Request(url, headers={
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "profile-git-log",
    })
    if TOKEN:
        req.add_header("Authorization", f"Bearer {TOKEN}")
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            return json.load(res)
    except urllib.error.HTTPError as err:
        if err.code in (404, 409, 422):  # deleted branch, private repo, empty repo ...
            return None
        raise


def truncate(text, limit=MAX_MSG):
    text = " ".join((text or "").strip().splitlines()[:1]).strip() or "(no message)"
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def relative_time(iso, now):
    then = datetime.datetime.fromisoformat(iso.replace("Z", "+00:00"))
    secs = max(0, int((now - then).total_seconds()))
    for unit, size in (("year", 31536000), ("month", 2592000), ("week", 604800),
                       ("day", 86400), ("hour", 3600), ("minute", 60)):
        if secs >= size:
            n = secs // size
            return f"{n} {unit}{'s' if n != 1 else ''} ago"
    return "just now"


def short_repo(full_name):
    owner, _, name = full_name.partition("/")
    return name if owner.lower() == USERNAME.lower() else full_name


def push_entry(event):
    payload = event["payload"]
    sha = payload.get("head") or ""
    commits = payload.get("commits") or []  # GitHub dropped this list from the Events API in 2025
    if commits:
        message = commits[-1].get("message", "")
    else:
        commit = api(f"/repos/{event['repo']['name']}/commits/{sha}") if sha else None
        branch = payload.get("ref", "").replace("refs/heads/", "")
        message = commit["commit"]["message"] if commit else f"push to {branch}"
    return {"sign": "+", "sha": sha[:7] or "·······", "msg": truncate(message)}


def pr_entry(event):
    payload = event["payload"]
    pr = payload.get("pull_request") or {}
    action = payload.get("action", "updated")
    if action == "closed" and pr.get("merged"):
        action = "merged"
    title = pr.get("title")
    if not title and pr.get("url"):
        full = api(pr["url"])
        title = full.get("title") if full else None
    number = payload.get("number") or pr.get("number")
    sha = ((pr.get("head") or {}).get("sha") or "")[:7] or "·······"
    # green for work that landed or opened, red for PRs closed without merging
    sign = "-" if action == "closed" else "+"
    return {"sign": sign, "sha": sha, "msg": truncate(f"PR #{number} {action}: {title or 'untitled'}")}


def collect():
    entries = []
    for page in range(1, 4):  # events API serves at most 300 events, 100 per page
        events = api(f"/users/{USERNAME}/events/public?per_page=100&page={page}") or []
        for event in events:
            if event["type"] == "PushEvent":
                entry = push_entry(event)
            elif event["type"] == "PullRequestEvent":
                entry = pr_entry(event)
            else:
                continue
            entry["repo"] = short_repo(event["repo"]["name"])
            entry["at"] = event["created_at"]
            entries.append(entry)
            if len(entries) == MAX_ENTRIES:
                return entries
        if len(events) < 100:
            break
    return entries


def render(entries):
    now = datetime.datetime.now(datetime.timezone.utc)
    if not entries:
        return "```diff\n@@ git log --oneline --graph @@\n  (no recent public activity)\n```"
    repo_w = max(len(e["repo"]) for e in entries)
    msg_w = max(len(e["msg"]) for e in entries)
    lines = [f"@@ {USERNAME} · git log --oneline --graph --all · last {len(entries)} events @@"]
    for i, e in enumerate(entries):
        if i:
            lines.append("  |")
        repo = f"({e['repo']})".ljust(repo_w + 2)
        lines.append(f"{e['sign']} * {e['sha']} {repo} {e['msg'].ljust(msg_w)}  {relative_time(e['at'], now)}")
    return "```diff\n" + "\n".join(lines) + "\n```"


def splice(readme_text, block):
    if START not in readme_text or END not in readme_text:
        section = f"\n## Recent Engineering Activity\n\n{START}\n{block}\n{END}\n"
        return readme_text.rstrip("\n") + "\n" + section
    head, _, rest = readme_text.partition(START)
    _, _, tail = rest.partition(END)
    return f"{head}{START}\n{block}\n{END}{tail}"


def main():
    block = render(collect())
    if "--dry-run" in sys.argv:
        print(block)
        return
    try:
        with open(README, encoding="utf-8") as fh:
            current = fh.read()
    except FileNotFoundError:
        current = ""
    updated = splice(current, block)
    if updated != current:
        with open(README, "w", encoding="utf-8") as fh:
            fh.write(updated)
        print("README.md updated")
    else:
        print("README.md unchanged")


if __name__ == "__main__":
    main()

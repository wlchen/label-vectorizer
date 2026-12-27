#!/usr/bin/env python3
"""Keep AI edits inside the approved module scope.

  module_guard.py pre-edit   PreToolUse hook: deny out-of-scope file edits
  module_guard.py stop       Stop hook: catch changes made another way (shell, scripts)
  module_guard.py check      Pre-commit / CI: exit 1 if changed files are out of scope

Config, edited by people only: .claude/module-guard.json
"active_modules": "auto" allows one module per piece of work: the first module changed is
the scope, and a change in a second one needs review. A list names the approved modules.
Works with Git and SVN working copies. Python 3.8+, no dependencies.
"""
import fnmatch
import json
import os
import subprocess
import sys

ROOT = os.path.realpath(
    os.environ.get("CLAUDE_PROJECT_DIR")
    or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
)
CONFIG = os.path.join(ROOT, ".claude", "module-guard.json")
# The guard protects itself, whatever the config says.
PROTECTED = [".claude/module-guard.json", ".claude/hooks/*", ".claude/settings*.json"]


def matches(path, patterns):
    # "*" also matches "/", so "src/engine/*" covers the whole folder.
    path = path.lower()
    return any(fnmatch.fnmatchcase(path, p.lower()) for p in patterns)


def load():
    with open(CONFIG, encoding="utf-8-sig") as f:
        cfg = json.load(f)
    active = cfg["active_modules"]
    if active != "auto" and not isinstance(active, list):
        raise ValueError('active_modules must be "auto" or a list')
    unknown = [m for m in active if m not in cfg["modules"]] if active != "auto" else []
    if unknown:
        raise ValueError("unknown active_modules: " + ", ".join(unknown))
    return cfg


def owner(path, cfg):
    """The module a file counts towards, or None for shared, approved and unowned files."""
    for key in ("approved_files", "interfaces", "always_allowed"):
        if matches(path, cfg.get(key, [])):
            return None
    return next((m for m, pats in cfg["modules"].items() if matches(path, pats)), None)


def verdict(path, cfg, touched=()):
    """Return None if the change is allowed, otherwise the reason.

    touched: modules that already have changes, used by "auto".
    """
    if matches(path, PROTECTED):
        return "guard configuration, people only"
    if matches(path, cfg.get("approved_files", [])):
        return None
    if matches(path, cfg.get("interfaces", [])):
        return "shared interface, needs architecture/interface review"
    if matches(path, cfg.get("always_allowed", [])):
        return None
    module = owner(path, cfg)
    if module is None:
        return "not assigned to any module"
    if cfg["active_modules"] == "auto":
        others = sorted(set(touched) - {module})
        if others:
            return "module '%s', but this work also changes: %s" % (module, ", ".join(others))
        return None
    if module in cfg["active_modules"]:
        return None
    return "belongs to module '%s', not in the approved scope" % module


def relative(path):
    full = path if os.path.isabs(path) else os.path.join(ROOT, path)
    rel = os.path.relpath(os.path.realpath(full), ROOT).replace(os.sep, "/")
    # Claude's own Git worktrees live here; judge the file by its path inside one.
    parts = rel.split("/")
    if parts[:2] == [".claude", "worktrees"] and len(parts) > 3:
        rel = "/".join(parts[3:])
    return rel


def work_root(path):
    """The checkout a path is in: a Claude worktree, or the project root."""
    trees = os.path.join(ROOT, ".claude", "worktrees")
    full = os.path.realpath(path if os.path.isabs(path) else os.path.join(ROOT, path))
    if os.path.normcase(full).startswith(os.path.normcase(trees) + os.sep):
        return os.path.join(trees, os.path.relpath(full, trees).split(os.sep)[0])
    return ROOT


def run(cwd, *cmd):
    return subprocess.run(
        cmd, cwd=cwd, check=True, stdout=subprocess.PIPE
    ).stdout.decode("utf-8", "surrogateescape")


def changed_files(root, base=None):
    if os.path.isdir(os.path.join(root, ".svn")):
        import xml.etree.ElementTree as ET

        out = []
        for entry in ET.fromstring(run(root, "svn", "status", "--xml")).iter("entry"):
            st = entry.find("wc-status")
            if st.get("item") in ("normal", "external", "ignored", "none") and st.get(
                "props"
            ) in ("none", "normal", None):
                continue
            path = entry.get("path").replace("\\", "/")
            full = os.path.join(root, path)
            if st.get("item") == "unversioned" and os.path.isdir(full):
                for folder, _, names in os.walk(full):
                    out += [relative(os.path.join(folder, n)) for n in names]
            else:
                out.append(path)
        return out
    files = set()
    if base:
        files.update(run(root, "git", "diff", "--name-only", "--no-renames", "-z", base + "...HEAD").split("\0"))
    files.update(run(root, "git", "diff", "--name-only", "--no-renames", "-z", "HEAD").split("\0"))
    files.update(run(root, "git", "ls-files", "--others", "--exclude-standard", "-z").split("\0"))
    return sorted(f for f in files if f and not f.startswith(".claude/worktrees/"))


def violations(cfg, root=ROOT, base=None):
    files = changed_files(root, base)
    touched = {owner(f, cfg) for f in files} - {None}
    found = [(f, verdict(f, cfg, touched)) for f in files]
    return [(f, why) for f, why in found if why]


NEXT_STEP = (
    "Do not work around this. Write a change request in docs/change-requests/ "
    "(files, interface before/after, affected modules, compatibility, alternatives), "
    "then continue with in-scope work or stop and ask for review."
)


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "check"
    if mode == "pre-edit":
        data = json.load(sys.stdin)
        ti = data.get("tool_input", {})
        path = ti.get("file_path") or ti.get("notebook_path")
        if not path:
            return 0
        cfg = load()
        touched = set()
        if cfg["active_modules"] == "auto":
            touched = {owner(f, cfg) for f in changed_files(work_root(path))} - {None}
        why = verdict(relative(path), cfg, touched)
        if why:
            print("BLOCKED %s: %s. %s" % (relative(path), why, NEXT_STEP), file=sys.stderr)
            return 2
        return 0

    if mode == "stop":
        data = json.load(sys.stdin)
        bad = violations(load(), work_root(data.get("cwd") or ROOT))
        if bad and not data.get("stop_hook_active"):
            print("Out-of-scope changes found:", file=sys.stderr)
            for f, why in bad:
                print("  %s: %s" % (f, why), file=sys.stderr)
            print("Revert only the ones you made. " + NEXT_STEP, file=sys.stderr)
            return 2
        return 0

    base = sys.argv[2] if len(sys.argv) > 2 else None
    bad = violations(load(), ROOT, base)
    for f, why in bad:
        print("REVIEW NEEDED  %s: %s" % (f, why))
    if not bad:
        print("OK: all changes are inside the approved scope")
    return 1 if bad else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception as e:  # fail closed: a broken guard must not allow edits
        print("module_guard error: %s" % e, file=sys.stderr)
        sys.exit(2)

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
import shutil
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


def in_svn(path):
    """SVN keeps .svn only at the top of a checkout, which may be above the project root."""
    while not os.path.isdir(os.path.join(path, ".svn")):
        if os.path.exists(os.path.join(path, ".git")) or os.path.dirname(path) == path:
            return False
        path = os.path.dirname(path)
    return True


def find_svn():
    found = shutil.which("svn")
    for folder in ("TortoiseSVN", "SlikSvn", "CollabNet\\Subversion Client"):
        exe = os.path.join(os.environ.get("ProgramFiles", ""), folder, "bin", "svn.exe")
        found = found or (exe if os.path.isfile(exe) else None)
    if not found:
        raise RuntimeError("svn.exe not found: install TortoiseSVN's command line client tools")
    return found


def prefixes(cfg):
    """The fixed start of each module and interface pattern."""
    pats = [p for v in cfg["modules"].values() for p in v] + cfg.get("interfaces", [])
    return [p.split("*")[0].split("?")[0].split("[")[0] for p in pats]


def svn_changed(root, cfg, quick):
    """Changed versioned files, plus unversioned files that belong to a module or interface.

    Other unversioned files (build output, logs) are left out. quick looks only at the folders
    that the patterns name, so an edit does not wait for a scan of the whole checkout.
    """
    import xml.etree.ElementTree as ET

    starts = prefixes(cfg)
    targets = []
    if quick and all(starts):
        targets = sorted({s.split("/")[0] for s in starts})
        targets = [t for t in targets if os.path.exists(os.path.join(root, t))]
    known = [p for v in cfg["modules"].values() for p in v] + cfg.get("interfaces", [])
    out = []
    xml = run(root, find_svn(), "status", "--xml", "--non-interactive", *targets)
    for entry in ET.fromstring(xml).iter("entry"):
        st = entry.find("wc-status")
        item = st.get("item")
        path = entry.get("path").replace("\\", "/")
        full = os.path.join(root, path)
        if item == "unversioned":
            if os.path.isdir(full):
                low = path.lower() + "/"
                if not any(low.startswith(s.lower()) or s.lower().startswith(low) for s in starts):
                    continue
                found = [
                    os.path.relpath(os.path.join(d, n), root).replace(os.sep, "/")
                    for d, _, names in os.walk(full)
                    for n in names
                ]
            else:
                found = [path]
            out += [f for f in found if matches(f, known)]
        elif item in ("normal", "none", "external", "ignored"):
            if st.get("props") not in ("none", "normal", None) and not os.path.isdir(full):
                out.append(path)
        elif not os.path.isdir(full):
            out.append(path)
    return out


def changed_files(root, cfg, base=None, quick=False):
    if in_svn(root):
        return svn_changed(root, cfg, quick)
    files = set()
    if base:
        files.update(run(root, "git", "diff", "--name-only", "--no-renames", "-z", base + "...HEAD").split("\0"))
    files.update(run(root, "git", "diff", "--name-only", "--no-renames", "-z", "HEAD").split("\0"))
    files.update(run(root, "git", "ls-files", "--others", "--exclude-standard", "-z").split("\0"))
    return sorted(f for f in files if f and not f.startswith(".claude/worktrees/"))


def violations(cfg, root=ROOT, base=None):
    files = changed_files(root, cfg, base)
    touched = {owner(f, cfg) for f in files} - {None}
    found = [(f, verdict(f, cfg, touched)) for f in files]
    return [(f, why) for f, why in found if why]


NEXT_STEP = (
    "Do not work around this. Write a change request in docs/change-requests/ "
    "(files, interface before/after, affected modules, compatibility, alternatives), "
    "then continue with in-scope work or stop and ask for review."
)


def use_utf8():
    """Claude Code speaks UTF-8; Windows pipes default to the ANSI code page, which cannot hold every name."""
    for stream in (sys.stdout, sys.stderr):
        if stream.isatty():
            stream.reconfigure(errors="backslashreplace")
        else:
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "check"
    if mode == "pre-edit":
        data = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        ti = data.get("tool_input", {})
        path = ti.get("file_path") or ti.get("notebook_path")
        if not path:
            return 0
        cfg = load()
        touched = set()
        if cfg["active_modules"] == "auto":
            touched = {owner(f, cfg) for f in changed_files(work_root(path), cfg, quick=True)} - {None}
        why = verdict(relative(path), cfg, touched)
        if why:
            print("BLOCKED %s: %s. %s" % (relative(path), why, NEXT_STEP), file=sys.stderr)
            return 2
        return 0

    if mode == "stop":
        data = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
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
    use_utf8()
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception as e:  # fail closed: a broken guard must not allow edits
        print("module_guard error: %s" % e, file=sys.stderr)
        sys.exit(2)

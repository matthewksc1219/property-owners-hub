#!/usr/bin/env python3
"""One-command pipeline: tests -> secret scan -> package zip + SHA-256 + manifest -> report.
Usage: python3 scripts/automate.py [--no-zip]"""
import hashlib, json, os, re, subprocess, sys, zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SECRET_RE = re.compile(r"(sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|ca-pub-\d{6,})")
SKIP_DIRS = {".git", "dist", "node_modules", "__pycache__"}
SKIP_SUFFIX = (".png", ".zip", ".sha256")


def fail(msg):
    print("FAIL:", msg)
    sys.exit(1)


def main():
    version = open(os.path.join(ROOT, "VERSION"), encoding="utf-8").read().strip()
    print(f"PropertyOwnersHub v{version} pipeline")

    r = subprocess.run(["node", "tests/test_core.js"], cwd=ROOT, capture_output=True, text=True)
    print(r.stdout.strip() or r.stderr.strip())
    if r.returncode != 0:
        fail("node tests")

    scanned, hits = 0, []
    for base, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and "screenshots" not in d]
        for name in files:
            if name.endswith(SKIP_SUFFIX):
                continue
            path = os.path.join(base, name)
            try:
                text = open(path, encoding="utf-8").read()
            except (UnicodeDecodeError, OSError):
                continue
            scanned += 1
            if SECRET_RE.search(text):
                hits.append(os.path.relpath(path, ROOT))
    print(f"secret scan: {scanned} files, hits={hits}")
    if hits:
        fail("secret-like content found")

    if "--no-zip" in sys.argv:
        print("OK (no zip)")
        return

    include_files = ["index.html", "manifest.webmanifest", "sw.js", "version.json", "VERSION",
                     "README.md", "README.zh-CN.md", "README.en.md", "CHANGELOG.md", "LICENSE"]
    include_dirs = ["css", "js", "assets", "docs", "tests", "scripts"]
    dist = os.path.join(ROOT, "dist")
    os.makedirs(dist, exist_ok=True)
    zip_path = os.path.join(dist, f"PropertyOwnersHub-v{version}.zip")
    entries = []
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        for name in include_files:
            p = os.path.join(ROOT, name)
            if os.path.exists(p):
                z.write(p, name); entries.append(name)
        for d in include_dirs:
            for base, dirs, files in os.walk(os.path.join(ROOT, d)):
                dirs[:] = [x for x in dirs if x not in SKIP_DIRS and "screenshots" not in x]
                for name in sorted(files):
                    p = os.path.join(base, name)
                    arc = os.path.relpath(p, ROOT)
                    z.write(p, arc); entries.append(arc)
    sha = hashlib.sha256(open(zip_path, "rb").read()).hexdigest()
    open(zip_path + ".sha256", "w").write(f"{sha}  {os.path.basename(zip_path)}\n")
    manifest = {"app": "PropertyOwnersHub", "version": version, "zip": os.path.basename(zip_path),
                "sha256": sha, "files": sorted(entries), "tests": "node tests/test_core.js",
                "secret_scan": "clean", "platform": "GitHub only (not Cloudflare)"}
    open(os.path.join(dist, "manifest.json"), "w", encoding="utf-8").write(
        json.dumps(manifest, ensure_ascii=False, indent=2))
    print(f"zip: {zip_path} ({len(entries)} files) sha256={sha[:16]}…")
    print("OK")


if __name__ == "__main__":
    main()

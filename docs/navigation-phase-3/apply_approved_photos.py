"""Owner-approved photo-only import. Defaults to read-only planning."""

import argparse
import base64
import getpass
import hashlib
import io
import json
from pathlib import Path
import urllib.error
import urllib.request

from PIL import Image, ImageChops, ImageStat

ORIGIN = "https://hsr-bms-backend.onrender.com"
ROOT = Path(__file__).resolve().parent


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Unexpected redirect; no credentials or photos forwarded")


def fingerprint(menu):
    stable = {name: {key: value for key, value in row.items() if key != "photo_id"}
              for name, row in menu.items()}
    return hashlib.sha256(json.dumps(stable, sort_keys=True).encode()).hexdigest()


def make_plan(menu, entries):
    assert len(entries) == len({row["name"] for row in entries}) == 31
    plan = []
    for entry in entries:
        item = menu.get(entry["name"])
        status = "missing"
        if item:
            status = "existing-photo" if item.get("photo_id") else "ready"
            if item["category"] != entry["category"]:
                status = "category-mismatch"
            if not isinstance(item.get("id"), int):
                status = "missing-stable-id"
        plan.append({"name": entry["name"], "status": status,
                     "id": item.get("id") if item else None})
    return plan


def verify_image(raw, candidate):
    with Image.open(io.BytesIO(raw)) as actual, Image.open(io.BytesIO(candidate)) as source:
        actual.load()
        assert actual.format == "WEBP" and actual.n_frames == 1
        assert max(actual.size) <= 320 and len(raw) <= 65536
        assert actual.size == source.size
        # Re-encoding can differ across platforms, so verify decoded pixels too.
        error = ImageStat.Stat(ImageChops.difference(actual.convert("RGB"), source.convert("RGB"))).rms
        assert max(error) < 12, f"Stored image differs from approved candidate: {error}"
    return hashlib.sha256(raw).hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--expected-revision", required=True)
    parser.add_argument("--username", default="admin")
    args = parser.parse_args()
    entries = json.loads((ROOT / "photo-review/manifest.json").read_text())
    for entry in entries:
        candidate = (ROOT / "photo-review" / entry["thumbnail"]).read_bytes()
        assert hashlib.sha256(candidate).hexdigest() == entry["thumbnail_sha256"]
        assert entry["status"] == "proposed-not-assigned"
        verify_image(candidate, candidate)

    opener = urllib.request.build_opener(NoRedirect())
    token = None

    def request(path, body=None, method="GET", binary=False):
        headers = {"Accept": "application/json", "Cache-Control": "no-store"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(ORIGIN + path, data=data, headers=headers, method=method)
        try:
            with opener.open(req, timeout=40) as response:
                raw = response.read()
                return raw if binary else json.loads(raw)
        except urllib.error.HTTPError as error:
            raise RuntimeError(f"{method} {path}: HTTP {error.code}") from None

    health = request("/health")
    assert health["status"] == "ok" and health["revision"] == args.expected_revision
    password = getpass.getpass("Existing live Owner password (not saved): ")
    login = request("/auth/login", {"username": args.username, "password": password}, "POST")
    password = None
    assert login["role"] == "admin"
    token = login["token"]
    before = request("/settings/menu")
    plan = make_plan(before, entries)
    report = {"revision": health["revision"], "applied": args.apply,
              "before_non_photo_sha256": fingerprint(before), "plan": plan,
              "extra_live_items": sorted(set(before) - {row["name"] for row in entries}),
              "uploaded": [], "already_matching": [], "preserved_existing": []}
    print(json.dumps({"mode": "apply" if args.apply else "read-only-plan", "plan": plan}, indent=2), flush=True)
    output = ROOT / "deployment" / ("photo-assignment.json" if args.apply else "photo-plan.json")
    output.parent.mkdir(exist_ok=True)
    try:
        for entry, step in zip(entries, plan):
            if step["status"] not in {"ready", "existing-photo"}:
                continue
            candidate = (ROOT / "photo-review" / entry["thumbnail"]).read_bytes()
            existing = before[entry["name"]].get("photo_id")
            if existing:
                raw = request(f"/settings/photos/{existing}", binary=True)
                try:
                    verify_image(raw, candidate)
                    report["already_matching"].append(entry["name"])
                except (AssertionError, OSError):
                    report["preserved_existing"].append(entry["name"])
                continue
            if not args.apply:
                continue
            # Never replay a PUT: an ambiguous response is investigated, not retried.
            result = request(f"/settings/menu/{step['id']}/photo", {
                "expected_photo_id": None,
                "image": "data:image/webp;base64," + base64.b64encode(candidate).decode(),
            }, "PUT")
            photo_id = result["photo_id"]
            raw = request(f"/settings/photos/{photo_id}", binary=True)
            sha = verify_image(raw, candidate)
            report["uploaded"].append({"name": entry["name"], "photo_id": photo_id,
                                       "stored_bytes": len(raw), "sha256": sha})
            print(f"Verified {len(report['uploaded'])}: {entry['name']}", flush=True)
        after = request("/settings/menu")
        report["after_non_photo_sha256"] = fingerprint(after)
        report["non_photo_menu_unchanged"] = fingerprint(before) == fingerprint(after)
        assert report["non_photo_menu_unchanged"], "Menu changed concurrently; stopped"
        report["food_and_drink_with_photos"] = sum(bool(after.get(row["name"], {}).get("photo_id")) for row in entries)
        report["total_menu_items"] = len(after)
        report["completed"] = True
    finally:
        output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({key: value for key, value in report.items() if key != "plan"}, indent=2))


if __name__ == "__main__":
    main()

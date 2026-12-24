import urllib.request
import re
import html
import json
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOTS = [
    {"id": "1QeYKQEamuC1XYWq_ftsLuPqmsfBYl161", "universe": "DC", "collection": "DC Comics", "badge": "DC"},
    {"id": "1-0-G5WCbZH5WG7Iz2ZVLlw2mlaSUp0cP", "universe": "DC", "collection": "DC Absoluto", "badge": "DC ABSOLUTO"},
    {"id": "1IShfGFxk8qG4JQ6TXk1vLHrXRp7KF7ci", "universe": "Marvel", "collection": "Marvel Comics", "badge": "MARVEL"},
    {"id": "1wXs64lZ0nOBAAWwGutDHfjO-TnfYO6Ee", "universe": "Marvel", "collection": "Marvel Drive", "badge": "MARVEL"},
    {"id": "133DuOi_vKT3pzmY6z8q6wpDIWDMULiEO", "universe": "X-Men", "collection": "X-Men Clássico", "badge": "X-MEN"},
    {"id": "1-KhC8KECOzbYfO6v8yTaX6xn0RAGbwR6", "universe": "X-Men", "collection": "X-Men Especial", "badge": "X-MEN"},
]

def fetch_folder(fid, retries=3):
    url = f"https://drive.google.com/embeddedfolderview?id={fid}#list"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    for attempt in range(retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=18) as resp:
                body = resp.read().decode("utf-8", errors="ignore")
            entries = re.findall(
                r'id="entry-([^"]+)".*?href="([^"]+)".*?flip-entry-title">(.*?)</div>',
                body,
                re.S
            )
            items = []
            for eid, href, name in entries:
                is_folder = "/folders/" in href
                m_folder = re.search(r'/folders/([^/?#]+)', href)
                m_file = re.search(r'/file/d/([^/?#]+)', href)
                target_id = (
                    m_folder.group(1) if m_folder
                    else (m_file.group(1) if m_file else eid)
                )
                items.append({
                    "id": target_id,
                    "name": html.unescape(name).strip(),
                    "isFolder": is_folder,
                })
            return items
        except Exception as e:
            if attempt < retries:
                time.sleep(0.6 * (attempt + 1))
            else:
                print(f"WARN: failed {fid}: {e}", flush=True)
                return []

def natural_key(s):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r'(\d+)', s)]

def crawl_all():
    collections = []
    visited_folders = set()

    with ThreadPoolExecutor(max_workers=16) as pool:
        root_futs = {pool.submit(fetch_folder, r["id"]): r for r in ROOTS}
        root_results = {}
        for fut in as_completed(root_futs):
            r = root_futs[fut]
            root_results[r["id"]] = fut.result()

        for r in ROOTS:
            top_items = sorted(root_results[r["id"]], key=lambda x: natural_key(x["name"]))
            col = {
                "id": r["id"],
                "universe": r["universe"],
                "name": r["collection"],
                "badge": r["badge"],
                "series": []
            }
            loose_files = []
            for item in top_items:
                if item["isFolder"]:
                    col["series"].append({
                        "id": item["id"],
                        "title": item["name"],
                        "issues": [],
                        "_pending_folders": [(item["id"], "")]
                    })
                else:
                    loose_files.append({
                        "id": item["id"],
                        "name": item["name"],
                        "arc": ""
                    })
            if loose_files:
                col["series"].insert(0, {
                    "id": r["id"] + "_singles",
                    "title": f"{r['collection']} — Edições Avulsas",
                    "issues": loose_files,
                    "_pending_folders": []
                })
            collections.append(col)

        # Full BFS up to depth 8 with cycle protection
        for depth in range(8):
            batch = []
            for ci, col in enumerate(collections):
                for si, ser in enumerate(col["series"]):
                    for fid, arc in ser["_pending_folders"]:
                        key = (ci, si, fid)
                        if key not in visited_folders:
                            visited_folders.add(key)
                            batch.append((ci, si, fid, arc))
                    ser["_pending_folders"] = []
            if not batch:
                break
            print(f"Depth {depth+1}: fetching {len(batch)} folders...", flush=True)
            futs = {pool.submit(fetch_folder, fid): (ci, si, fid, arc) for (ci, si, fid, arc) in batch}
            for fut in as_completed(futs):
                ci, si, fid, arc = futs[fut]
                children = fut.result()
                ser = collections[ci]["series"][si]
                for ch in children:
                    if ch["isFolder"]:
                        next_arc = f"{arc} / {ch['name']}" if arc else ch["name"]
                        ser["_pending_folders"].append((ch["id"], next_arc))
                    else:
                        ser["issues"].append({
                            "id": ch["id"],
                            "name": ch["name"],
                            "arc": arc
                        })

    total_series = 0
    total_issues = 0
    empty_series = []
    for col in collections:
        cleaned_series = []
        for ser in col["series"]:
            ser.pop("_pending_folders", None)
            ser["issues"].sort(key=lambda x: (natural_key(x["arc"]), natural_key(x["name"])))
            if not ser["issues"]:
                empty_series.append(f"{col['name']} / {ser['title']} ({ser['id']})")
                continue
            cover_id = ser["issues"][0]["id"]
            for iss in ser["issues"]:
                low = iss["name"].lower()
                if not (low.endswith(".cbz") or low.endswith(".cbr") or low.endswith(".zip") or low.endswith(".rar")):
                    cover_id = iss["id"]
                    break
            ser["coverId"] = cover_id
            ser["count"] = len(ser["issues"])
            cleaned_series.append(ser)
            total_series += 1
            total_issues += len(ser["issues"])
        col["series"] = cleaned_series
        col_issues = sum(s["count"] for s in cleaned_series)
        print(f"  {col['name']}: {len(cleaned_series)} series, {col_issues} issues", flush=True)

    if empty_series:
        print(f"EMPTY/INACCESSIBLE SERIES ({len(empty_series)}):", flush=True)
        for e in empty_series:
            print(f"  - {e}", flush=True)

    out = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "totalSeries": total_series,
        "totalIssues": total_issues,
        "collections": collections
    }
    with open("/home/antigravity/stfu911/comic-vault/catalog.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"DONE! {len(collections)} collections, {total_series} series, {total_issues} issues.", flush=True)

if __name__ == "__main__":
    crawl_all()

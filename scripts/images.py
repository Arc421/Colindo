#!/usr/bin/env python3
"""Find free-to-use photos, textures, HDRIs and 3D models, and store the chosen ones with their credit.

    images.py search "<words>" [--kind photo|texture|model|hdri] [--count 8] [--shape wide|tall|square] [--min-width 1200]
    images.py preview <id> ... --out <folder>
    images.py get <id> --out <folder> [--name hero] [--max-width 2000] [--res 1k|2k|4k]

Python 3.8+, standard library only. Optional key, read from the environment only: PEXELS_API_KEY.
No Unsplash: its API rules ask for images served from its own addresses, and this tool copies them into the project.
"""
import argparse, hashlib, html, io, json, os, re, shutil, socket, sys, tempfile, zipfile
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

UA = "colindo-images/1 (+https://github.com/Arc421/colindo)"
HOSTS = {
    "api.openverse.org", "live.staticflickr.com", "images.rawpixel.com", "cdn.stocksnap.io",
    "commons.wikimedia.org", "upload.wikimedia.org", "thumb.wikimedia.org",
    "api.pexels.com", "images.pexels.com",
    "api.polyhaven.com", "cdn.polyhaven.com", "dl.polyhaven.org",
    "ambientcg.com", "acg-media.struffelproductions.com", "acg-download.struffelproductions.com",
}
LIMIT = 60 * 1024 * 1024
ZIP_TOTAL = 300 * 1024 * 1024
# Widths Wikimedia serves as thumbnails.
WIKI_WIDTHS = (250, 330, 500, 960, 1280, 1920, 3840)
ASSET_EXT = {".jpg", ".jpeg", ".png", ".exr", ".hdr", ".obj", ".mtl", ".fbx", ".glb", ".gltf", ".bin",
             ".usd", ".usda", ".usdc", ".usdz", ".mtlx", ".blend", ".tres"}
MAGIC = {".jpg": b"\xff\xd8\xff", ".png": b"\x89PNG\r\n\x1a\n", ".gif": b"GIF8", ".exr": b"v/1\x01",
         ".hdr": b"#?", ".glb": b"glTF", ".zip": b"PK\x03\x04", ".gltf": b"{"}


class Refused(Exception):
    """An error whose message is safe to show (never contains a key)."""


# ---------- network ----------

def check_url(url):
    u = urlsplit(url)
    if u.scheme != "https" or u.hostname not in HOSTS or u.netloc.lower() != u.hostname:
        raise Refused("refused address: %s://%s" % (u.scheme, u.hostname))
    return url


class Guard(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


OPENER = build_opener(Guard)


def fetch(url, auth=None):
    req = Request(check_url(url), headers={"User-Agent": UA})
    if auth:
        req.add_unredirected_header("Authorization", auth)  # never follows a redirect
    with OPENER.open(req, timeout=30) as r:
        check_url(r.geturl())
        if int(r.headers.get("Content-Length") or 0) > LIMIT:
            raise Refused("file over 60 MB")
        data = r.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise Refused("file over 60 MB")
    return data


def api(url, params=None, auth=None):
    return json.loads(fetch(url + ("?" + urlencode(params) if params else ""), auth).decode("utf-8"))


def reason(e):
    """Short and key-free: exception texts can carry header values, so only our own are shown."""
    if isinstance(e, Refused):
        return str(e)
    if isinstance(e, HTTPError):
        return "HTTP %d" % e.code
    if isinstance(e, socket.timeout) or isinstance(getattr(e, "reason", None), socket.timeout):
        return "timeout"
    if isinstance(e, URLError):
        return "network error"
    if isinstance(e, (ValueError, KeyError, TypeError, AttributeError)):
        return "bad response"
    return type(e).__name__


# ---------- licences and items ----------

def text(s, limit=120):
    """Source text goes into Markdown and into the model's context: flatten it."""
    s = html.unescape(re.sub(r"<[^>]*>", " ", str(s or "")))
    s = re.sub(r"[\[\]`<>|\x00-\x1f]+", " ", s)
    return " ".join(s.split())[:limit]


def link(url):
    url = str(url or "")
    return quote(url, safe=":/?=&%#.,-_~+@;!$'*") if url.startswith(("https://", "http://")) else ""


def licence(code, version="", url=""):
    """None when commercial use or changes are not allowed, or the licence is unknown."""
    c = re.sub(r"[\s_]+", "-", str(code or "").strip().lower())
    if c in ("cc0", "cc-zero") or c.startswith("cc0-"):
        return {"licence": "CC0", "licence_url": "https://creativecommons.org/publicdomain/zero/1.0/", "credit_required": False}
    if c in ("pd", "pdm", "public-domain") or c.startswith("pd-"):
        return {"licence": "Public domain", "licence_url": link(url) or "https://creativecommons.org/publicdomain/mark/1.0/",
                "credit_required": False}
    m = re.match(r"(?:cc-)?by(-sa)?(?:-(\d\.\d)(?:-[a-z]{2,})?)?$", c)
    if not m:
        return None
    kind, v = "by-sa" if m.group(1) else "by", m.group(2) or version or "4.0"
    out = {"licence": "CC %s %s" % (kind.upper(), v), "credit_required": True,
           "licence_url": link(url) or "https://creativecommons.org/licenses/%s/%s/" % (kind, v)}
    if m.group(1):
        out["share_alike"] = True
    return out


PEXELS = {"licence": "Pexels", "licence_url": "https://www.pexels.com/license/", "credit_required": False}
CC0 = licence("cc0")


def item(source, ident, title, author, lic, page, thumb, file, width, height):
    d = {"id": "%s:%s" % (source, ident), "source": source, "title": text(title) or str(ident),
         "author": text(author) or "unknown", "page": link(page), "thumb": thumb, "file": file,
         "width": width, "height": height}
    d.update(lic)
    return d


# ---------- photo sources ----------

def openverse_item(r):
    lic = licence(r.get("license"), r.get("license_version"), r.get("license_url"))
    if not lic or urlsplit(r.get("url") or "").hostname not in HOSTS:
        return None
    return item("openverse", r["id"], r.get("title"), r.get("creator"), lic, r.get("foreign_landing_url"),
                "https://api.openverse.org/v1/images/%s/thumb/" % r["id"], r["url"], r.get("width"), r.get("height"))


def openverse_search(q, n, shape):
    p = {"q": q, "page_size": min(n, 20), "license": "cc0,pdm,by,by-sa", "source": "flickr,wikimedia,rawpixel,stocksnap"}
    if shape:
        p["aspect_ratio"] = shape
    return [openverse_item(r) for r in api("https://api.openverse.org/v1/images/", p)["results"]]


def wikimedia_pages(params, width):
    p = {"action": "query", "format": "json", "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": width}
    p.update(params)
    d = api("https://commons.wikimedia.org/w/api.php", p)
    if "error" in d:
        raise Refused("API error")
    pages = sorted(d.get("query", {}).get("pages", {}).values(), key=lambda x: x.get("index", 0))
    out = []
    for page in pages:
        info = (page.get("imageinfo") or [{}])[0]
        meta = {k: v.get("value") for k, v in (info.get("extmetadata") or {}).items()}
        lic = licence(meta.get("License") or meta.get("LicenseShortName"), url=meta.get("LicenseUrl"))
        if lic and info.get("mime") in ("image/jpeg", "image/png", "image/webp"):
            title = re.sub(r"^File:|\.\w+$", "", page.get("title", ""))
            out.append(item("wikimedia", page["pageid"], title, meta.get("Attribution") or meta.get("Artist"), lic, info.get("descriptionurl"),
                            info.get("thumburl") or info["url"], info["url"], info.get("width"), info.get("height")))
    return out


def wikimedia_search(q, n, shape):
    return wikimedia_pages({"generator": "search", "gsrsearch": "filetype:bitmap " + q, "gsrnamespace": 6,
                            "gsrlimit": min(n, 50)}, 500)


def pexels_item(r):
    return item("pexels", r["id"], r.get("alt"), r.get("photographer"), PEXELS, r.get("url"),
                r["src"]["medium"], r["src"]["original"], r.get("width"), r.get("height"))


def pexels_search(q, n, shape):
    p = {"query": q, "per_page": min(n, 80)}
    if shape:
        p["orientation"] = {"wide": "landscape", "tall": "portrait", "square": "square"}[shape]
    return [pexels_item(r) for r in api("https://api.pexels.com/v1/search", p, os.environ["PEXELS_API_KEY"])["photos"]]


# ---------- textures, HDRIs, 3D models ----------

PH_TYPE = {"hdri": "hdris", "texture": "textures", "model": "models"}
ACG_TYPE = {"hdri": "HDRI", "texture": "Material", "model": "3D-Model"}


def polyhaven_item(ident, a):
    size = a.get("max_resolution") or [None, None]
    return item("polyhaven", ident, a.get("name"), ", ".join(a.get("authors") or {}), CC0,
                "https://polyhaven.com/a/" + ident, str(a.get("thumbnail_url", "")).replace("format=webp", "format=png"),
                "https://api.polyhaven.com/files/" + ident, size[0], size[1])


def tokens(s):
    return re.findall(r"[^\W_]+", s.lower())


def forms(word):
    """The word, its plural and its singular."""
    out = {word, word + "s"}
    if word.endswith(("s", "x", "ch", "sh")):
        out.add(word + "es")
    if word.endswith("s"):
        out.add(word[:-1])
    if word.endswith("es") and word[:-2].endswith(("s", "x", "ch", "sh")):
        out.add(word[:-2])
    return out


def polyhaven_search(q, n, kind):
    """Poly Haven has no text search: rank the whole list by the words found."""
    words = [forms(w) for w in tokens(q)]
    scored = []
    for ident, a in api("https://api.polyhaven.com/assets", {"t": PH_TYPE[kind]}).items():
        hay = set(tokens(" ".join([ident, a.get("name", ""), a.get("category", "")] + a.get("tags", []) + a.get("categories", []))))
        title = set(tokens(ident + " " + a.get("name", "")))
        hits = sum(bool(w & hay) + bool(w & title) for w in words)  # a word in the name counts twice
        if hits:
            scored.append((-hits, -a.get("download_count", 0), ident, a))
    return [polyhaven_item(i, a) for _, _, i, a in sorted(scored, key=lambda s: s[:3])[:n]]


def ambientcg_assets(params):
    params["include"] = "displayData,imageData,downloadData"
    return api("https://ambientcg.com/api/v2/full_json", params)["foundAssets"]


def ambientcg_item(a):
    ident = a["assetId"]
    previews = a.get("previewImage") or {}
    return item("ambientcg", ident, a.get("displayName"), "ambientCG", CC0, "https://ambientcg.com/a/" + ident,
                previews.get("512-JPG-FFFFFF") or previews.get("512-PNG") or "",
                "https://ambientcg.com/a/" + ident, None, None)


def ambientcg_search(q, n, kind):
    return [ambientcg_item(a) for a in ambientcg_assets({"q": q, "type": ACG_TYPE[kind], "limit": n})]


def shaped(d, shape, min_width):
    w, h = d["width"], d["height"]
    if not shape and not min_width:
        return True
    if not w or (shape and not h) or w < min_width:
        return False
    if not shape:
        return True
    return {"wide": w / h >= 1.3, "tall": h / w >= 1.3, "square": 0.8 <= w / h <= 1.25}[shape]


def search(words, kind="photo", count=8, shape=None, min_width=1200):
    n = count * 3  # room for what the filters drop
    if kind == "photo":
        sources = [("openverse", openverse_search), ("wikimedia", wikimedia_search)]
        if os.environ.get("PEXELS_API_KEY"):
            sources.insert(0, ("pexels", pexels_search))
        extra = shape
    else:
        sources = [("polyhaven", polyhaven_search), ("ambientcg", ambientcg_search)]
        extra, shape, min_width = kind, None, 0
    lists, skipped = [], []
    for name, fn in sources:
        try:
            lists.append([d for d in fn(words, n, extra) if d])
        except Exception as e:  # one source down must not stop the others
            skipped.append({"source": name, "reason": reason(e)})
    every = [l[i] for i in range(max(map(len, lists), default=0)) for l in lists if i < len(l)]
    mixed = [d for d in every if shaped(d, shape, min_width)]
    # many Flickr photos are 1024 px wide: they fill a nearly empty list, unless a larger width was asked for
    if len(mixed) < min(3, count) and 1000 < min_width <= 1200:
        mixed += [d for d in every if d not in mixed and shaped(d, shape, 1000)]
    return {"results": mixed[:count], "skipped": skipped}


def lookup(full_id, width=500):
    source, _, ident = full_id.partition(":")
    if not re.match(r"[A-Za-z0-9_-]+$", ident):
        raise Refused("bad id: %s" % text(full_id))
    d = None
    if source == "openverse":
        d = openverse_item(api("https://api.openverse.org/v1/images/%s/" % ident))
    elif source == "wikimedia":
        found = wikimedia_pages({"pageids": ident}, width)
        d = found[0] if found else None
    elif source == "pexels":
        key = os.environ.get("PEXELS_API_KEY")
        if not key:
            raise Refused("PEXELS_API_KEY is not set")
        d = pexels_item(api("https://api.pexels.com/v1/photos/" + ident, auth=key))
    elif source == "polyhaven":
        a = api("https://api.polyhaven.com/info/" + ident)
        d = polyhaven_item(ident, a)
        d["kind"] = ("hdri", "texture", "model")[a["type"]]
    elif source == "ambientcg":
        found = ambientcg_assets({"id": ident})
        if found:
            d = ambientcg_item(found[0])
            # the API answers "3DModel" but is queried with "3D-Model"
            d["kind"] = {"HDRI": "hdri", "Material": "texture", "3DModel": "model"}.get(found[0]["dataType"])
            d["downloads"] = [x for f in found[0].get("downloadFolders", {}).values()
                              for c in f["downloadFiletypeCategories"].values() for x in c["downloads"]]
    else:
        raise Refused("unknown source: %s" % text(source))
    if not d:
        raise Refused("not found, or licence not allowed: %s" % full_id)
    return d


# ---------- files ----------

def image_ext(data):
    for ext in (".jpg", ".png", ".gif"):
        if data.startswith(MAGIC[ext]):
            return ext
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    raise Refused("not an image (SVG and web pages are refused)")


def image_size(data):
    """(width, height) from a PNG or JPEG header, else (None, None)."""
    # shortcut: the EXIF rotation is not read; read it if rotated camera originals show up swapped
    if data.startswith(MAGIC[".png"]) and data[12:16] == b"IHDR":
        return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
    if data.startswith(MAGIC[".jpg"]):
        i = 2
        while i + 9 <= len(data) and data[i] == 0xFF:
            marker = data[i + 1]
            if marker == 0xFF:  # padding
                i += 1
            elif 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                return int.from_bytes(data[i + 7:i + 9], "big"), int.from_bytes(data[i + 5:i + 7], "big")
            elif marker == 0x01 or 0xD0 <= marker <= 0xD8:  # markers without a length
                i += 2
            else:
                i += 2 + int.from_bytes(data[i + 2:i + 4], "big")
    return None, None


def check_magic(name, data):
    ext = os.path.splitext(name)[1].lower().replace(".jpeg", ".jpg")
    if ext in MAGIC and not data.startswith(MAGIC[ext]):
        raise Refused("wrong content for %s" % name)


def clean(name, fallback="image"):
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", str(name)).strip(".-")[:80] or fallback
    if re.match(r"(?i)(con|prn|aux|nul|com\d|lpt\d)(\.|$)", name):
        name = "_" + name
    return name


def safe_rel(path):
    """Relative path from an API or an archive, refused if it could leave its folder."""
    parts = str(path).split("/")
    if "\\" in path or ":" in path or any(p in ("", ".", "..") for p in parts):
        raise Refused("unsafe path in the download")
    return "/".join(clean(p) for p in parts)


def unzip(data):
    check_magic("a.zip", data)
    files, total = {}, 0
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for info in z.infolist():
            if info.filename.endswith("/"):
                continue
            rel = safe_rel(info.filename)
            if os.path.splitext(rel)[1].lower() not in ASSET_EXT:
                continue
            total += info.file_size
            if info.file_size > LIMIT or total > ZIP_TOTAL or len(files) >= 200:
                raise Refused("archive too large")
            files[rel] = z.read(info)  # zipfile never reads past the declared size
            check_magic(rel, files[rel])
    if not files:
        raise Refused("nothing usable in the archive")
    return files


def place(out, files, folder=None, taken=lambda name: False):
    """Write {relative path: bytes} without ever overwriting: identical files are reused, else -2, -3..."""
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    root = out.resolve()
    for i in range(1, 1000):
        suffix = "" if i == 1 else "-%d" % i
        targets = {}
        for rel, data in files.items():
            if folder:
                p = out / (folder + suffix) / rel
            else:
                stem, ext = os.path.splitext(rel)
                p = out / (stem + suffix + ext)
            targets[p] = data
        if all(not os.path.lexists(str(p)) or (not p.is_symlink() and p.is_file() and p.read_bytes() == d)
               for p, d in targets.items()) and not (folder and ((out / (folder + suffix)).is_symlink() or taken(folder + suffix))):
            break
    else:
        raise Refused("too many files with this name")
    for p, data in targets.items():
        p.parent.mkdir(parents=True, exist_ok=True)
        if root not in p.parent.resolve().parents and p.parent.resolve() != root:
            raise Refused("refusing to write outside the output folder")
        if not p.exists():
            with open(str(p), "xb") as f:
                f.write(data)
    return list(targets)


# A line this tool wrote (file or folder, then source page). Any other line belongs to the user.
CREDIT_LINE = re.compile(r'- `([^`]+)`(?: \(\d+ files?\))?: ".*" by .*\. Licence: \[[^\]]*\]\([^)]*\)'
                         r'(?: \(share-alike: adaptations keep this licence\))?\. Source: <([^>]*)>[\r\n]*$')


def read_credits(out):
    md = Path(out) / "CREDITS.md"
    if md.is_symlink():
        raise Refused("CREDITS.md is a link, not written")
    if not md.exists():
        return md, ""
    # bytes that are not UTF-8 and Windows line ends must come back unchanged
    with open(str(md), encoding="utf-8", errors="surrogateescape", newline="") as f:
        return md, f.read()


def credited_to_other(out, folder, page):
    """True when files still in this folder are credited to another asset."""
    for line in read_credits(out)[1].splitlines(True):
        m = CREDIT_LINE.match(line)
        if m and m.group(1).startswith(folder + "/") and m.group(2) != page and (Path(out) / m.group(1)).exists():
            return True
    return False


def credit(out, paths, d, folder=None):
    """One line per picture or per asset folder, replacing what this tool wrote before for it."""
    md, old = read_credits(out)
    out = Path(out)
    rels = [p.relative_to(out).as_posix() for p in paths]
    name, count = rels[0], ""
    if folder:
        name = folder + "/"
        n = sum(p.is_file() and not p.name.startswith(".") for p in (out / folder).rglob("*"))
        count = " (%d file%s)" % (n, "" if n == 1 else "s")
    line = '- `%s`%s: "%s" by %s. Licence: [%s](%s)%s. Source: <%s>' % (
        name, count, d["title"], d["author"], d["licence"], d["licence_url"],
        " (share-alike: adaptations keep this licence)" if d.get("share_alike") else "", d["page"])

    def stale(old_line):
        m = CREDIT_LINE.match(old_line)
        if not m:
            return False
        rel = m.group(1)
        # the second test covers the former format, one line per file of an asset
        return rel == name or bool(folder) and rel.startswith(name) and (
            m.group(2) == d["page"] or rel in rels or not (out / rel).exists())

    lines = old.splitlines(True)
    found = [i for i, x in enumerate(lines) if stale(x)]
    if len(found) == 1 and lines[found[0]].rstrip("\r\n") == line:
        return
    eol = "\r\n" if "\r\n" in old else "\n"
    kept = "".join(x for i, x in enumerate(lines) if i not in found)
    if not old:
        kept = "# Credits\n\n"
    elif kept and not kept.endswith(("\n", "\r")):
        kept += eol
    fd, tmp = tempfile.mkstemp(dir=str(out), prefix=".credits-")
    try:
        with open(fd, "w", encoding="utf-8", errors="surrogateescape", newline="") as f:
            f.write(kept + line + eol)
        if md.exists():
            shutil.copymode(str(md), tmp)
        else:
            os.chmod(tmp, 0o644)
        os.replace(tmp, str(md))
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def preview(ids, out):
    done, failed = [], []
    for i in ids:
        try:
            data = fetch(lookup(i)["thumb"])
            p = place(out, {clean(i.replace(":", "-")) + image_ext(data): data})[0]
            done.append({"id": i, "path": str(p)})
        except Exception as e:
            failed.append({"id": text(i), "reason": reason(e)})
    return {"previews": done, "failed": failed}


def ph_file(entry):
    data = fetch(entry["url"])
    if entry.get("md5") and hashlib.md5(data).hexdigest() != entry["md5"]:
        raise Refused("download does not match the source's checksum")
    check_magic(urlsplit(entry["url"]).path, data)
    return data


def asset_files(d, res):
    if d["source"] == "ambientcg":
        attr = {"texture": res.upper() + "-JPG", "model": "LQ-%s-JPG" % res.upper(), "hdri": res.upper()}.get(d["kind"])
        url = next((x["downloadLink"] for x in d["downloads"] if x["attribute"] == attr), None)
        if not url:
            raise Refused("no %s download for this asset" % res)
        return unzip(fetch(url))
    ident = d["id"].split(":", 1)[1]
    tree = api(d["file"])
    files = {}
    try:
        if d["kind"] == "hdri":
            entry = tree["hdri"][res]["hdr"]
            files[clean("%s_%s.hdr" % (ident, res))] = ph_file(entry)
        elif d["kind"] == "model":
            entry = tree["gltf"][res]["gltf"]
            files[clean("%s_%s.gltf" % (ident, res))] = ph_file(entry)
            for rel, sub in entry.get("include", {}).items():
                files[safe_rel(rel)] = ph_file(sub)
        else:
            for name, sizes in tree.items():
                # packed, DirectX and engine-specific files are left out
                if name in ("blend", "gltf", "mtlx", "usd", "arm", "nor_dx") or res not in sizes:
                    continue
                entry = sizes[res].get("jpg") or sizes[res].get("png")
                if entry:
                    files[safe_rel(entry["url"].rsplit("/", 1)[-1])] = ph_file(entry)
    except KeyError:
        raise Refused("no %s download for this asset" % res)
    if not files:
        raise Refused("no %s download for this asset" % res)
    return files


def get(full_id, out, name=None, max_width=2000, res="2k"):
    step = max([w for w in WIKI_WIDTHS if w <= max_width], default=WIKI_WIDTHS[0])
    d = lookup(full_id, step)
    base = clean(name or d["title"])
    folder, width, height = None, None, None
    if d["source"] in ("polyhaven", "ambientcg"):
        paths = place(out, asset_files(d, res), folder=base,
                      taken=lambda name: credited_to_other(out, name, d["page"]))
        folder = paths[0].relative_to(Path(out)).parts[0]
    else:
        url = d["file"]
        if d["source"] == "wikimedia":
            url = d["thumb"]
        elif d["source"] == "pexels":
            url += "?" + urlencode({"auto": "compress", "cs": "tinysrgb", "w": max_width})
        data = fetch(url)
        ext = image_ext(data)
        width, height = image_size(data)
        paths = place(out, {re.sub(r"(?i)\.(jpe?g|png|webp|gif)$", "", base) + ext: data})
    credit(out, paths, d, folder)
    result = {"id": full_id, "files": [str(p) for p in paths], "credits": str(Path(out) / "CREDITS.md"),
            "title": d["title"], "author": d["author"], "licence": d["licence"], "page": d["page"],
            "credit_required": d["credit_required"], "share_alike": d.get("share_alike", False),
              "width": width, "height": height}
    if width and width > max_width:
        result["note"] = "%d px wide, more than the %d asked: resize it before putting it on a web page" % (width, max_width)
    return result


def main(argv=None):
    ap = argparse.ArgumentParser(description="Free images, textures and 3D models with their licence.")
    sub = ap.add_subparsers(dest="cmd")
    s = sub.add_parser("search")
    s.add_argument("words")
    s.add_argument("--kind", choices=["photo", "texture", "model", "hdri"], default="photo")
    s.add_argument("--count", type=int, default=8)
    s.add_argument("--shape", choices=["wide", "tall", "square"])
    s.add_argument("--min-width", type=int, default=1200)
    p = sub.add_parser("preview")
    p.add_argument("ids", nargs="+")
    p.add_argument("--out", required=True)
    g = sub.add_parser("get")
    g.add_argument("id")
    g.add_argument("--out", required=True)
    g.add_argument("--name")
    g.add_argument("--max-width", type=int, default=2000)
    g.add_argument("--res", choices=["1k", "2k", "4k"], default="2k")
    a = ap.parse_args(argv)
    try:
        if a.cmd == "search":
            result = search(a.words, a.kind, max(1, a.count), a.shape, a.min_width)
        elif a.cmd == "preview":
            result = preview(a.ids, a.out)
        elif a.cmd == "get":
            result = get(a.id, a.out, a.name, a.max_width, a.res)
        else:
            ap.print_help()
            return 2
    except Exception as e:
        print("error: " + reason(e), file=sys.stderr)
        return 1
    print(json.dumps(result, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())

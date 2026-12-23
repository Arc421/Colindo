#!/usr/bin/env python3
"""Self-check of scripts/images.py: python3 tests/test_images.py (no dependency, no network)."""
import hashlib, io, json, os, sys, tempfile, zipfile
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
sys.dont_write_bytecode = True
import images  # noqa: E402

JPG = b"\xff\xd8\xff\xe0fake"
PNG = b"\x89PNG\r\n\x1a\nfake"
ROUTES, SEEN = {}, []


class Response(io.BytesIO):
    def __init__(self, url, data):
        super().__init__(data)
        self.url, self.headers = url, {}

    def geturl(self):
        return self.url


class Opener:
    def open(self, req, timeout=None):
        url = req.full_url
        SEEN.append((url, dict(req.unredirected_hdrs), dict(req.headers)))
        value = ROUTES.get(url.split("?")[0])
        if value is None:
            raise HTTPError(url, 404, "not found", {}, None)
        if isinstance(value, Exception):
            raise value
        if isinstance(value, tuple):  # ("final url", data): what a followed redirect looks like
            return Response(*value)
        return Response(url, value if isinstance(value, bytes) else json.dumps(value).encode())


images.OPENER = Opener()


def raises(fn, *a):
    try:
        fn(*a)
    except images.Refused as e:
        return str(e)
    raise AssertionError("not refused: %r" % (a,))


def ov(ident, lic, url=None, width=2000, height=1000):
    return {"id": ident, "title": "T " + ident, "creator": "Ann", "license": lic, "license_version": "2.0",
            "foreign_landing_url": "https://www.flickr.com/p/" + ident, "width": width, "height": height,
            "url": url or "https://live.staticflickr.com/%s.jpg" % ident}


def wiki(pageid, code, mime="image/jpeg", url="https://upload.wikimedia.org/a.jpg"):
    return {"pageid": pageid, "title": "File:Forest.jpg", "index": pageid, "imageinfo": [{
        "url": url, "thumburl": "https://thumb.wikimedia.org/thumb.jpg", "width": 3000, "height": 2000, "mime": mime,
        "descriptionurl": "https://commons.wikimedia.org/wiki/File:Forest.jpg",
        "extmetadata": {"License": {"value": code}, "Artist": {"value": '<a href="//x">Bob [x](y)</a>'}}}]}


def photo_routes():
    ROUTES.clear()
    ROUTES["https://api.openverse.org/v1/images/"] = {"results": [
        ov("aa", "by-sa"), ov("bb", "by-nc"), ov("cc", "by-nd"), ov("dd", "sampling+"),
        ov("ee", "cc0", url="https://evil.example/x.jpg"), ov("ff", "pdm", width=800)]}
    ROUTES["https://commons.wikimedia.org/w/api.php"] = {"query": {"pages": {
        "1": wiki(1, "cc-by-4.0"), "2": wiki(2, "cc-by-nc-4.0"), "3": wiki(3, ""), "4": wiki(4, "pd", "image/svg+xml"),
        "5": wiki(5, "cc0")}}}
    ROUTES["https://api.pexels.com/v1/search"] = {"photos": [
        {"id": 7, "width": 4000, "height": 2000, "url": "https://www.pexels.com/photo/7/", "photographer": "Cid",
         "alt": "Pines", "src": {"medium": "https://images.pexels.com/m.jpg", "original": "https://images.pexels.com/o.jpg"}}]}


def test_licences_and_sources(tmp):
    photo_routes()
    r = images.search("forest", count=20)
    ids = {d["id"] for d in r["results"]}
    assert ids == {"openverse:aa", "wikimedia:1", "wikimedia:5"}, ids  # no key: two sources only
    by = {d["id"]: d for d in r["results"]}
    assert by["openverse:aa"]["share_alike"] and by["openverse:aa"]["licence"] == "CC BY-SA 2.0"
    assert by["wikimedia:1"]["credit_required"] and not by["wikimedia:5"]["credit_required"]
    assert by["wikimedia:1"]["author"] == "Bob x (y)", by["wikimedia:1"]["author"]
    assert not r["skipped"]
    assert images.search("forest", count=20, shape="tall")["results"] == []
    assert "openverse:ff" in {d["id"] for d in images.search("forest", count=20, min_width=0)["results"]}
    for bad in ("by-nc-sa", "by-nd-4.0", "cc-by-nc-sa-3.0-de", "gfdl", "", None):
        assert images.licence(bad) is None, bad


def test_keys(tmp):
    photo_routes()
    os.environ["PEXELS_API_KEY"] = "SECRET-P"
    try:
        del SEEN[:]
        r = images.search("forest", count=20)
        assert "pexels:7" in {d["id"] for d in r["results"]}
        for url, unredirected, headers in SEEN:
            assert "SECRET" not in url + str(headers)
            host = urlsplit(url).hostname
            assert ("Authorization" in unredirected) == (host == "api.pexels.com"), host
        ROUTES["https://api.pexels.com/v1/search"] = ValueError("Invalid header value b'SECRET-P'")
        out = json.dumps(images.search("forest"))
        assert "SECRET" not in out and "bad response" in out, out
        ROUTES["https://api.pexels.com/v1/search"] = HTTPError("u", 401, "SECRET-P", {}, None)
        out = json.dumps(images.search("forest"))
        assert "SECRET" not in out and "HTTP 401" in out, out
    finally:
        del os.environ["PEXELS_API_KEY"]


def test_failing_source(tmp):
    photo_routes()
    for failure, why in ((HTTPError("u", 429, "slow down", {}, None), "HTTP 429"), (TimeoutError(), None),
                         (b"<html>", "bad response"), ({"unexpected": 1}, "bad response")):
        ROUTES["https://api.openverse.org/v1/images/"] = failure
        r = images.search("forest")
        assert r["results"] and r["skipped"][0]["source"] == "openverse", r
        assert why is None or r["skipped"][0]["reason"] == why, r["skipped"]


def test_hosts_and_redirects(tmp):
    for url in ("http://api.openverse.org/x", "https://evil.example/x", "https://api.openverse.org.evil.example/",
                "https://user@ambientcg.com/", "https://ambientcg.com:8443/", "file:///etc/passwd"):
        raises(images.check_url, url)
    raises(images.Guard().redirect_request, None, None, 302, "Found", {}, "https://evil.example/a.jpg")
    ROUTES["https://ambientcg.com/x"] = ("https://evil.example/a.jpg", JPG)
    raises(images.fetch, "https://ambientcg.com/x")
    old, images.LIMIT = images.LIMIT, 3
    ROUTES["https://ambientcg.com/big"] = JPG
    assert "60 MB" in raises(images.fetch, "https://ambientcg.com/big")
    images.LIMIT = old


def test_wrong_content(tmp):
    for data in (b"<svg xmlns='x'/>", b"<?xml?><svg/>", b"<!doctype html>", b"PK\x03\x04"):
        raises(images.image_ext, data)
    assert images.image_ext(PNG) == ".png"
    raises(images.check_magic, "a.jpg", PNG)
    raises(images.unzip, b"<html>")
    ROUTES.clear()
    ROUTES["https://api.openverse.org/v1/images/aa/"] = ov("aa", "by")
    ROUTES["https://live.staticflickr.com/aa.jpg"] = b"<svg/>"
    raises(images.get, "openverse:aa", tmp)
    assert not list(tmp.iterdir())
    raises(images.lookup, "openverse:../../x")


def test_get_credits_no_duplicate(tmp):
    ROUTES.clear()
    ROUTES["https://api.openverse.org/v1/images/aa/"] = ov("aa", "by")
    ROUTES["https://live.staticflickr.com/aa.jpg"] = JPG
    first = images.get("openverse:aa", tmp, name="hero.jpg")
    again = images.get("openverse:aa", tmp, name="hero")
    assert first["files"] == again["files"] == [str(tmp / "hero.jpg")], (first, again)
    md = (tmp / "CREDITS.md").read_text(encoding="utf-8")
    assert md.count("`hero.jpg`") == 1 and "[CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)" in md, md
    assert "Ann" in md and "flickr.com/p/aa" in md
    (tmp / "other.jpg").write_bytes(b"mine")
    r = images.get("openverse:aa", tmp, name="other")
    assert r["files"] == [str(tmp / "other-2.jpg")] and (tmp / "other.jpg").read_bytes() == b"mine"
    assert "`other-2.jpg`" in (tmp / "CREDITS.md").read_text(encoding="utf-8")


def test_clean_names(tmp):
    assert images.clean("../../etc/passwd") == "etc-passwd"
    assert images.clean("a b:c*?.jpg") == "a-b-c-.jpg"
    assert images.clean("...") == "image" and images.clean("CON") == "_CON" and images.clean("nul.png") == "_nul.png"
    for bad in ("../x", "/x", "a/../../x", "a\\b", "C:/x", "a//b"):
        raises(images.safe_rel, bad)


def make_zip(files):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)
    return b.getvalue()


def test_zip_traversal(tmp):
    for bad in ("../evil.jpg", "/evil.jpg", "a/../../evil.jpg"):
        raises(images.unzip, make_zip({bad: JPG}))
    assert sorted(images.unzip(make_zip({"a.jpg": JPG, "run.exe": b"MZ", "i.svg": b"<svg/>", "m.obj": b"v"}))) == ["a.jpg", "m.obj"]
    raises(images.unzip, make_zip({"a.jpg": PNG}))
    ROUTES.clear()
    ROUTES["https://ambientcg.com/api/v2/full_json"] = {"foundAssets": [{
        "assetId": "Wood1", "dataType": "Material", "displayName": "Wood 1", "downloadFolders": {"default": {
            "downloadFiletypeCategories": {"zip": {"downloads": [
                {"attribute": "2K-JPG", "downloadLink": "https://ambientcg.com/get?file=Wood1_2K-JPG.zip"}]}}}}}]}
    ROUTES["https://ambientcg.com/get"] = make_zip({"Wood1_Color.jpg": JPG})
    r = images.get("ambientcg:Wood1", tmp / "out", name="floor")
    assert r["files"] == [str(tmp / "out/floor/Wood1_Color.jpg")] and r["licence"] == "CC0"
    assert images.get("ambientcg:Wood1", tmp / "out", name="floor")["files"] == r["files"]
    assert (tmp / "out/CREDITS.md").read_text(encoding="utf-8").count("- `floor/` (1 file):") == 1
    assert "no 4k" in raises(images.get, "ambientcg:Wood1", tmp / "out", "floor", 2000, "4k")
    asset = ROUTES["https://ambientcg.com/api/v2/full_json"]["foundAssets"][0]
    asset["dataType"] = "3DModel"  # what the real API answers for models
    asset["downloadFolders"]["default"]["downloadFiletypeCategories"]["zip"]["downloads"][0]["attribute"] = "LQ-2K-JPG"
    assert images.get("ambientcg:Wood1", tmp / "model")["files"]


def test_polyhaven(tmp):
    ROUTES.clear()
    asset = {"name": "Oak Chair", "type": 2, "tags": ["wood"], "categories": ["furniture"], "authors": {"Eve": "All"},
             "download_count": 5, "thumbnail_url": "https://cdn.polyhaven.com/t.png?format=webp"}
    ROUTES["https://api.polyhaven.com/assets"] = {"oak_chair": asset, "rock": dict(asset, name="Rock", tags=[], categories=[])}
    ROUTES["https://ambientcg.com/api/v2/full_json"] = HTTPError("u", 500, "x", {}, None)
    r = images.search("chairs", kind="model")
    assert [d["id"] for d in r["results"]] == ["polyhaven:oak_chair"] and r["skipped"][0]["reason"] == "HTTP 500", r
    base = "https://dl.polyhaven.org/f/"
    md5 = lambda b: hashlib.md5(b).hexdigest()
    gltf = {"url": base + "c.gltf", "md5": md5(b"{}"),
            "include": {"textures/d.jpg": {"url": base + "d.jpg", "md5": md5(JPG)}}}
    ROUTES.update({"https://api.polyhaven.com/info/oak_chair": asset,
                   "https://api.polyhaven.com/files/oak_chair": {"gltf": {"2k": {"gltf": gltf}}},
                   base + "c.gltf": b"{}", base + "d.jpg": JPG})
    files = images.get("polyhaven:oak_chair", tmp)["files"]
    assert files == [str(tmp / "Oak-Chair/oak_chair_2k.gltf"), str(tmp / "Oak-Chair/textures/d.jpg")], files
    ROUTES[base + "d.jpg"] = JPG + b"altered"
    assert "checksum" in raises(images.get, "polyhaven:oak_chair", tmp)
    gltf["include"] = {"../../up.jpg": {"url": base + "d.jpg"}}
    assert "unsafe" in raises(images.get, "polyhaven:oak_chair", tmp)


def test_preview_and_command(tmp):
    photo_routes()
    ROUTES["https://api.openverse.org/v1/images/aa/"] = ov("aa", "by")
    ROUTES["https://api.openverse.org/v1/images/aa/thumb/"] = PNG
    r = images.preview(["openverse:aa", "nope:1"], tmp)
    assert r["previews"][0]["path"] == str(tmp / "openverse-aa.png") and r["failed"][0]["id"] == "nope:1", r
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        assert images.main(["search", "forest", "--count", "2"]) == 0
        assert images.main(["get", "nope:1", "--out", str(tmp)]) == 1
    assert len(json.loads(out.getvalue())["results"]) == 2 and "unknown source" in err.getvalue()


def test_credit_follows_the_picture(tmp):
    ROUTES.clear()
    for ident, author in (("aa", "Ann"), ("bb", "Ben")):
        ROUTES["https://api.openverse.org/v1/images/%s/" % ident] = dict(ov(ident, "by"), creator=author)
        ROUTES["https://live.staticflickr.com/%s.jpg" % ident] = JPG + ident.encode()
    hand = b"# Mine\r\n- `hero.jpg`: caf\xe9, my note\r\nlast line, no newline"
    (tmp / "CREDITS.md").write_bytes(hand)
    images.get("openverse:aa", tmp, name="hero")
    (tmp / "hero.jpg").unlink()
    images.get("openverse:bb", tmp, name="hero")
    md = (tmp / "CREDITS.md").read_bytes()
    assert md.startswith(hand + b"\r\n") and b"by Ben" in md and b"by Ann" not in md, md
    images.get("openverse:bb", tmp, name="hero")
    assert (tmp / "CREDITS.md").read_bytes() == md
    ROUTES["https://live.staticflickr.com/aa.jpg"] = PNG
    images.get("openverse:aa", tmp, name="hero")
    md = (tmp / "CREDITS.md").read_bytes()
    assert b"`hero.png`" in md and b"by Ann" in md and b"by Ben" in md and (tmp / "hero.jpg").exists()
    assert not list(tmp.glob(".credits-*"))


def acg(ident, *names):
    ROUTES["https://ambientcg.com/api/v2/full_json"] = {"foundAssets": [{
        "assetId": ident, "dataType": "Material", "displayName": ident, "downloadFolders": {"default": {
            "downloadFiletypeCategories": {"zip": {"downloads": [
                {"attribute": "2K-JPG", "downloadLink": "https://ambientcg.com/get"}]}}}}}]}
    ROUTES["https://ambientcg.com/get"] = make_zip({n: JPG for n in names})
    return "ambientcg:" + ident


def test_one_line_per_asset(tmp):
    ROUTES.clear()
    (tmp / "floor").mkdir()
    old = ['- `floor/%s`: "Wood1" by ambientCG. Licence: [CC0](https://x). Source: <https://ambientcg.com/a/Wood1>\n' % n
           for n in ("a.jpg", "b.jpg")]
    for n in ("a.jpg", "b.jpg"):
        (tmp / "floor" / n).write_bytes(JPG)
    (tmp / "CREDITS.md").write_text("# Credits\n\n" + "".join(old) + "by hand\n", encoding="utf-8")
    images.get(acg("Wood1", "a.jpg", "b.jpg"), tmp, name="floor")
    md = (tmp / "CREDITS.md").read_text(encoding="utf-8")
    assert "- `floor/` (2 files):" in md and "floor/a.jpg" not in md and "by hand\n" in md, md
    r = images.get(acg("Wood2", "c.jpg"), tmp, name="floor")  # another asset never shares a folder
    assert r["files"] == [str(tmp / "floor-2/c.jpg")] and r["width"] is None, r
    md = (tmp / "CREDITS.md").read_text(encoding="utf-8")
    assert "a/Wood1>" in md and "- `floor-2/` (1 file):" in md, md
    for p in (tmp / "floor").iterdir():
        p.unlink()
    (tmp / "floor").rmdir()
    images.get(acg("Wood3", "d.jpg"), tmp, name="floor")
    md = (tmp / "CREDITS.md").read_text(encoding="utf-8")
    assert md.count("`floor/`") == 1 and "Wood1" not in md and "a/Wood3>" in md, md


def jpeg(w, h):
    return (b"\xff\xd8\xff\xe0\x00\x04ab\xff\xc2\x00\x11\x08" + h.to_bytes(2, "big") + w.to_bytes(2, "big") + b"\x03")


def test_real_size_and_note(tmp):
    png = images.MAGIC[".png"] + b"\x00\x00\x00\rIHDR" + (30).to_bytes(4, "big") + (20).to_bytes(4, "big")
    assert images.image_size(png) == (30, 20) and images.image_size(jpeg(6000, 4000)) == (6000, 4000)
    for bad in (JPG, PNG, b"GIF89a", jpeg(1, 1)[:9]):
        assert images.image_size(bad) == (None, None), bad
    ROUTES.clear()
    ROUTES["https://api.openverse.org/v1/images/aa/"] = ov("aa", "by")
    ROUTES["https://live.staticflickr.com/aa.jpg"] = jpeg(6000, 4000)
    r = images.get("openverse:aa", tmp)
    assert (r["width"], r["height"]) == (6000, 4000) and "resize" in r["note"], r
    assert "note" not in images.get("openverse:aa", tmp, max_width=6000)


def test_whole_words(tmp):
    ROUTES.clear()
    base = {"type": 2, "download_count": 1}
    ROUTES["https://api.polyhaven.com/assets"] = {
        "carrot": dict(base, name="Carrot"), "jacaranda": dict(base, name="Jacaranda"),
        "old_car_01": dict(base, name="Old Car"), "toys": dict(base, name="Toys", tags=["cars"]),
        "box": dict(base, name="Box")}
    found = lambda q: [d["id"].split(":")[1] for d in images.polyhaven_search(q, 9, "model")]
    assert found("car") == found("cars") == ["old_car_01", "toys"], found("car")
    assert found("boxes") == ["box"]


def test_small_photos_fill_a_short_list(tmp):
    ROUTES.clear()
    ROUTES["https://api.openverse.org/v1/images/"] = {"results": [
        ov("aa", "by", width=1024), ov("bb", "by", width=3000), ov("cc", "by", width=800)]}
    got = lambda **kw: [(d["id"][-2:], d["width"]) for d in images.search("x", **kw)["results"]]
    assert got() == [("bb", 3000), ("aa", 1024)], got()
    assert got(min_width=2000) == [("bb", 3000)]
    ROUTES["https://api.openverse.org/v1/images/"] = {"results": [ov(i, "by") for i in ("aa", "bb", "cc")]
                                                     + [ov("dd", "by", width=1024)]}
    assert "dd" not in [i for i, _ in got()]


if __name__ == "__main__":
    for key in ("PEXELS_API_KEY",):
        os.environ.pop(key, None)
    for name, test in list(globals().items()):
        if name.startswith("test_"):
            with tempfile.TemporaryDirectory() as d:
                test(Path(d).resolve())
            print("ok", name)

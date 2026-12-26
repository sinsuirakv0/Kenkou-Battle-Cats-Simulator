#!/usr/bin/env python3
"""Owner-run, exact-byte Release preservation; no public writes, no token extraction.

Production constants pin both repository identities, the original 633-asset metadata
inventory, and the separately authorized 123-asset transfer scope. Only the
selected two analysis Releases may be downloaded or written.
Default is read-only preflight. --execute is required for writes to PRIVATE KBCS-dev.
"""
import argparse
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.parse
import urllib.request
import gzip

SOURCE_ID = 1426264492
DEST_ID = 1512243522
OWNER = "sinsuirakv0"
OWNER_ID = 239111721
DEST = "sinsuirakv0/KBCS-dev"
MANIFEST_SHA = "94e0acba994df4ee9d6ce69278961cd5a5c9891a5ce170a467b8b14c586a56e0"
MANIFEST_COUNT = 633
MANIFEST_BYTES = 24933340638
# The full source inventory above is read-only audit evidence; it is NOT transfer authority.
TRANSFER_SCOPE = {
    "native-analysis-16.1.1-arm64-v8a-8e7a87de323554c9": (
        "1d0d39bfdbb5363e0cebebefef95de38d73ca7fb", 485985437, 61, 1709415276, 7),
    "native-analysis-16.1.0-arm64-v8a-d54b323c1fe3ccbb": (
        "fec795aea24fe9d8a1256283db9759afc7d26c7c", 481075517, 62, 2067434597, 8),
}
TRANSFER_COUNT = 123
TRANSFER_BYTES = 3776849873
TRANSFER_OPERATIONAL = 15
TRANSFER_CATEGORIES = {"checkpoint_archive","checkpoint_sidecar","structure_current","tracking_gzip_active"}
CHECKPOINT = re.compile(r"checkpoint-(\d+)-(\d+)-(\d+)\.tgz")
HEX = re.compile(r"sha256:[0-9a-f]{64}")
TAG = re.compile(r"native-(?:analysis-\d+\.\d+\.\d+-arm64-v8a-[a-f0-9]{16}|v15\.7\.2)")
SAFE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,199}")
MEDIA_SUFFIX = {
    ".ogg",".opus",".mp3",".wav",".flac",".m4a",".aac",".wma",".aiff",".aif",".mid",".midi",
    ".caf",".amr",".acb",".awb",".hca",".vgm",".vgz",".brstm",".bcstm",".mp4",".mov",".mkv",".webm",".bik",".usm"
}
RAW_SUFFIX = {".apk",".xapk",".apks",".aab",".dex",".so",".elf",".exe",".dll",".pdb",".pem",".key",".p12",".pfx",".jks",".keystore"}
CREDENTIAL = re.compile(r"(?i)(?:^|/)(?:\.env(?:\.|$)|id_rsa$|id_ed25519$|(?:credentials?|secrets?|tokens?|passwords?|private[_-]?key)\.(?:json|txt|env|pem|key)$)")
STATE = {
    "ci-plan.json","ci-status.json","identity.json","index.jsonl","results.jsonl","cache.sqlite",
    "reference-summary.json","analysis-complete.json","catalog.tsv","external-functions.tsv","README.md",
    "memory-events.jsonl","index.log","decompile.log",
}
REQUIRED = {"ci-plan.json","identity.json","index.jsonl","cache.sqlite","analysis-complete.json"}
OPERATIONS = {"current_operational","current_tracking_extra"}
ALLOWED_CATEGORIES = {
    "checkpoint_archive","checkpoint_sidecar","structure_current","structure_legacy",
    "tracking_gzip_active","tracking_gzip_other","tracking_sqlite_legacy","function_match_legacy",
    "legacy_material_archive","legacy_material_inventory","legacy_verification"
}
DOWNLOAD_HOSTS = {"github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com",
                  "github-releases.githubusercontent.com", "api.github.com"}
CHUNK = 4*1024**2
HEADROOM = 512*1024**2


class Stop(RuntimeError):
    """Fail closed. Do not expose response bodies, command stderr, auth or signed redirects."""


def expect(condition, reason):
    if not condition:
        raise Stop(reason)


def digest(path):
    with path.open("rb") as f:
        return "sha256:"+hashlib.file_digest(f,"sha256").hexdigest()


def validate_manifest(path):
    raw=path.read_bytes()
    expect(hashlib.sha256(raw).hexdigest()==MANIFEST_SHA,"Manifest hash does not match approved inventory")
    m=json.loads(raw)
    expect(m["schema"]==1 and m["source"]["id"]==SOURCE_ID and m["destination"]["id"]==DEST_ID,"Manifest repo identity changed")
    expect(m["source"]["owner_id"]==m["destination"]["owner_id"]==OWNER_ID,"Manifest owner mismatch")
    releases=m["releases"]
    expect(len(releases)==11 and len({r["tag"] for r in releases})==11,"Expected exactly 11 unique analysis releases")
    ids=set(); n=0; size=0
    for r in releases:
        expect(bool(TAG.fullmatch(r["tag"])) and re.fullmatch(r"[a-f0-9]{40}",r["tag_oid"]),"Unknown source tag")
        expect(not r["source_draft"] and not r["source_immutable"],"Unexpected source release state")
        names=set()
        for a in r["assets"]:
            expect(a["id"] not in ids and a["name"] not in names,"Duplicate manifest asset")
            ids.add(a["id"]);names.add(a["name"]);n+=1;size+=a["size"]
            expect(SAFE_NAME.fullmatch(a["name"]) and 0<a["size"]<2*1024**3 and HEX.fullmatch(a["digest"]),"Invalid asset identity")
            expect(a["category"] in ALLOWED_CATEGORIES,"Unknown asset category")
            expect(PurePosixPath(a["name"]).suffix.lower() not in MEDIA_SUFFIX|RAW_SUFFIX,"Prohibited raw file name")
    expect(n==MANIFEST_COUNT and size==MANIFEST_BYTES,"Manifest count/size changed")
    return releases


def require_transfer_release(r):
    """Fail before any selected-release mutation/download if the approved scope differs."""
    expect(r.get("tag") in TRANSFER_SCOPE,"Release is outside the authorized 123-asset transfer scope")
    oid, release_id, count, total, operations = TRANSFER_SCOPE[r["tag"]]
    expect((r["tag_oid"],r["release_id"],len(r["assets"]),sum(a["size"] for a in r["assets"]),
            sum(a["priority"] in OPERATIONS for a in r["assets"]))==(oid,release_id,count,total,operations),
           "Approved transfer release identity/count/size changed")
    expect(all(a["category"] in TRANSFER_CATEGORIES for a in r["assets"]),"Unapproved transfer category")
    expected={a["name"] for a in r["assets"]}
    archives={a["name"] for a in r["assets"] if a["category"]=="checkpoint_archive"}
    sidecars={a["name"] for a in r["assets"] if a["category"]=="checkpoint_sidecar"}
    run=50000207555 if r["tag"].startswith("native-analysis-16.1.1-") else 49206169876
    expected_archives={f"checkpoint-{run}-1-{n}.tgz" for n in range(0,88,3)}
    expected_extra={"native-structure-000c93520d771d366d32.tar"}
    if run==49206169876:expected_extra.add("native-tracking-7d6720e8c72c824877fc6255.sqlite.gz")
    expect(archives==expected_archives and sidecars=={name+".json" for name in expected_archives} and
           expected==archives|sidecars|expected_extra and len(expected)==count,
           "Approved transfer asset names/pairs changed")
    expected_priority={f"checkpoint-{run}-1-{n}.tgz" for n in (81,84,87)}
    expected_priority|={name+".json" for name in expected_priority}
    expected_priority|=expected_extra
    expect({a["name"] for a in r["assets"] if a["priority"] in OPERATIONS}==expected_priority,
           "Approved operational checkpoint set changed")


def transfer_releases(inventory):
    selected=[r for r in inventory if r.get("tag") in TRANSFER_SCOPE]
    expect(len(selected)==len(TRANSFER_SCOPE) and {r["tag"] for r in selected}==set(TRANSFER_SCOPE),
           "Approved two-Release scope is absent or duplicated")
    for r in selected:require_transfer_release(r)
    expect(sum(len(r["assets"]) for r in selected)==TRANSFER_COUNT and
           sum(a["size"] for r in selected for a in r["assets"])==TRANSFER_BYTES and
           sum(a["priority"] in OPERATIONS for r in selected for a in r["assets"])==TRANSFER_OPERATIONAL,
           "Selected transfer inventory differs from the 123-asset approval")
    return selected


def asset_tuple(a):
    return (a["size"],a.get("digest"),a.get("content_type"),a.get("state"))


def expected_tuple(a):
    return (a["size"],a["digest"],a["content_type"],"uploaded")


def asset_map(release):
    assets=release.get("assets",[])
    expect(len(assets)<100,"Unexpected asset pagination/truncation")
    by_name={a["name"]:a for a in assets}
    expect(len(by_name)==len(assets),"Duplicate Release asset names")
    return by_name


def check_source_release(r, live):
    expect(live["id"]==r["release_id"] and live["tag_name"]==r["tag"],"Source release identity changed")
    expect(live.get("name")==r["name"] and (live.get("body") or "")==r["body"],"Source release title/notes changed")
    expect(live["draft"]==r["source_draft"] and live["prerelease"]==r["source_prerelease"] and
           live.get("immutable")==r["source_immutable"],"Source release state changed")
    got=asset_map(live); expected={a["name"]:a for a in r["assets"]}
    expect(set(got)==set(expected),"Source release asset inventory changed")
    for n,a in expected.items():
        expect(got[n]["id"]==a["id"] and asset_tuple(got[n])==expected_tuple(a),f"Source changed: {r['tag']}/{n}")


def verify_destination_assets(r, live):
    """Existing exact matches are durable resume receipts. Any conflict stops."""
    expect(live["tag_name"]==r["tag"],"Destination release tag mismatch")
    expect(not live.get("immutable"),"Cannot safely append to immutable destination release")
    expect(live.get("name")==r["name"] and (live.get("body") or "")==r["body"] and live.get("prerelease")==r["source_prerelease"],
           f"Destination metadata conflict: {r['tag']}")
    got=asset_map(live); expected={a["name"]:a for a in r["assets"]}
    expect(set(got)<=set(expected),f"Unexpected destination asset in {r['tag']}")
    for n,item in got.items():
        expect(asset_tuple(item)==expected_tuple(expected[n]),f"Destination conflict (no overwrite): {r['tag']}/{n}")
    return set(got)


def safe_member(name):
    expect(isinstance(name,str) and bool(name) and "\\" not in name and "\x00" not in name and
           not name.startswith("/") and all(v not in ("",".","..") for v in name.split("/")) and
           ":" not in name,"Unsafe archive inventory path")
    p=PurePosixPath(name)
    expect(p.suffix.lower() not in MEDIA_SUFFIX|RAW_SUFFIX and not CREDENTIAL.search(name),"Prohibited media/raw/credential filename in archive inventory")


def check_files(files, max_total=None, checkpoint=False):
    expect(isinstance(files,list) and files,"Missing file inventory")
    seen=set(); total=0
    for entry in files:
        name=entry["path"];safe_member(name)
        expect(name not in seen,"Duplicate archive member")
        seen.add(name)
        size=entry["bytes"]
        expect(type(size) is int and size>=0 and re.fullmatch(r"[0-9a-f]{64}",entry["sha256"]),"Bad archive member receipt")
        total+=size
        if max_total is not None:expect(total<=max_total,"Archive inventory exceeds safe bound")
        if checkpoint:
            expect(name in STATE or re.fullmatch(r"(?:code/[0-9a-f]+\.c|assembly/[0-9a-f]+\.asm)",name),
                   "Unapproved modern checkpoint content path")
    if checkpoint:expect(REQUIRED<=seen,"Checkpoint lacks required files")
    return seen


def check_checkpoint_sidecar(data,r,asset):
    expect(data["revision"]==r["tag"].rsplit("-",1)[-1] and "sha256:"+data["sha256"]==asset["digest"],"Checkpoint receipt identity/hash mismatch")
    check_files(data["files"],4*1024**3,checkpoint=True)


def check_legacy_sidecar(data,archive):
    expect(data["archive"]==archive["name"] and data["bytes"]==archive["size"] and "sha256:"+data["sha256"]==archive["digest"],
           "Legacy material receipt identity/hash mismatch")
    expect(data.get("include_binaries") is False,"Legacy archive declared standalone original binaries")
    files=data["files"];seen=check_files(files)
    expect(len(seen)==25398,"Legacy inventory count changed")
    for name in seen:
        expect(name.startswith("research/.local/"),"Unexpected legacy file root")
        suffix=PurePosixPath(name).suffix.lower()
        if suffix in {".zip",".gzf",".gar",".tar",".gz",".7z",".rar"}:
            expect(name.endswith("/backup-project.zip") or name=="research/.local/backups/initial-20261020.gzf",
                   "Unknown legacy nested archive (stop before material download)")
    # Existing authorized project backups are documented to contain imported native code.
    # This inventory has no explicit audio/media/credential/raw binary path; no nested extraction.
    return True


def release_assets(r):
    return {a["name"]:a for a in r["assets"]}


def ordered_assets(releases):
    # Approved operational assets first, newest version first; sidecar before archive.
    def key(r,a):
        version=(0,0,0) if r["tag"]=="native-v15.7.2" else tuple(map(int,r["tag"].split("-")[2].split(".")))
        priority=0 if a["priority"] in OPERATIONS else 1
        cat=a["category"]
        order=0 if cat in ("checkpoint_sidecar","legacy_material_inventory") else 1 if cat=="legacy_verification" else 2
        return priority,tuple(-v for v in version),order,a["name"]
    pairs=[(r,a) for r in releases for a in r["assets"]]
    return sorted(pairs,key=lambda ra:key(*ra))


class GithubRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        destination=urllib.parse.urlparse(newurl)
        expect(destination.scheme=="https" and destination.hostname in DOWNLOAD_HOSTS and not destination.username and not destination.password,
               "Unexpected GitHub download redirect")
        # Source reads deliberately carry no Authorization header.
        return super().redirect_request(req,fp,code,msg,headers,newurl)


class Public:
    def __init__(self):
        self.http=urllib.request.build_opener(GithubRedirect())
    def open(self,url,accept):
        parsed=urllib.parse.urlparse(url)
        expect(parsed.scheme=="https" and parsed.hostname in DOWNLOAD_HOSTS and not parsed.username and not parsed.password,
               "Unexpected source URL")
        req=urllib.request.Request(url,headers={"User-Agent":"KBCS-owner-release-preservation/1","Accept":accept,"X-GitHub-Api-Version":"2022-11-28"})
        try:return self.http.open(req,timeout=120)
        except urllib.error.HTTPError as err:
            raise Stop(f"Public GitHub GET failed HTTP {err.code}; stop/retry after rate reset") from None
        except (OSError,urllib.error.URLError):
            raise Stop("Public metadata/download connection failed; re-run safely") from None
    def get(self,path):
        expect(path.startswith("/") and not path.startswith("//"),"Unsafe public API path")
        with self.open("https://api.github.com"+path,"application/vnd.github+json") as f:
            raw=f.read(32*1024**2+1)
        expect(len(raw)<=32*1024**2,"Oversized GitHub metadata")
        return json.loads(raw)
    def pin(self,releases):
        repo=self.get(f"/repositories/{SOURCE_ID}")
        expect(repo["id"]==SOURCE_ID and repo["owner"]["id"]==OWNER_ID and repo["owner"]["login"]==OWNER and repo["private"] is False,
               "Source repository identity/visibility changed")
        source=repo["full_name"]
        expect(re.fullmatch(re.escape(OWNER)+r"/[A-Za-z0-9_.-]+",source),"Invalid source repository name")
        live=self.get(f"/repos/{source}/releases?per_page=100")
        expect(isinstance(live,list) and len(live)<100,"Unexpected release list; refresh approved inventory")
        relevant={r["tag_name"]:r for r in live if r["tag_name"].startswith("native-")}
        expect(set(relevant)=={r["tag"] for r in releases},"Source native release set changed")
        refs=self.get(f"/repos/{source}/git/matching-refs/tags/native")
        expect(isinstance(refs,list) and len(refs)==11,"Native tag list changed")
        actual={x["ref"]:x["object"]["sha"] for x in refs}
        expect(actual=={"refs/tags/"+r["tag"]:r["tag_oid"] for r in releases},"Source native-tag OIDs changed")
        for r in releases:
            check_source_release(r,relevant[r["tag"]])
        return source


class Gh:
    """Only this wrapper can write; it hard-codes the private destination."""
    def call(self,args,body=None):
        try:
            run=subprocess.run(["gh",*args],input=(json.dumps(body).encode() if body is not None else None),
                               stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=900,check=False)
        except (OSError,subprocess.TimeoutExpired):
            raise Stop("gh unavailable or timed out; reconcile destination metadata before retry") from None
        if run.returncode:
            # Never print raw stderr (it may include credentials or signed URLs).
            raise Stop("gh command failed; check permission/rate limit in owner's terminal, then resume") from None
        return run.stdout
    def api(self,path,method="GET",body=None):
        if method!="GET":
            expect(isinstance(body,dict),"Missing private Release mutation body")
            if method=="POST":
                expect(path==f"/repos/{DEST}/releases" and body.get("tag_name") in TRANSFER_SCOPE and
                       body.get("target_commitish")==TRANSFER_SCOPE[body["tag_name"]][0] and body.get("draft") is True,
                       "Refusing unauthorized private Release creation")
            elif method=="PATCH":
                expect(re.fullmatch(re.escape(f"/repos/{DEST}/releases/")+r"[1-9][0-9]*",path) and
                       set(body)=={"draft","prerelease","make_latest"} and body["draft"] is False and body["make_latest"]=="false",
                       "Refusing unauthorized private Release mutation")
                current=self.get_release(int(path.rsplit("/",1)[1]))
                expect(current.get("tag_name") in TRANSFER_SCOPE,"Refusing non-selected private Release mutation")
            else:
                raise Stop("Refusing any non-private-release mutation")
        args=["api","--hostname","github.com","--method",method,path]
        if body is not None:args.extend(["--input","-"])
        return json.loads(self.call(args,body))
    def owner_check(self):
        user=self.api("/user")
        expect(user["login"]==OWNER and user["id"]==OWNER_ID,"Cloud gh session is not the repo owner")
        self.private_check()
    def private_check(self):
        repo=self.api(f"/repos/{DEST}")
        expect(repo["id"]==DEST_ID and repo["full_name"]==DEST and repo["owner"]["id"]==OWNER_ID and
               repo["private"] is True and repo.get("visibility")=="private",
               "Destination identity/visibility changed; stop immediately")
        perms=repo.get("permissions",{})
        expect(perms.get("push") is True or perms.get("admin") is True,"Destination contents:write permission not verified")
    def releases(self):
        result=[]
        for page in range(1,100):
            part=self.api(f"/repos/{DEST}/releases?per_page=100&page={page}")
            expect(isinstance(part,list),"Destination release list invalid")
            result.extend(part)
            if len(part)<100:break
        by_tag={r["tag_name"]:r for r in result}
        expect(len(result)==len(by_tag),"Duplicate destination tag found")
        return by_tag
    def get_release(self,release_id):
        return self.api(f"/repos/{DEST}/releases/{int(release_id)}")
    def verify_tag(self,r):
        require_transfer_release(r)
        actual=self.api(f"/repos/{DEST}/git/ref/tags/"+urllib.parse.quote(r["tag"],safe=""))
        expect(actual["ref"]=="refs/tags/"+r["tag"] and actual["object"]["sha"]==r["tag_oid"],
               f"Private tag not preserved exactly: {r['tag']}")
    def create(self,r):
        require_transfer_release(r)
        # Tag is pre-existing and verified; no git refs are mutated by this script.
        return self.api(f"/repos/{DEST}/releases","POST",{"tag_name":r["tag"],"target_commitish":r["tag_oid"],
              "name":r["name"],"body":r["body"],"draft":True,"prerelease":r["source_prerelease"],"make_latest":"false"})
    def upload(self,r,release_id,local):
        # The owner enters a short-lived fine-grained GH_TOKEN directly in the authorized
        # terminal. Do not extract a stored CLI token. Exact MIME is supplied explicitly.
        require_transfer_release(r)
        verify_destination_assets(r,self.get_release(release_id))
        asset=release_assets(r).get(local.name)
        expect(asset is not None and local.is_file(),"Unapproved asset filename")
        token=os.environ.get("GH_TOKEN")
        expect(bool(token) and token.startswith("github_pat_"),"Exact byte/MIME upload requires owner-set fine-grained GH_TOKEN")
        expect(local.stat().st_size==asset["size"],"Asset changed before upload")
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*_args):
                raise Stop("Refusing an authenticated upload redirect")
        http=urllib.request.build_opener(NoRedirect())
        url=f"https://uploads.github.com/repos/{DEST}/releases/{int(release_id)}/assets?name="+urllib.parse.quote(local.name,safe="")
        # File object + explicit Content-Length streams contents; token stays in-process only.
        try:
            with local.open("rb") as stream:
                request=urllib.request.Request(url,data=stream,method="POST",headers={
                    "Authorization":"Bearer "+token,
                    "Content-Type":asset["content_type"],
                    "Content-Length":str(asset["size"]),
                    "Accept":"application/vnd.github+json",
                    "X-GitHub-Api-Version":"2022-11-28",
                    "User-Agent":"KBCS-owner-release-preservation/1",
                })
                with http.open(request,timeout=900) as response:
                    expect(response.status==201,"Private asset upload did not return created")
                    raw=response.read(1024**2+1)
            expect(len(raw)<=1024**2,"Unexpected upload response length")
            info=json.loads(raw)
            expect(info["name"]==asset["name"] and asset_tuple(info)==expected_tuple(asset),"Upload response differs")
        except urllib.error.HTTPError as error:
            # Never print body, token, signed URL or headers.
            raise Stop(f"Private upload returned HTTP {error.code}; reconcile before retry") from None
        except (OSError,urllib.error.URLError):
            raise Stop("Private upload interrupted; reconcile destination before retry") from None
    def publish(self,r,release_id):
        require_transfer_release(r)
        expect(verify_destination_assets(r,self.get_release(release_id))==set(release_assets(r)),"Refusing to publish an incomplete approved Release")
        return self.api(f"/repos/{DEST}/releases/{int(release_id)}","PATCH",
                        {"draft":False,"prerelease":r["source_prerelease"],"make_latest":"false"})


class Work:
    def __init__(self,root):
        root.mkdir(parents=True,exist_ok=True)
        expect(root.is_dir() and not root.is_symlink(),"Unsafe staging root")
        self.root=root.resolve()
        self.stage=self.root/"release-staging"
        self.stage.mkdir(exist_ok=True)
        expect(not self.stage.is_symlink() and self.stage.resolve().parent==self.root,"Unsafe staging child")
        self.journal=self.root/"mutation-receipts.jsonl"
        expect(not self.journal.is_symlink(),"Unsafe migration journal")
        self.lock=None
    @contextlib.contextmanager
    def hold(self):
        p=self.root/"exclusive-lock"
        expect(not p.is_symlink(),"Unsafe migration lock")
        with p.open("a") as lock:
            try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:raise Stop("Another migration process is running") from None
            self.lock=lock
            yield self
    def receipt(self,kind,**fields):
        # Metadata only: no tokens, redirects, stdout/stderr or private body content.
        with self.journal.open("a",encoding="utf-8") as f:
            f.write(json.dumps({"utc":time.time(),"kind":kind,**fields},ensure_ascii=False)+"\n")
            f.flush();os.fsync(f.fileno())
    def target(self,a):
        folder=self.stage/str(int(a["id"]))
        folder.mkdir(exist_ok=True)
        expect(not folder.is_symlink() and folder.resolve().parent==self.stage.resolve(),"Unsafe asset staging folder")
        dest=folder/a["name"]
        expect(not dest.is_symlink() and dest.resolve().parent==folder.resolve(),"Unsafe staged filename")
        return dest
    def remove_owned(self,a):
        target=self.target(a)
        # Never remove caller-provided local legacy file.
        if target.exists():
            expect(target.is_file() and not target.is_symlink(),"Unsafe staged asset cleanup")
            target.unlink()
    def get(self,public,source,r,a,local_material=None):
        require_transfer_release(r)
        expect(release_assets(r).get(a["name"])==a and local_material is None,
               "Unapproved transfer asset or local legacy source")
        destination=self.target(a)
        if destination.exists():
            expect(destination.is_file() and destination.stat().st_size==a["size"] and digest(destination)==a["digest"],
                   "Existing staged bytes differ; inspect instead of overwrite")
            return destination
        if local_material is not None:
            # Existing user-authorized copy, only if exact named/hashed. No new local download/copy is performed.
            p=local_material.resolve()
            expect(local_material.is_file() and not local_material.is_symlink() and p.name==a["name"],"Unsafe local legacy source")
            expect(p.stat().st_size==a["size"] and digest(p)==a["digest"],"Local legacy archive differs")
            return p
        expect(shutil.disk_usage(self.root).free>a["size"]+HEADROOM,"Insufficient migration staging disk")
        part=destination.with_name(destination.name+".migration-part")
        expect(not part.is_symlink(),"Unsafe stale partial")
        # This path is a dedicated per-asset scratch path. Previously incomplete download is not trusted.
        if part.exists():
            expect(part.is_file(),"Unexpected partial staging object")
            part.unlink()
        base=f"https://github.com/{source}/releases/download/"
        url=base+urllib.parse.quote(r["tag"],safe="")+"/"+urllib.parse.quote(a["name"],safe="")
        h=hashlib.sha256();total=0
        try:
            with public.open(url,"application/octet-stream") as stream,part.open("xb") as f:
                content_length=stream.headers.get("Content-Length")
                if content_length is not None:
                    expect(int(content_length)==a["size"],"Source asset HTTP length mismatch")
                while block:=stream.read(CHUNK):
                    total+=len(block)
                    expect(total<=a["size"],"Source file larger than approved asset")
                    h.update(block);f.write(block)
                f.flush();os.fsync(f.fileno())
        except (OSError,urllib.error.URLError):
            raise Stop("Asset transfer interrupted; next execution resumes at asset boundary") from None
        expect(total==a["size"] and "sha256:"+h.hexdigest()==a["digest"],"Source asset digest/length mismatch")
        part.rename(destination)
        return destination


class Mutations:
    def __init__(self,work,limit,continuous=False,deadline=None):
        self.work=work;self.limit=limit;self.attempted=0;self.continuous=continuous;self.deadline=deadline
    def before(self,kind,**fields):
        expect(self.attempted<self.limit,"Configured write batch limit reached; safe to resume")
        recent=[]
        if self.work.journal.is_file():
            for line in self.work.journal.read_text(encoding="utf-8").splitlines():
                row=json.loads(line)
                if row["kind"]=="write_attempt":recent.append(row["utc"])
        now=time.time();recent=[t for t in recent if t>now-3600]
        if len(recent)>=350:
            expect(self.continuous,"Rolling write budget reached; resume after cooling down")
            wait=max(1,min(recent)+3602-now)
            expect(self.deadline is None or time.monotonic()+wait+30<self.deadline,
                   "Rolling write cooling interval exceeds current job budget; safe to resume")
            time.sleep(wait)
            now=time.time()
            recent=[t for t in recent if t>now-3600]
            expect(len(recent)<350,"Rolling write budget still reached; safe to resume")
        if recent:
            wait=max(0,10-(now-max(recent)))
            if wait:time.sleep(wait)
        self.work.receipt("write_attempt",action=kind,**fields)
        self.attempted+=1


def transfer_format(work,public,source,r,a,path,legacy_file):
    require_transfer_release(r)
    expect(release_assets(r).get(a["name"])==a and legacy_file is None,"Unapproved asset format check")
    cat=a["category"]; names=release_assets(r)
    # For modern checkpoint archive, validate the source JSON member inventory first.
    # Sidecar itself is uploaded as an unchanged asset.
    if cat=="checkpoint_sidecar":
        archive=names[a["name"].removesuffix(".json")]
        check_checkpoint_sidecar(json.loads(path.read_text(encoding="utf-8-sig")),r,archive)
    elif cat=="legacy_material_inventory":
        archive=names[a["name"].removesuffix(".manifest.json")]
        check_legacy_sidecar(json.loads(path.read_text(encoding="utf-8-sig")),archive)
    elif cat in {"structure_current","structure_legacy"}:
        with tarfile.open(path,"r:") as tar:
            entries=tar.getmembers()
            expect(len(entries)==2 and {m.name for m in entries}=={"structure.jsonl.gz","structure-metrics.json"},
                   "Structure tar inventory changed")
            for member in entries:
                safe_member(member.name)
                expect(member.isfile() and 0<member.size<2*1024**3,"Invalid structure member")
    elif cat in {"tracking_gzip_active","tracking_gzip_other"}:
        with gzip.open(path,"rb") as f:
            expect(f.read(16)==b"SQLite format 3\x00","Tracking archive is not SQLite")
    elif cat in {"tracking_sqlite_legacy","function_match_legacy"}:
        with path.open("rb") as f:
            expect(f.read(16)==b"SQLite format 3\x00","Legacy tracking asset is not SQLite")


def prepare_receipt(work,public,source,r,a):
    """Inspect textual sidecar BEFORE external download of an approved archive."""
    require_transfer_release(r)
    expect(release_assets(r).get(a["name"])==a,"Unapproved receipt asset")
    names=release_assets(r)
    if a["category"]=="checkpoint_archive":
        side=names[a["name"]+".json"]
        p=work.get(public,source,r,side)
        check_checkpoint_sidecar(json.loads(p.read_text(encoding="utf-8-sig")),r,a)
        return side
    if a["category"]=="legacy_material_archive":
        side=names[a["name"]+".manifest.json"]
        bundled=Path(__file__).with_name(side["name"])
        p=work.get(public,source,r,side,bundled if bundled.is_file() else None)
        check_legacy_sidecar(json.loads(p.read_text(encoding="utf-8-sig")),a)
        return side
    return None


def snapshot_counts(releases,live):
    by={}
    for r in releases:
        current=live.get(r["tag"])
        by[r["tag"]]=verify_destination_assets(r,current) if current else set()
    copied=sum(map(len,by.values()))
    operational=sum(a["name"] in by[r["tag"]] for r in releases for a in r["assets"] if a["priority"] in OPERATIONS)
    return by,copied,operational


def authorize_actions(args):
    # The narrowed transfer is authorized only through the reviewed Actions workflow.
    env=os.environ
    expected=env.get("KBCS_EXPECTED_COMMIT","")
    repo=env.get("GITHUB_REPOSITORY","")
    expect(getattr(args,"fresh_runner",False) and getattr(args,"quiet",False) and
           env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted",
           "Unapproved Actions execution mode")
    expect(repo in (OWNER+"/Kenkou-Battle-Cats-Simulator",OWNER+"/KBCS") and
           env.get("GITHUB_REPOSITORY_ID")==str(SOURCE_ID) and env.get("GITHUB_REPOSITORY_OWNER_ID")==str(OWNER_ID) and
           env.get("GITHUB_REF")=="refs/heads/main" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and
           env.get("GITHUB_ACTOR")==OWNER and env.get("GITHUB_ACTOR_ID")==str(OWNER_ID) and
           env.get("GITHUB_TRIGGERING_ACTOR")==OWNER and env.get("GITHUB_RUN_ATTEMPT")=="1",
           "Unexpected Actions repository, caller or ref")
    expect(re.fullmatch(r"[0-9a-f]{40}",expected) and env.get("GITHUB_SHA")==expected and env.get("GITHUB_WORKFLOW_SHA")==expected and
           env.get("GITHUB_WORKFLOW_REF")==repo+"/.github/workflows/kbcs-preserve-release-assets-temporary.yml@refs/heads/main",
           "Workflow commit/ref does not match approved dispatch")
    expect(all(env.get(key,"").lower() not in {"1","true","yes"} for key in ("RUNNER_DEBUG","ACTIONS_STEP_DEBUG","ACTIONS_RUNNER_DEBUG","GH_DEBUG")),
           "Debug logging is forbidden during authenticated preservation")
    event_path=Path(env.get("GITHUB_EVENT_PATH",""))
    expect(event_path.is_file() and event_path.stat().st_size<2*1024**2,"Missing or oversize workflow event metadata")
    payload=json.loads(event_path.read_text(encoding="utf-8"))
    sender=payload.get("sender",{});repository=payload.get("repository",{});inputs=payload.get("inputs",{})
    expect(sender.get("id")==OWNER_ID and sender.get("login")==OWNER and sender.get("type")=="User" and
           repository.get("id")==SOURCE_ID and repository.get("private") is False and
           inputs.get("expected_commit")==expected and inputs.get("confirm_private_actions_disabled") in (True,"true") and
           inputs.get("confirm_scope_123") in (True,"true"),
           "Workflow dispatch payload did not match authorized owner/private-action acknowledgement")


def run(args):
    inventory=validate_manifest(args.manifest)
    releases=transfer_releases(inventory)
    pairs=ordered_assets(releases)
    expect(sum(a["priority"] in OPERATIONS for _,a in pairs)==TRANSFER_OPERATIONAL,"Operational priority count changed")
    if args.offline_plan:
        print(json.dumps({"assets":TRANSFER_COUNT,"bytes":TRANSFER_BYTES,"operational_assets":TRANSFER_OPERATIONAL,
                          "releases":len(TRANSFER_SCOPE),"read_only_inventory_assets":MANIFEST_COUNT,
                          "read_only_inventory_releases":len(inventory),"excluded_assets":MANIFEST_COUNT-TRANSFER_COUNT,
                          "manifest_sha256":MANIFEST_SHA}))
        return
    if args.execute:
        expect(getattr(args,"confirm_scope_123",False),"Execution requires explicit confirmation of the 123-asset scope")
        authorize_actions(args)
    gh=Gh(); public=Public()
    gh.owner_check()
    source=public.pin(inventory)
    for r in releases:gh.verify_tag(r)
    live=gh.releases()
    present,copied,ops=snapshot_counts(releases,live)
    print(f"Preflight selected tags {len(TRANSFER_SCOPE)}, assets already verified {copied}/{TRANSFER_COUNT}, "
          f"operational {ops}/{TRANSFER_OPERATIONAL}; excluded {MANIFEST_COUNT-TRANSFER_COUNT}",flush=True)
    if not args.execute:
        print("Read-only preflight; no downloads/uploads or mutations.")
        return
    expect(bool(os.environ.get("GH_TOKEN")) and os.environ["GH_TOKEN"].startswith("github_pat_"),"Execution requires owner-set fine-grained GH_TOKEN; never extract gh stored auth")
    expect(args.confirm_private_actions_disabled,"Execution requires fresh owner confirmation that private Actions are disabled")
    expect(args.workdir is not None,"Use a dedicated scratch directory on an authorized non-Health-PC host")
    continuous=getattr(args,"continuous",False)
    quiet=getattr(args,"quiet",False)
    max_minutes=getattr(args,"max_minutes",320)
    expect(1<=args.max_writes<=(700 if continuous else 350),"Write batch limit is outside safe bounds")
    expect(1<=max_minutes<=320,"Use a 1–320 minute work budget")
    deadline=time.monotonic()+max_minutes*60
    if args.phase=="history":expect(ops==TRANSFER_OPERATIONAL,"Complete the 15 approved operational assets first")
    work=Work(args.workdir)
    with work.hold():
        # Hosted runners are ephemeral. If prior writes may have happened and there is
        # no local rolling journal, cool down before resuming; never burst across runs.
        if getattr(args,"fresh_runner",False) and copied and not work.journal.exists() and copied<TRANSFER_COUNT:
            print("Existing remote progress: cooling down one hour before a fresh runner resumes.",flush=True)
            expect(time.monotonic()+3600+120<deadline,"Not enough job time for safe resume cooldown")
            time.sleep(3600)
        mutations=Mutations(work,args.max_writes,continuous,deadline)
        verified_this_run=0
        for r,a in pairs:
            if a["name"] not in present[r["tag"]]:
                continue
            if a["category"]=="checkpoint_sidecar" and a["name"].removesuffix(".json") not in present[r["tag"]]:
                continue
            if a["category"]=="legacy_material_inventory" and a["name"].removesuffix(".manifest.json") not in present[r["tag"]]:
                continue
            folder=work.stage/str(int(a["id"]))
            if not folder.exists():
                continue
            path=work.target(a)
            if path.exists():
                expect(path.stat().st_size==a["size"] and digest(path)==a["digest"],"Unexpected staged bytes during resume cleanup")
                work.remove_owned(a)
        for r,a in pairs:
            operational=a["priority"] in OPERATIONS
            if args.phase=="operational" and not operational:continue
            if args.phase=="history" and operational:continue
            tag=r["tag"]
            if a["name"] in present[tag]:continue
            if mutations.attempted>=args.max_writes or time.monotonic()+120>=deadline:
                print("Batch/time limit reached; resume same command later.")
                break
            # Last local scope check before reading any source asset bytes.
            require_transfer_release(r)
            # Avoid creating drafts before all safety metadata for the chosen source has been checked.
            side=prepare_receipt(work,public,source,r,a)
            local=args.legacy_local_file if a["category"]=="legacy_material_archive" else None
            if a["category"]=="legacy_material_inventory":
                bundled=Path(__file__).with_name(a["name"])
                if bundled.is_file():local=bundled
            path=work.get(public,source,r,a,local)
            transfer_format(work,public,source,r,a,path,local)
            gh.private_check();gh.verify_tag(r)
            if tag not in live:
                mutations.before("create_draft",tag=tag)
                gh.private_check();gh.verify_tag(r)
                try:current=gh.create(r)
                except Stop:
                    # A lost reply must not create a duplicate. Inspect read-only.
                    current=gh.releases().get(tag)
                    if current is None:raise
                live[tag]=current
                present[tag]=verify_destination_assets(r,current)
                work.receipt("release_created_or_reconciled",tag=tag,private_release_id=current["id"])
            # Other actor might have concurrently uploaded an asset. Re-check, never clobber.
            current=gh.get_release(live[tag]["id"])
            present[tag]=verify_destination_assets(r,current)
            if a["name"] not in present[tag]:
                mutations.before("upload",tag=tag,name=a["name"],source_asset_id=a["id"])
                gh.private_check();gh.verify_tag(r)
                error=None
                try:gh.upload(r,current["id"],path)
                except Stop as exc:error=exc
                current=gh.get_release(current["id"])
                gh.private_check()
                present[tag]=verify_destination_assets(r,current)
                if a["name"] not in present[tag]:
                    raise error or Stop("Upload missing after API verification")
                work.receipt("asset_verified",tag=tag,name=a["name"],source_asset_id=a["id"],size=a["size"],digest=a["digest"])
                verified_this_run+=1
                if quiet:
                    if verified_this_run%25==0:print(f"Verified additional assets: {verified_this_run}",flush=True)
                else:print(f"Verified {tag}/{a['name']} ({a['size']} B)",flush=True)
            if local is None and a["category"] not in {"checkpoint_sidecar","legacy_material_inventory"}:work.remove_owned(a)
            # JSON sidecar may be needed later; remove only when its private asset is verified and archive done.
            if side is not None and side["name"] in present[tag]:work.remove_owned(side)
            # Finalize only after exact ALL assets for the individual Release are present.
            if len(present[tag])==len(r["assets"]) and current["draft"] and mutations.attempted<args.max_writes:
                mutations.before("publish_private",tag=tag)
                gh.private_check();gh.verify_tag(r)
                try:gh.publish(r,current["id"])
                except Stop:
                    pass # reconcile actual metadata; if still draft, stop below
                current=gh.get_release(current["id"]);gh.private_check()
                expect(not current["draft"] and verify_destination_assets(r,current)==set(release_assets(r)),"Private finalization incomplete; resume")
                work.receipt("release_verified_published",tag=tag,private_release_id=current["id"])
                live[tag]=current
        # A last upload may have used the batch limit: publish a verified full existing draft on resume.
        for r in releases:
            if mutations.attempted>=args.max_writes or time.monotonic()+60>=deadline:break
            current=live.get(r["tag"])
            if current:
                current=gh.get_release(current["id"])
                copied_tags=verify_destination_assets(r,current)
                if len(copied_tags)==len(r["assets"]) and current["draft"]:
                    mutations.before("publish_private",tag=r["tag"])
                    gh.private_check();gh.verify_tag(r)
                    try:gh.publish(r,current["id"])
                    except Stop:pass
                    current=gh.get_release(current["id"]);gh.private_check()
                    expect(not current["draft"] and verify_destination_assets(r,current)==set(release_assets(r)),"Private finalization incomplete; resume")
                    work.receipt("release_verified_published",tag=r["tag"],private_release_id=current["id"])
        gh.private_check()
        final=gh.releases(); _,copied,ops=snapshot_counts(releases,final)
        complete=copied==TRANSFER_COUNT and all(final.get(r["tag"]) and not final[r["tag"]]["draft"] for r in releases)
        # Re-pin tags and source after processing so no source mutation is confused with preservation.
        public.pin(inventory)
        for r in releases:gh.verify_tag(r)
        work.receipt("progress",asset_count=copied,operational_asset_count=ops,complete=complete,writes_this_run=mutations.attempted)
        print(json.dumps({"assets_verified":copied,"assets_expected":TRANSFER_COUNT,"operational_assets":ops,
                          "complete":complete,"writes_this_run":mutations.attempted,"excluded_assets":MANIFEST_COUNT-TRANSFER_COUNT,"public_changes":0}))
        if getattr(args,"require_complete",False) and not complete:
            print("Verified partial preservation; rerun this workflow to resume.",file=sys.stderr)
            sys.exit(3)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest",type=Path,default=Path(__file__).with_name("release-manifest.json"))
    parser.add_argument("--offline-plan",action="store_true")
    parser.add_argument("--execute",action="store_true")
    parser.add_argument("--confirm-private-actions-disabled",action="store_true")
    parser.add_argument("--confirm-scope-123",action="store_true",help="Authorize only the two selected analysis Releases (123 assets)")
    parser.add_argument("--workdir",type=Path)
    parser.add_argument("--phase",choices=("operational","history","all"),default="operational")
    parser.add_argument("--max-writes",type=int,default=350)
    parser.add_argument("--legacy-local-file",type=Path)
    parser.add_argument("--continuous",action="store_true",help="Wait out rolling mutation budget within deadline")
    parser.add_argument("--max-minutes",type=int,default=320)
    parser.add_argument("--quiet",action="store_true",help="Aggregate-only logs for temporary public workflow")
    parser.add_argument("--fresh-runner",action="store_true",help="Wait out prior unknown runner mutation window")
    parser.add_argument("--require-complete",action="store_true",help="Report verified partial state with exit code 3")
    args=parser.parse_args()
    try:run(args)
    except (Stop,ValueError,KeyError,TypeError,tarfile.TarError,OSError,urllib.error.URLError) as error:
        # Never surface path/auth-bearing exception text from lower-level operations.
        if isinstance(error,Stop) and args.quiet:
            msg=str(error).lower()
            if "rate" in msg or "budget" in msg or "time" in msg or "http 429" in msg:reason="rate/time/connection budget; preserve and resume"
            elif "owner" in msg or "permission" in msg or "token" in msg or "http 401" in msg or "http 403" in msg:reason="owner authentication/permission/rate restriction"
            elif "visibility" in msg or "destination identity" in msg:reason="destination identity or privacy guard"
            elif "conflict" in msg or "tag" in msg or "changed" in msg:reason="remote metadata conflicts with pinned inventory"
            elif "archive" in msg or "member" in msg or "media" in msg or "inventory" in msg:reason="archive inventory or content classification guard"
            elif "disk" in msg or "staging" in msg:reason="staging disk/path guard"
            else:reason="integrity/transfer guard"
        else:reason=str(error) if isinstance(error,Stop) else type(error).__name__
        print("STOP: "+reason,file=sys.stderr)
        sys.exit(2)


if __name__=="__main__":main()


"""Build an open-licence veterinary corpus for PetOS fine-tuning.

Source: Europe PMC REST API (free, no key) -> open-access articles from veterinary journals.
ONLY CC-BY and CC0 licensed articles are kept. Every chunk carries licence + source metadata
so attribution can be shown and audited. Anything else (CC-BY-NC, CC-BY-ND, unknown, publisher
licence, textbooks) is SKIPPED.

Usage:
    python build_dataset.py --max-articles 2000 --out data/corpus.jsonl [--fulltext]

Output (JSONL, one chunk per line):
    {"id", "pmcid", "pmid", "doi", "title", "journal", "year", "license", "url", "section", "text", "species"}
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

import requests

API = "https://www.ebi.ac.uk/europepmc/webservices/rest"
UA = {"User-Agent": "PetOS-dataset-builder/0.1 (research; open-access only)"}

JOURNALS = [
    "BMC Veterinary Research",
    "Frontiers in Veterinary Science",
    "Animals (Basel)",
    "Veterinary Sciences",
    "Journal of Veterinary Internal Medicine",  # many articles CC-BY; licence checked per article
    "Veterinary Record Open",
]
TOPICS = '(dog OR dogs OR canine OR cat OR cats OR feline OR companion animal OR pet)'

# Licence allow-list. Europe PMC returns lower-case strings such as "cc by", "cc0", "cc by-nc".
ALLOWED_LICENCES = {"cc by", "cc-by", "cc0", "cc by 4.0", "cc by 3.0", "cc by 2.0"}

SPECIES_PATTERNS = {
    "dog": r"\b(dogs?|canine|puppy|puppies)\b",
    "cat": r"\b(cats?|feline|kittens?)\b",
    "rabbit": r"\b(rabbits?)\b",
    "bird": r"\b(birds?|avian|parrots?|budgerigars?)\b",
}
SKIP_SECTIONS = re.compile(r"(acknowledg|funding|conflict|competing|author contrib|abbreviation|supplementary|availability|ethics|consent|references)", re.I)


def licence_ok(lic: str | None) -> bool:
    if not lic:
        return False
    lic = lic.strip().lower()
    return lic in ALLOWED_LICENCES or bool(re.fullmatch(r"cc[- ]by( \d\.\d)?", lic))


def search(query: str, max_articles: int):
    cursor = "*"
    got = 0
    while got < max_articles:
        r = requests.get(f"{API}/search", params={
            "query": query, "format": "json", "resultType": "core", "pageSize": 100, "cursorMark": cursor,
        }, headers=UA, timeout=60)
        r.raise_for_status()
        js = r.json()
        results = js.get("resultList", {}).get("result", [])
        if not results:
            break
        for rec in results:
            yield rec
            got += 1
            if got >= max_articles:
                return
        nxt = js.get("nextCursorMark")
        if not nxt or nxt == cursor:
            break
        cursor = nxt
        time.sleep(0.34)  # be polite: ~3 req/s


def fulltext_sections(pmcid: str):
    try:
        r = requests.get(f"{API}/{pmcid}/fullTextXML", headers=UA, timeout=60)
        if r.status_code != 200:
            return []
        root = ET.fromstring(r.content)
    except Exception:
        return []
    out = []
    for sec in root.iter("sec"):
        title_el = sec.find("title")
        title = "".join(title_el.itertext()).strip() if title_el is not None else ""
        if SKIP_SECTIONS.search(title):
            continue
        paras = [" ".join("".join(p.itertext()).split()) for p in sec.findall("p")]
        text = " ".join(p for p in paras if p)
        if len(text) > 200:
            out.append((title or "Body", text))
    return out


def clean(text: str) -> str:
    text = re.sub(r"<[^>]+>", " ", text or "")
    return " ".join(text.split())


def chunk(text: str, max_words: int = 220, overlap: int = 40):
    words = text.split()
    if len(words) <= max_words:
        yield " ".join(words)
        return
    step = max_words - overlap
    for i in range(0, len(words), step):
        piece = words[i:i + max_words]
        if len(piece) < 60:
            break
        yield " ".join(piece)


def species_of(text: str):
    t = text.lower()
    return sorted(s for s, p in SPECIES_PATTERNS.items() if re.search(p, t)) or ["unspecified"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-articles", type=int, default=1000)
    ap.add_argument("--out", default="data/corpus.jsonl")
    ap.add_argument("--fulltext", action="store_true", help="also fetch body sections (slower)")
    args = ap.parse_args()

    jq = " OR ".join(f'JOURNAL:"{j}"' for j in JOURNALS)
    query = f'({jq}) AND OPEN_ACCESS:y AND (LICENSE:"cc by" OR LICENSE:"cc0") AND {TOPICS} AND SRC:MED'
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    kept = skipped = chunks = 0
    seen = set()
    with out.open("w", encoding="utf-8") as f:
        for rec in search(query, args.max_articles):
            lic = (rec.get("license") or "").lower()
            pmcid = rec.get("pmcid")
            if not licence_ok(lic) or not pmcid or pmcid in seen:
                skipped += 1
                continue
            seen.add(pmcid)
            meta = {
                "pmcid": pmcid, "pmid": rec.get("pmid"), "doi": rec.get("doi"),
                "title": clean(rec.get("title")), "journal": (rec.get("journalInfo") or {}).get("journal", {}).get("title"),
                "year": rec.get("pubYear"), "license": lic,
                "url": f"https://europepmc.org/article/PMC/{pmcid}",
            }
            sections = []
            abstract = clean(rec.get("abstractText"))
            if abstract:
                sections.append(("Abstract", abstract))
            if args.fulltext:
                sections += fulltext_sections(pmcid)
                time.sleep(0.34)
            for sec_title, text in sections:
                for i, piece in enumerate(chunk(text)):
                    row = {"id": f"{pmcid}:{sec_title[:30]}:{i}", **meta, "section": sec_title, "text": piece,
                           "species": species_of(meta["title"] + " " + piece)}
                    f.write(json.dumps(row, ensure_ascii=False) + "\n")
                    chunks += 1
            kept += 1
            if kept % 50 == 0:
                print(f"kept {kept} articles, {chunks} chunks, skipped {skipped}", file=sys.stderr)
    print(f"Done: {kept} CC-BY/CC0 articles -> {chunks} chunks in {out} (skipped {skipped} non-allowed/duplicate)")


if __name__ == "__main__":
    main()

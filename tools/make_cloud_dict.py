# -*- coding: utf-8 -*-
"""云函数查词用的词典：从 ECDICT 里挑常见的词和短语，存成 cloudfunctions/transcribe/dict.json.gz。

自己往词书里加词时，云函数用它自动补音标和中文意思（查不到的再走机器翻译）。
收录：有词频排名的、四个词以内的短语、或在考试大纲里（中考/高考/四六级/考研/托福/雅思/GRE）、或柯林斯/牛津标了常用。
每个词 [音标, 释义]，释义最多三行词性。

用法：python tools/make_cloud_dict.py
"""
import csv
import gzip
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "materials", "dict", "ecdict.csv")
OUT = os.path.join(ROOT, "cloudfunctions", "transcribe", "dict.json.gz")


def rank(r):
    ks = [int(x) for x in (r.get("frq") or "0", r.get("bnc") or "0") if x.isdigit() and int(x) > 0]
    return min(ks) if ks else 0


def meaning(r):
    lines = [l.strip() for l in (r["translation"] or "").replace("\\n", "\n").split("\n") if l.strip()]
    lines = [l for l in lines if not re.search(r"人名|地名|\[网络\]|\[计\]|\[医\]|\[化\]", l)]
    out = []
    for l in lines[:3]:
        parts = re.split(r"[,，;；]", l)
        out.append("，".join(p.strip() for p in parts[:4] if p.strip()))
    return "\n".join(out)


def main():
    csv.field_size_limit(10 ** 9)
    table = {}
    with open(SRC, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            w = r["word"].strip()
            if not re.fullmatch(r"[A-Za-z][A-Za-z' -]{0,40}", w):
                continue
            k = rank(r)
            common = k or (" " in w and w.count(" ") <= 3 and len(w) <= 30) or (r["tag"] or "").strip() or (r["collins"] or "0") not in ("", "0") or (r["oxford"] or "0") not in ("", "0")
            if not common:
                continue
            m = meaning(r)
            if not m:
                continue
            ph = (r["phonetic"] or "").split(".")[0].strip().replace("'", "ˈ").replace(",", "ˌ").replace(":", "ː")
            key = w.lower()
            if key in table and w != key:
                continue  # 小写的优先（Bill / bill）
            table[key] = [ph, m]
    data = json.dumps(table, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(OUT, "wb", compresslevel=9) as f:
        f.write(data)
    print("%d 个词，原始 %.1f MB，压缩后 %.1f MB" % (len(table), len(data) / 1e6, os.path.getsize(OUT) / 1e6))


if __name__ == "__main__":
    main()

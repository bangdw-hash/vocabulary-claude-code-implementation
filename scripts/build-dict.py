"""kengdic(https://github.com/garfieldnate/kengdic)의 kengdic.tsv 를 public/dict/ko-en.json 으로 변환한다.
사용법: python3 scripts/build-dict.py <kengdic.tsv>
"""
import collections, csv, json, re, sys

words = collections.defaultdict(list)
with open(sys.argv[1], encoding="utf-8") as f:
    for row in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
        ko, en = (row["surface"] or "").strip(), (row["gloss"] or "").strip()
        if re.search("[가-힣]", ko) and re.search("[A-Za-z]", en) and en not in words[ko]:
            words[ko].append(en)
with open("public/dict/ko-en.json", "w", encoding="utf-8") as f:
    json.dump(words, f, ensure_ascii=False, separators=(",", ":"))
print(len(words), "headwords")

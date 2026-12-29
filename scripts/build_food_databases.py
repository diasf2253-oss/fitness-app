#!/usr/bin/env python3
"""Build the food diary's search files from three free food databases.

Run by hand when a database is updated; the app never downloads from them:

    python3 -I scripts/build_food_databases.py <folder>

<folder> holds the unzipped downloads (searched by file name, any depth):
  USDA FoodData Central   https://fdc.nal.usda.gov/download-datasets        public domain (CC0)
    CSV: Foundation Foods, SR Legacy, FNDDS (each in its own folder)
  BLS 4.0                 https://blsdb.de/download                          CC BY 4.0, credit Max Rubner-Institut
    BLS_4_0_Daten_2025_DE.xlsx
  TACO, 4th edition       https://nepa.unicamp.br/publicacoes/               free to use in apps, credit NEPA/UNICAMP
    Taco-4a-Edicao.xlsx
Needs openpyxl (not an app dependency).

Writes frontend/public/foods/{usda,bls,taco}-<VERSION>.json, one per app
language, loaded by frontend/src/lib/foodSearch.js:
    {"keys": [...], "foods": [[id, name, portions or 0, amount per 100 g for each key...]]}
null (or cut off at the end) = the source has no value. It is never written as
0: "unknown" and "none" are different things and the app shows them differently.
Raise VERSION (here and in foodSearch.js) when the content changes: phones keep
the files.
"""
from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path

VERSION = 1
OUT = Path(__file__).resolve().parent.parent / "frontend/public/foods"

# our key -> (USDA nutrient ids, first found wins; BLS code + factor to our unit; TACO column + factor)
KEYS = {
    "kcal": ((1008, 2048, 2047), ("ENERCC", 1), 3), "protein_g": ((1003,), ("PROT625", 1), 5),
    "carbs_g": ((1005,), ("CHO", 1), 8), "fat_g": ((1004,), ("FAT", 1), 6), "fiber_g": ((1079, 2033), ("FIBT", 1), 9),
    "sugar_g": ((2000, 1063), ("SUGAR", 1), None), "sat_fat_g": ((1258,), ("FASAT", 1), "sat"),
    "sodium_mg": ((1093,), ("NA", 1), 17), "potassium_mg": ((1092,), ("K", 1), 18), "calcium_mg": ((1087,), ("CA", 1), 11),
    "iron_mg": ((1089,), ("FE", 1), 16), "magnesium_mg": ((1090,), ("MG", 1), 12), "zinc_mg": ((1095,), ("ZN", 1), 20),
    "phosphorus_mg": ((1091,), ("P", 1), 15), "copper_mg": ((1098,), ("CU", 0.001), 19),
    "manganese_mg": ((1101,), ("MN", 0.001), 14), "vitamin_c_mg": ((1162,), ("VITC", 1), 28),
    "thiamin_mg": ((1165,), ("THIA", 1), 24), "riboflavin_mg": ((1166,), ("RIBF", 1), 25),
    "niacin_mg": ((1167,), ("NIA", 1), 27), "vitamin_b6_mg": ((1175,), ("VITB6", 0.001), 26),
    "vitamin_a_mcg": ((1106,), ("VITAA", 1), 23), "folate_mcg": ((1190, 1177), ("FOL", 1), None),
    "vitamin_b12_mcg": ((1178,), ("VITB12", 1), None), "vitamin_d_mcg": ((1114,), ("VITD", 1), None),
    "vitamin_e_mg": ((1109,), ("VITE", 1), None), "vitamin_k_mcg": ((1185,), ("VITK", 1), None),
    "pantothenic_mg": ((1170,), ("PANTAC", 1), None), "choline_mg": ((1180,), None, None),
    "selenium_mcg": ((1103,), None, None), "iodine_mcg": ((1100,), ("ID", 1), None),
}
NEEDED = ("kcal", "protein_g", "carbs_g", "fat_g")


# Portions nobody measures at home, and the survey's own shorthand ("not specified")
ODD_PORTION = re.compile(r"not specified|RACC|inch|^[\d.]+ (oz|lb)\b", re.I)
SURVEY_NOTE = re.compile(r",? (NS as to|NFS)\b[^,]*")


def short(v: float) -> float | int:
    """Three significant digits: more is false precision, and bytes."""
    r = float(f"{max(v, 0.0):.3g}")
    return int(r) if r == int(r) else r


def row(fid, name, portions, values: dict) -> list | None:
    if any(values.get(k) is None for k in NEEDED):
        return None
    amounts = [None if values.get(k) is None else short(values[k]) for k in KEYS]
    while amounts[-1] is None:
        amounts.pop()
    return [fid, " ".join(name.split()), portions or 0, *amounts]


def usda(root: Path) -> list:
    out, seen = [], set()
    for kind in ("foundation_food", "survey_fndds_food", "sr_legacy_food"):
        for folder in sorted({p.parent for p in root.rglob("food_nutrient.csv")}):
            with open(folder / "food.csv", newline="", encoding="utf-8") as fh:
                foods = {r["fdc_id"]: r["description"] for r in csv.DictReader(fh) if r["data_type"] == kind}
            if not foods:
                continue
            # FNDDS lists nutrients by their old number (208) instead of the id (1008)
            with open(folder / "nutrient.csv", newline="", encoding="utf-8") as fh:
                by_nbr = {r["nutrient_nbr"]: int(r["id"]) for r in csv.DictReader(fh)}
            amounts: dict[str, dict[int, float]] = {f: {} for f in foods}
            with open(folder / "food_nutrient.csv", newline="", encoding="utf-8") as fh:
                for r in csv.DictReader(fh):
                    if r["fdc_id"] in amounts and r["amount"] != "":
                        n = r["nutrient_id"]
                        nid = by_nbr.get(n) if kind == "survey_fndds_food" else int(n)
                        if nid:
                            amounts[r["fdc_id"]][nid] = float(r["amount"])
            with open(folder / "measure_unit.csv", newline="", encoding="utf-8") as fh:
                units = {r["id"]: r["name"] for r in csv.DictReader(fh)}
            portions: dict[str, list] = {}
            with open(folder / "food_portion.csv", newline="", encoding="utf-8") as fh:
                for r in csv.DictReader(fh):
                    grams = float(r["gram_weight"] or 0)
                    if r["fdc_id"] not in foods or grams <= 0:
                        continue
                    label = r["portion_description"]
                    if not label:
                        unit = units.get(r["measure_unit_id"], "")
                        unit = "" if unit == "undetermined" else unit
                        amount = f"{float(r['amount'] or 1):g}"
                        label = " ".join(x for x in (amount, unit, r["modifier"]) if x)
                    if len(label) > 40 or ODD_PORTION.search(label):
                        continue
                    portions.setdefault(r["fdc_id"], []).append([label, short(grams)])
            for fid, name in foods.items():
                if name.lower().startswith(("babyfood", "baby food", "infant formula", "baby toddler")):
                    continue
                name = SURVEY_NOTE.sub("", name)
                a = amounts[fid]
                values = {k: next((a[i] for i in ids if i in a), None) for k, (ids, _b, _t) in KEYS.items()}
                made = row(int(fid), name, portions.get(fid, [])[:3], values)
                if made and name.lower() not in seen:
                    seen.add(name.lower())
                    out.append(made)
    return out


def sheet_rows(path: Path, title: str | None = None):
    import openpyxl
    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    return (book[title] if title else book.worksheets[0]).iter_rows(values_only=True)


def number(v):
    return float(v) if isinstance(v, (int, float)) else None


def bls(path: Path) -> list:
    rows = sheet_rows(path)
    head = {str(h).split()[0]: i for i, h in reversed(list(enumerate(next(rows)))) if h and "/100g]" in str(h)}
    out = []
    for r in rows:
        if not r[0]:
            continue
        values = {}
        for k, (_u, code, _t) in KEYS.items():
            v = number(r[head[code[0]]]) if code else None
            values[k] = None if v is None else v * code[1]
        made = row(r[0], r[1], None, values)
        if made:
            out.append(made)
    return out


def taco(path: Path) -> list:
    def cell(v):
        # "Tr" = a trace, too little to measure. "NA", "*" and blank = no value.
        return 0.0 if isinstance(v, str) and v.strip().lower() == "tr" else number(v)
    saturated = {r[0]: cell(r[2]) for r in sheet_rows(path, "AGtaco3") if isinstance(r[0], (int, float))}
    out = []
    for r in sheet_rows(path, "CMVCol taco3"):
        if not isinstance(r[0], (int, float)) or not r[1]:
            continue
        values = {k: None if col is None else saturated.get(r[0]) if col == "sat" else cell(r[col])
                  for k, (_u, _b, col) in KEYS.items()}
        made = row(int(r[0]), r[1], None, values)
        if made:
            out.append(made)
    return out


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    root = Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    built = {
        "usda": usda(root),
        "bls": bls(next(root.rglob("BLS_4_0_Daten_2025_DE.xlsx"))),
        "taco": taco(next(root.rglob("Taco-4a-Edicao.xlsx"))),
    }
    for name, foods in built.items():
        dest = OUT / f"{name}-{VERSION}.json"
        dest.write_text(json.dumps({"keys": list(KEYS), "foods": foods}, ensure_ascii=False, separators=(",", ":")),
                        encoding="utf-8")
        print(f"{name}: {len(foods)} foods, {dest.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()

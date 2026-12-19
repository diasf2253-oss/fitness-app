"""Diet planner math — the food library, a day's totals, the preset generator,
equal-calorie swaps and the carb re-size when the calorie target moves.

Plain deterministic arithmetic (no AI): same inputs ⇒ same plan, offline too.
1:1 twin: frontend/src/local/mealPlan.js — same functions, same test cases
(tests/test_meal_plan.py ⇄ src/local/mealPlan.test.js). Change both together.

Vocabulary:
  food   — one entry of the library (app/data/foods.json, built from USDA by
           scripts/build_food_library.py). Nutrients are per 100 g.
  item   — one line of a meal: {"meal": 0-5, "food": key, "amount": n, "role": group}.
           `amount` is in the food's natural unit (eggs, slices, tbsp) when it has
           one, otherwise grams.
  role   — the food group the line plays: protein · carb · veg · fruit · dairy · fat.
           Swaps stay inside a role.

Owner's rulings (notes/specs/DIET_PLANNER.md): calories split evenly across
meals; grams rounded to 10 g, natural units to whole pieces (tbsp to halves);
swaps match calories and report the macro difference; a moved calorie target
re-sizes carb portions only; the generator covers micronutrients where it can
and reports what's still low.
"""
from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path

from app.services.diet.nutrition_rda import build_breakdown

GROUPS = ("protein", "carb", "veg", "fruit", "dairy", "fat")
STYLES = ("normal", "high_carb", "low_carb")
PROTEIN_PREFS = ("any", "meat", "fish", "plant")
MIN_MEALS, MAX_MEALS = 2, 6

# Fat-minimum rule (owner's Q2): the user picks the split, but fat may not go
# below 0.6 g per kg of bodyweight — or 20 % of calories when no real weight
# reading exists. Twin: mealPlan.js FAT_MIN_G_PER_KG / FAT_MIN_SHARE.
FAT_MIN_G_PER_KG = 0.6
FAT_MIN_SHARE = 0.20

# Day-template styles move fat; carbs fill whatever calories remain.
STYLE_FAT_FACTOR = {"normal": 1.0, "high_carb": 0.75, "low_carb": 1.35}
# Breakfast carries a smaller share of the day's protein (a 45 g-protein
# breakfast would mean 7 eggs); the main meals share the rest equally.
BREAKFAST_PROTEIN_SHARE = 0.6
VEG_GRAMS = 150
# Lines with a set portion; the generator sizes protein / carb / fat around them.
FIXED_ROLES = ("veg", "fruit", "dairy")
BREAKFAST_DAIRY_GRAMS = 250

# Default foods per slot, in order of preference; the first one the user's
# dietary preferences allow wins (main-meal proteins and carbs rotate so the
# day isn't chicken three times).
BREAKFAST = {
    "protein": ["egg", "greek_yogurt", "tofu"],
    "carb": ["oats", "bread_wholewheat", "bread_white", "quinoa", "sweet_potato"],
    "fruit": ["banana", "apple", "orange", "papaya"],
    "dairy": ["milk_skim", "soy_milk"],
    "fat": ["peanut_butter", "butter", "chia", "avocado", "olive_oil"],
}
MAIN_PROTEIN = {
    "any": ["chicken_breast", "beef_ground_90", "tilapia", "chicken_thigh", "pork_loin", "salmon",
            "turkey_breast", "tuna_canned"],
    "meat": ["chicken_breast", "beef_ground_90", "turkey_breast", "pork_loin", "chicken_thigh",
             "beef_sirloin"],
    "fish": ["tilapia", "salmon", "tuna_canned", "cod", "sardines_canned", "shrimp"],
    # Tofu and tempeh first: beans and lentils bring so many carbs that a
    # high-protein day built on them overshoots calories.
    "plant": ["tofu", "tempeh", "lentils", "chickpeas", "black_beans", "kidney_beans"],
}
MAIN_CARB = ["rice_white", "potato", "pasta", "sweet_potato", "rice_brown", "quinoa"]
MAIN_VEG = ["mixed_veg", "broccoli", "green_beans", "carrot", "spinach", "zucchini"]
MAIN_FAT = ["olive_oil", "avocado"]

# Dietary preference -> tags it rules out (phase 4 asks these in the intro).
PREFERENCE_EXCLUDES = {
    "vegetarian": {"meat", "pork", "fish"},
    "vegan": {"meat", "pork", "fish", "dairy", "egg"},
    "pescatarian": {"meat", "pork"},
    "lactose_free": {"dairy"},
    "gluten_free": {"gluten"},
    "no_pork": {"pork"},
    "nut_allergy": {"nuts"},
}

_LIBRARY_PATH = Path(__file__).resolve().parent.parent.parent / "data" / "foods.json"


@lru_cache(maxsize=1)
def library() -> dict[str, dict]:
    """key -> food, in file order."""
    data = json.loads(_LIBRARY_PATH.read_text(encoding="utf-8"))
    return {f["key"]: f for f in data["foods"]}


def round_half_up(x: float) -> int:
    """Round .5 up, like JavaScript's Math.round (Python's round() rounds .5 to even)."""
    return int(math.floor(x + 0.5))


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def allowed(food: dict, prefs=(), dislikes=()) -> bool:
    if food["key"] in dislikes:
        return False
    banned: set[str] = set()
    for p in prefs:
        banned |= PREFERENCE_EXCLUDES.get(p, set())
    return not (banned & set(food["tags"]))


def first_allowed(keys, prefs=(), dislikes=()) -> str | None:
    lib = library()
    for k in keys:
        if k in lib and allowed(lib[k], prefs, dislikes):
            return k
    return None


def grams_of(item: dict, foods: dict | None = None) -> float:
    food = (foods or library())[item["food"]]
    return item["amount"] * food["unit_g"] if food["unit"] else item["amount"]


def round_amount(food: dict, grams: float) -> float:
    """Grams -> a friendly amount in the food's own unit. 0 means 'drop it'."""
    if food["unit"] == "tbsp":
        return round_half_up(grams / food["unit_g"] * 2) / 2
    if food["unit"]:
        return float(round_half_up(grams / food["unit_g"]))
    return float(round_half_up(grams / 10) * 10)


def item_nutrition(item: dict, foods: dict | None = None) -> dict:
    food = (foods or library())[item["food"]]
    f = grams_of(item, foods) / 100.0
    return {
        "kcal": food["kcal"] * f, "protein_g": food["protein_g"] * f,
        "carbs_g": food["carbs_g"] * f, "fat_g": food["fat_g"] * f,
        "fiber_g": food["fiber_g"] * f,
        "micros": {k: v * f for k, v in food["micros"].items()},
    }


def totals(items: list[dict], foods: dict | None = None) -> dict:
    """Summed kcal / macros / fibre (1 decimal) and raw micros for a list of items."""
    out = {"kcal": 0.0, "protein_g": 0.0, "carbs_g": 0.0, "fat_g": 0.0, "fiber_g": 0.0}
    micros: dict[str, float] = {}
    for it in items:
        n = item_nutrition(it, foods)
        for k in out:
            out[k] += n[k]
        for k, v in n["micros"].items():
            micros[k] = micros.get(k, 0.0) + v
    rounded = {k: round_half_up(v * 10) / 10 for k, v in out.items()}
    rounded["micros"] = micros
    return rounded


def micro_score(items: list[dict], sex: str) -> float:
    """How well a day covers the RDA table: Σ min(intake / RDA, 1)."""
    rows = build_breakdown(totals(items)["micros"], sex)
    return sum(min(r["amount"] / r["rda"], 1.0) for r in rows if r["rda"])


def nutrient_gaps(items: list[dict], sex: str, prefs=(), dislikes=()) -> list[dict]:
    """Nutrients under 70 % of the RDA, each with the allowed food that brings
    the most of it per 100 kcal (the "add a handful of nuts" suggestion)."""
    rows = build_breakdown(totals(items)["micros"], sex)
    gaps = []
    for r in rows:
        if r["status"] != "low":
            continue
        best, best_val = None, 0.0
        for food in library().values():
            if not allowed(food, prefs, dislikes) or food["kcal"] <= 0:
                continue
            val = 0.0
            for k, v in food["micros"].items():
                if k.rpartition("_")[0] == r["name"]:
                    val = v / food["kcal"]
            if val > best_val:
                best, best_val = food["key"], val
        gaps.append({"nutrient": r["name"], "pct": r["pct"], "suggest": best})
    return gaps


def fat_minimum_g(weight_kg: float | None, calorie_target: int) -> int:
    if weight_kg:
        return round_half_up(FAT_MIN_G_PER_KG * weight_kg)
    return round_half_up(FAT_MIN_SHARE * calorie_target / 9)


# ---------------------------------------------------------------------------
# Generator
# ---------------------------------------------------------------------------

def _solve3(a, b):
    """Solve the 3×3 system a·x = b by Cramer's rule; None if singular."""
    def det(m):
        return (m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
                - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
                + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]))
    d = det(a)
    if abs(d) < 1e-9:
        return None
    out = []
    for col in range(3):
        m = [row[:] for row in a]
        for r in range(3):
            m[r][col] = b[r]
        out.append(det(m) / d)
    return out


def _size_meal(fixed: list[dict], variable: list[dict], kcal: float, protein: float, fat: float):
    """Pick grams for the variable items (protein, carb, fat — in that order,
    fat optional) so the meal hits its kcal / protein / fat share. Falls back
    to fewer unknowns when the exact answer would need a negative portion."""
    rem = {"kcal": kcal, "protein_g": protein, "fat_g": fat}
    for it in fixed:
        n = item_nutrition(it)
        for k in rem:
            rem[k] -= n[k]
    lib = library()
    per_g = [{k: lib[v["food"]][k] / 100.0 for k in ("kcal", "protein_g", "fat_g")} for v in variable]

    grams = None
    if len(variable) == 3:
        grams = _solve3(
            [[p["protein_g"] for p in per_g], [p["fat_g"] for p in per_g], [p["kcal"] for p in per_g]],
            [rem["protein_g"], rem["fat_g"], rem["kcal"]],
        )
        if grams is not None and min(grams) < 0:
            grams = None
    if grams is None:
        # Drop the added fat; solve protein + kcal with the protein and carb foods.
        pa, pb = per_g[0], per_g[1]
        det = pa["protein_g"] * pb["kcal"] - pb["protein_g"] * pa["kcal"]
        g = None
        if abs(det) > 1e-9:
            ga = (rem["protein_g"] * pb["kcal"] - pb["protein_g"] * rem["kcal"]) / det
            gb = (pa["protein_g"] * rem["kcal"] - rem["protein_g"] * pa["kcal"]) / det
            if ga >= 0 and gb >= 0:
                g = [ga, gb]
        if g is None:
            # Protein food alone for protein — but never past the meal's calories
            # (calories win over protein) — and carbs fill what kcal is left.
            ga = max(rem["protein_g"], 0) / pa["protein_g"] if pa["protein_g"] else 0.0
            if pa["kcal"]:
                ga = min(ga, max(rem["kcal"], 0) / pa["kcal"])
            left = rem["kcal"] - ga * pa["kcal"]
            g = [ga, max(left, 0) / pb["kcal"] if pb["kcal"] else 0.0]
        grams = g + [0.0] * (len(variable) - 2)

    out = []
    for v, g in zip(variable, grams):
        amount = round_amount(lib[v["food"]], g)
        if amount > 0:
            out.append({**v, "amount": amount})
    return out


def _skeleton(meals: int, protein_pref: str, prefs, dislikes):
    """Per meal: (fixed items, variable items in protein/carb/fat order)."""
    lib = library()

    def rotate(keys, i):
        ok = [k for k in keys if k in lib and allowed(lib[k], prefs, dislikes)]
        return ok[i % len(ok)] if ok else None

    plan = []
    # Breakfast-style first meal: e.g. eggs + oats + banana + milk (+ peanut butter)
    fixed, var = [], []
    fruit = first_allowed(BREAKFAST["fruit"], prefs, dislikes)
    if fruit:
        f = lib[fruit]
        fixed.append({"meal": 0, "food": fruit, "amount": 1.0 if f["unit"] else 150.0, "role": "fruit"})
    dairy = first_allowed(BREAKFAST["dairy"], prefs, dislikes)
    if dairy:
        fixed.append({"meal": 0, "food": dairy, "amount": float(BREAKFAST_DAIRY_GRAMS), "role": "dairy"})
    for role in ("protein", "carb", "fat"):
        k = first_allowed(BREAKFAST[role], prefs, dislikes)
        if k:
            var.append({"meal": 0, "food": k, "amount": 0.0, "role": role})
    plan.append((fixed, var))

    proteins = MAIN_PROTEIN.get(protein_pref, MAIN_PROTEIN["any"])
    for m in range(1, meals):
        i = m - 1
        p = rotate(proteins, i) or rotate(MAIN_PROTEIN["plant"], i)
        fixed, var = [], []
        veg = rotate(MAIN_VEG, i)
        if veg:
            fixed.append({"meal": m, "food": veg, "amount": float(VEG_GRAMS), "role": "veg"})
        for role, key in (("protein", p), ("carb", rotate(MAIN_CARB, i)),
                          ("fat", first_allowed(MAIN_FAT, prefs, dislikes))):
            if key:
                var.append({"meal": m, "food": key, "amount": 0.0, "role": role})
        plan.append((fixed, var))
    return plan


def _improve_micros(items: list[dict], sex: str, prefs, dislikes) -> list[dict]:
    """Greedy pass over the veg and fruit lines: try every allowed food of the
    same group at the same grams and keep whichever covers the RDA table best.
    Each veg line gets a different vegetable."""
    lib = library()
    items = [dict(it) for it in items]
    for idx, it in enumerate(items):
        if it["role"] not in ("veg", "fruit"):
            continue
        grams = grams_of(it)
        taken = {o["food"] for j, o in enumerate(items) if j != idx and o["role"] == it["role"]}
        best_items, best_score = items, micro_score(items, sex)
        for food in lib.values():
            if (food["group"] != it["role"] or food["key"] == it["food"] or food["key"] in taken
                    or not allowed(food, prefs, dislikes)):
                continue
            amount = round_amount(food, grams)
            if amount <= 0:
                continue
            trial = items[:idx] + [{**it, "food": food["key"], "amount": amount}] + items[idx + 1:]
            score = micro_score(trial, sex)
            if score > best_score + 1e-9:
                best_items, best_score = trial, score
        items = best_items
    return items


def generate(*, calorie_target: int, protein_g: int, fat_g: int, meals: int,
             style: str = "normal", protein_pref: str = "any", fat_min_g: int = 0,
             sex: str = "male", prefs=(), dislikes=()) -> dict:
    """A preset day: {items, gaps}. Calories split evenly over `meals`."""
    meals = max(MIN_MEALS, min(MAX_MEALS, int(meals)))
    fat_day = max(fat_g * STYLE_FAT_FACTOR.get(style, 1.0), fat_min_g)
    kcal_meal = calorie_target / meals
    fat_meal = fat_day / meals
    share = protein_g / meals
    breakfast_p = share * BREAKFAST_PROTEIN_SHARE
    main_p = (protein_g - breakfast_p) / (meals - 1)

    skeleton = _skeleton(meals, protein_pref, prefs, dislikes)

    def size_all(fixed_by_meal):
        out: list[dict] = []
        for m, (_, var) in enumerate(skeleton):
            fixed = fixed_by_meal[m]
            out += fixed
            if len(var) >= 2:
                out += _size_meal(fixed, var, kcal_meal, breakfast_p if m == 0 else main_p, fat_meal)
            else:
                out += [{**v, "amount": round_amount(library()[v["food"]], 100)} for v in var]
        return out

    # 1) size with the default veg/fruit, 2) let the vitamin pass pick better
    # veg/fruit, 3) size again around those picks so calories land on target.
    items = size_all([fixed for fixed, _ in skeleton])
    items = _improve_micros(items, sex, prefs, dislikes)
    items = size_all([[it for it in items if it["meal"] == m and it["role"] in FIXED_ROLES]
                      for m in range(meals)])
    items.sort(key=lambda it: (it["meal"], GROUPS.index(it["role"])))
    return {"items": items, "gaps": nutrient_gaps(items, sex, prefs, dislikes)}


# ---------------------------------------------------------------------------
# Swaps and the carb re-size
# ---------------------------------------------------------------------------

def swap(item: dict, new_food: str, foods: dict | None = None) -> dict:
    """Replace an item's food at (about) the same calories. Returns
    {"item": new item, "delta": {kcal, protein_g, carbs_g, fat_g}} where delta is
    new − old after rounding (e.g. protein_g −8 ⇒ show "−8 g protein")."""
    lib = foods or library()
    food = lib[new_food]
    old = item_nutrition(item, foods)
    grams = old["kcal"] / food["kcal"] * 100 if food["kcal"] else grams_of(item, foods)
    amount = round_amount(food, grams)
    if amount <= 0:
        amount = 0.5 if food["unit"] == "tbsp" else (1.0 if food["unit"] else 10.0)
    new = {**item, "food": new_food, "amount": amount}
    n = item_nutrition(new, foods)
    delta = {k: round_half_up(n[k] - old[k]) for k in ("kcal", "protein_g", "carbs_g", "fat_g")}
    return {"item": new, "delta": delta}


def swap_options(item: dict, prefs=(), dislikes=(), foods: dict | None = None) -> list[dict]:
    """Every allowed food of the item's role (custom foods included), each as a swap() result."""
    out = []
    for food in (foods or library()).values():
        if food["group"] == item["role"] and food["key"] != item["food"] and allowed(food, prefs, dislikes):
            out.append(swap(item, food["key"], foods))
    return out


def resize_carbs(items: list[dict], old_kcal: int, new_kcal: int, foods: dict | None = None) -> dict:
    """The calorie target moved from old_kcal to new_kcal: spread the change
    evenly over the carb lines (protein and fat stay put). Returns
    {"items": …, "changes": [{"meal", "food", "from", "to"}]}."""
    carbs = [i for i, it in enumerate(items) if it["role"] == "carb"]
    if not carbs or old_kcal == new_kcal:
        return {"items": [dict(it) for it in items], "changes": []}
    per_line = (new_kcal - old_kcal) / len(carbs)
    lib = foods or library()
    out, changes = [dict(it) for it in items], []
    for i in carbs:
        it = out[i]
        food = lib[it["food"]]
        grams = max(grams_of(it, lib) + per_line / (food["kcal"] / 100.0), 0) if food["kcal"] else grams_of(it, lib)
        amount = round_amount(food, grams)
        if amount != it["amount"]:
            changes.append({"meal": it["meal"], "food": it["food"], "from": it["amount"], "to": amount})
        it["amount"] = amount
    return {"items": [it for it in out if it["amount"] > 0], "changes": changes}


# ---------------------------------------------------------------------------
# Phase 2 — custom foods and prices
# ---------------------------------------------------------------------------

def custom_food_entry(c: dict) -> dict:
    """A user's custom food (settings.custom_foods, schemas.CustomFood) in the
    library's shape: one name for every language, no micronutrients."""
    return {
        "key": c["key"], "fdc_id": None, "group": c["group"],
        "names": {"en": c["name"], "pt-BR": c["name"], "de": c["name"]},
        "unit": c.get("unit"), "unit_g": c.get("unit_g"), "tags": list(c.get("tags") or []),
        "kcal": c["kcal"], "protein_g": c["protein_g"], "carbs_g": c["carbs_g"],
        "fat_g": c["fat_g"], "fiber_g": c.get("fiber_g") or 0.0, "micros": {}, "custom": True,
    }


def food_index(custom_foods=None) -> dict[str, dict]:
    """The built-in library plus this user's custom foods (key -> food)."""
    if not custom_foods:
        return library()
    out = dict(library())
    for c in custom_foods:
        out[c["key"]] = custom_food_entry(c)
    return out


# Currency default from the interface language (owner's Q17); changeable in Settings.
CURRENCY_BY_LANGUAGE = {"en": "GBP", "pt-BR": "BRL", "de": "EUR"}
CURRENCIES = ("GBP", "EUR", "BRL", "USD")
DAYS_PER_MONTH = 30


def currency_for(currency: str | None, language: str | None) -> str:
    return currency or CURRENCY_BY_LANGUAGE.get(language or "en", "GBP")


def item_cost(item: dict, prices: dict | None, foods: dict | None = None) -> float | None:
    """What one line costs, or None when its food has no price. A price is
    {"price": n, "per": "kg" | "l" | "unit"}; a litre counts as 1,000 g."""
    p = (prices or {}).get(item["food"])
    if not p:
        return None
    food = (foods or library())[item["food"]]
    if p["per"] == "unit":
        return p["price"] * item["amount"] if food["unit"] else None
    return p["price"] * grams_of(item, foods) / 1000.0


def cost_summary(items: list[dict], prices: dict | None, foods: dict | None = None) -> dict:
    """{"total": cost of the priced lines (2 dp), "priced": n, "unpriced": n}."""
    total, priced, unpriced = 0.0, 0, 0
    for it in items:
        c = item_cost(it, prices, foods)
        if c is None:
            unpriced += 1
        else:
            total += c
            priced += 1
    return {"total": round_half_up(total * 100) / 100, "priced": priced, "unpriced": unpriced}

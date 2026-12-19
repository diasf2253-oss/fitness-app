#!/usr/bin/env python3
"""Build the diet planner's food library from USDA FoodData Central (SR Legacy).

Run once by hand when the food list changes — the app never downloads anything:

    python3 scripts/build_food_library.py <path to the unzipped SR Legacy CSV folder>

Download: https://fdc.nal.usda.gov/download-datasets (SR Legacy, CSV). USDA data is
public domain. The CSVs themselves are NOT committed; only the curated result is.

Writes the same JSON to two places (the backend and the phone app are separate
deployments, so each ships its own copy; a test checks they are identical):
    backend/app/data/foods.json
    frontend/src/data/foods.json

Every weight is RAW (as bought, before cooking; grains and pulses dry), so a
portion is weighed before it goes in the pan.

Each food: key, fdc_id, group, names (en / pt-BR / de), optional natural unit
(piece / slice / tbsp) + its grams, diet tags, and per-100 g kcal, macros, fibre
and micronutrients. Micro keys carry their unit suffix, the same convention as
NutritionDay.micros, so the RDA table in services/diet/nutrition_rda.py reads them.
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# USDA nutrient id -> our key (unit suffix = USDA's unit)
NUTRIENTS = {
    1008: "kcal", 1003: "protein_g", 1005: "carbs_g", 1004: "fat_g", 1079: "fiber_g",
    1106: "vitamin_a_mcg", 1162: "vitamin_c_mg", 1114: "vitamin_d_mcg", 1109: "vitamin_e_mg",
    1185: "vitamin_k_mcg", 1165: "thiamin_mg", 1166: "riboflavin_mg", 1167: "niacin_mg",
    1170: "pantothenic_mg", 1175: "vitamin_b6_mg", 1190: "folate_mcg", 1178: "vitamin_b12_mcg",
    1180: "choline_mg", 1087: "calcium_mg", 1089: "iron_mg", 1090: "magnesium_mg",
    1095: "zinc_mg", 1092: "potassium_mg", 1091: "phosphorus_mg", 1103: "selenium_mcg",
    1101: "manganese_mg", 1098: "copper_mg", 1093: "sodium_mg",
}
MACRO_KEYS = ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")

# Tags drive dietary preferences: meat, pork, fish, dairy (lactose), egg, gluten, nuts, soy.
# (key, fdc_id, group, en, pt-BR, de, unit, unit_g, tags)
FOODS = [
    # ---- protein ----
    ("chicken_breast", 171077, "protein", "Chicken breast, raw", "Peito de frango cru", "Hähnchenbrust, roh", None, None, ["meat"]),
    ("chicken_thigh", 173627, "protein", "Chicken thigh, raw", "Sobrecoxa de frango crua", "Hähnchenschenkel, roh", None, None, ["meat"]),
    ("beef_ground_90", 174030, "protein", "Ground beef 90% lean, raw", "Carne moída magra (90%), crua", "Rinderhack 90 % mager, roh", None, None, ["meat"]),
    ("beef_ground_80", 174036, "protein", "Ground beef 80% lean, raw", "Carne moída (80%), crua", "Rinderhack 80 % mager, roh", None, None, ["meat"]),
    ("beef_sirloin", 168726, "protein", "Sirloin steak, raw", "Alcatra crua", "Rindersteak (Hüfte), roh", None, None, ["meat"]),
    ("pork_loin", 168230, "protein", "Pork loin, raw", "Lombo de porco cru", "Schweinelende, roh", None, None, ["meat", "pork"]),
    ("turkey_breast", 171098, "protein", "Turkey breast, raw", "Peito de peru cru", "Putenbrust, roh", None, None, ["meat"]),
    ("tuna_canned", 173709, "protein", "Tuna, canned in water", "Atum em lata (água)", "Thunfisch in Wasser (Dose)", None, None, ["fish"]),
    ("salmon", 175167, "protein", "Salmon, raw", "Salmão cru", "Lachs, roh", None, None, ["fish"]),
    ("tilapia", 175176, "protein", "Tilapia, raw", "Tilápia crua", "Tilapia, roh", None, None, ["fish"]),
    ("sardines_canned", 175139, "protein", "Sardines, canned in oil", "Sardinha em lata (óleo)", "Sardinen in Öl (Dose)", None, None, ["fish"]),
    ("cod", 171955, "protein", "Cod, raw", "Bacalhau fresco cru", "Kabeljau, roh", None, None, ["fish"]),
    ("shrimp", 175179, "protein", "Shrimp, raw", "Camarão cru", "Garnelen, roh", None, None, ["fish"]),
    ("egg", 171287, "protein", "Egg", "Ovo", "Ei", "piece", 50, ["egg"]),
    ("egg_white", 172183, "protein", "Egg white", "Clara de ovo", "Eiweiß", "piece", 33, ["egg"]),
    ("tofu", 172475, "protein", "Tofu, firm", "Tofu firme", "Tofu, fest", None, None, ["soy"]),
    ("tempeh", 174272, "protein", "Tempeh", "Tempeh", "Tempeh", None, None, ["soy"]),
    ("lentils", 172420, "protein", "Lentils (dry)", "Lentilha crua", "Linsen, roh", None, None, []),
    ("black_beans", 173734, "protein", "Black beans (dry)", "Feijão preto cru", "Schwarze Bohnen, roh", None, None, []),
    ("chickpeas", 173756, "protein", "Chickpeas (dry)", "Grão-de-bico cru", "Kichererbsen, roh", None, None, []),
    ("kidney_beans", 175193, "protein", "Kidney beans (dry)", "Feijão vermelho cru", "Kidneybohnen, roh", None, None, []),
    ("whey", 173180, "protein", "Whey protein powder", "Whey protein (pó)", "Whey-Proteinpulver", None, None, ["dairy"]),
    # ---- carb ----
    ("rice_white", 168877, "carb", "White rice (dry)", "Arroz branco cru", "Weißer Reis, roh", None, None, []),
    ("rice_brown", 169703, "carb", "Brown rice (dry)", "Arroz integral cru", "Naturreis, roh", None, None, []),
    ("pasta", 169736, "carb", "Pasta (dry)", "Macarrão (seco)", "Nudeln, roh", None, None, ["gluten"]),
    ("pasta_wholewheat", 169738, "carb", "Whole-wheat pasta (dry)", "Macarrão integral (seco)", "Vollkornnudeln, roh", None, None, ["gluten"]),
    ("potato", 170026, "carb", "Potato, raw", "Batata crua", "Kartoffel, roh", None, None, []),
    ("sweet_potato", 168482, "carb", "Sweet potato, raw", "Batata-doce crua", "Süßkartoffel, roh", None, None, []),
    ("oats", 173904, "carb", "Oats (dry)", "Aveia em flocos", "Haferflocken", None, None, ["gluten"]),
    ("bread_white", 174924, "carb", "White bread", "Pão de forma branco", "Weißbrot", "slice", 25, ["gluten"]),
    ("bread_wholewheat", 172688, "carb", "Whole-wheat bread", "Pão de forma integral", "Vollkornbrot", "slice", 32, ["gluten"]),
    ("bread_roll", 172675, "carb", "Bread roll", "Pão francês", "Brötchen", "piece", 50, ["gluten"]),
    ("tortilla", 167535, "carb", "Flour tortilla", "Tortilha de trigo", "Weizentortilla", "piece", 45, ["gluten"]),
    ("quinoa", 168874, "carb", "Quinoa (dry)", "Quinoa crua", "Quinoa, roh", None, None, []),
    ("couscous", 169699, "carb", "Couscous (dry)", "Cuscuz marroquino (seco)", "Couscous, roh", None, None, ["gluten"]),
    ("cassava", 169985, "carb", "Cassava, raw", "Mandioca crua", "Maniok, roh", None, None, []),
    # ---- veg ----
    ("mixed_veg", 170471, "veg", "Mixed vegetables, raw", "Legumes mistos crus", "Gemüsemischung, roh", None, None, []),
    ("broccoli", 170379, "veg", "Broccoli", "Brócolis", "Brokkoli", None, None, []),
    ("carrot", 170393, "veg", "Carrot", "Cenoura", "Karotte", None, None, []),
    ("spinach", 168462, "veg", "Spinach", "Espinafre", "Spinat", None, None, []),
    ("lettuce", 169247, "veg", "Lettuce (romaine)", "Alface romana", "Römersalat", None, None, []),
    ("tomato", 170457, "veg", "Tomato", "Tomate", "Tomate", None, None, []),
    ("cucumber", 168409, "veg", "Cucumber", "Pepino", "Gurke", None, None, []),
    ("green_beans", 169961, "veg", "Green beans", "Vagem", "Grüne Bohnen", None, None, []),
    ("bell_pepper", 170108, "veg", "Red bell pepper", "Pimentão vermelho", "Rote Paprika", None, None, []),
    ("zucchini", 169291, "veg", "Zucchini", "Abobrinha", "Zucchini", None, None, []),
    ("cauliflower", 169986, "veg", "Cauliflower", "Couve-flor", "Blumenkohl", None, None, []),
    ("peas", 170419, "veg", "Green peas", "Ervilha", "Erbsen", None, None, []),
    ("onion", 170000, "veg", "Onion", "Cebola", "Zwiebel", None, None, []),
    ("cabbage", 169975, "veg", "Cabbage", "Repolho", "Weißkohl", None, None, []),
    ("mushrooms", 169251, "veg", "Mushrooms", "Cogumelos (champignon)", "Champignons", None, None, []),
    ("pumpkin", 168448, "veg", "Pumpkin", "Abóbora", "Kürbis", None, None, []),
    ("corn", 169998, "veg", "Sweet corn", "Milho verde", "Mais", None, None, []),
    # ---- fruit ----
    ("banana", 173944, "fruit", "Banana", "Banana", "Banane", "piece", 118, []),
    ("apple", 171688, "fruit", "Apple", "Maçã", "Apfel", "piece", 182, []),
    ("orange", 169097, "fruit", "Orange", "Laranja", "Orange", "piece", 131, []),
    ("kiwi", 168153, "fruit", "Kiwi", "Kiwi", "Kiwi", "piece", 69, []),
    ("pear", 169118, "fruit", "Pear", "Pera", "Birne", "piece", 178, []),
    ("strawberries", 167762, "fruit", "Strawberries", "Morangos", "Erdbeeren", None, None, []),
    ("grapes", 174683, "fruit", "Grapes", "Uvas", "Weintrauben", None, None, []),
    ("papaya", 169926, "fruit", "Papaya", "Mamão", "Papaya", None, None, []),
    ("mango", 169910, "fruit", "Mango", "Manga", "Mango", None, None, []),
    ("pineapple", 169124, "fruit", "Pineapple", "Abacaxi", "Ananas", None, None, []),
    ("watermelon", 167765, "fruit", "Watermelon", "Melancia", "Wassermelone", None, None, []),
    ("blueberries", 171711, "fruit", "Blueberries", "Mirtilos", "Heidelbeeren", None, None, []),
    # ---- dairy (and the plant alternative) ----
    ("milk_whole", 171265, "dairy", "Whole milk", "Leite integral", "Vollmilch", None, None, ["dairy"]),
    ("milk_skim", 171269, "dairy", "Skim milk", "Leite desnatado", "Magermilch", None, None, ["dairy"]),
    ("soy_milk", 175215, "dairy", "Soy milk, unsweetened", "Bebida de soja sem açúcar", "Sojadrink, ungesüßt", None, None, ["soy"]),
    ("greek_yogurt", 170894, "dairy", "Greek yogurt, nonfat", "Iogurte grego desnatado", "Griechischer Joghurt, fettarm", None, None, ["dairy"]),
    ("yogurt", 170886, "dairy", "Plain yogurt, low fat", "Iogurte natural desnatado", "Naturjoghurt, fettarm", None, None, ["dairy"]),
    ("cottage_cheese", 172182, "dairy", "Cottage cheese", "Queijo cottage", "Hüttenkäse", None, None, ["dairy"]),
    ("mozzarella", 170847, "dairy", "Mozzarella", "Queijo muçarela", "Mozzarella", "slice", 20, ["dairy"]),
    ("cheddar", 173414, "dairy", "Cheddar", "Queijo cheddar", "Cheddar", "slice", 28, ["dairy"]),
    # ---- fat ----
    ("olive_oil", 171413, "fat", "Olive oil", "Azeite de oliva", "Olivenöl", "tbsp", 13.5, []),
    ("butter", 173410, "fat", "Butter", "Manteiga", "Butter", "tbsp", 14, ["dairy"]),
    ("peanut_butter", 172470, "fat", "Peanut butter", "Pasta de amendoim", "Erdnussbutter", "tbsp", 16, ["nuts"]),
    ("avocado", 171705, "fat", "Avocado", "Abacate", "Avocado", None, None, []),
    ("almonds", 170567, "fat", "Almonds", "Amêndoas", "Mandeln", None, None, ["nuts"]),
    ("walnuts", 170187, "fat", "Walnuts", "Nozes", "Walnüsse", None, None, ["nuts"]),
    ("peanuts", 173806, "fat", "Peanuts, roasted", "Amendoim torrado", "Erdnüsse, geröstet", None, None, ["nuts"]),
    ("cashews", 170162, "fat", "Cashews", "Castanha-de-caju", "Cashewkerne", None, None, ["nuts"]),
    ("chia", 170554, "fat", "Chia seeds", "Chia", "Chiasamen", None, None, []),
    ("sunflower_seeds", 170562, "fat", "Sunflower seeds", "Sementes de girassol", "Sonnenblumenkerne", None, None, []),
]


def build(csv_dir: Path) -> list[dict]:
    wanted = {f[1] for f in FOODS}
    amounts: dict[int, dict[str, float]] = {fid: {} for fid in wanted}
    with open(csv_dir / "food_nutrient.csv", newline="") as fh:
        for r in csv.DictReader(fh):
            fid, nid = int(r["fdc_id"]), int(r["nutrient_id"])
            if fid in wanted and nid in NUTRIENTS and r["amount"] != "":
                amounts[fid][NUTRIENTS[nid]] = float(r["amount"])
    out = []
    for key, fid, group, en, pt, de, unit, unit_g, tags in FOODS:
        a = amounts[fid]
        missing = [k for k in ("kcal", "protein_g", "carbs_g", "fat_g") if k not in a]
        if missing:
            raise SystemExit(f"{key} ({fid}) is missing {missing}")
        food = {
            "key": key, "fdc_id": fid, "group": group,
            "names": {"en": en, "pt-BR": pt, "de": de},
            "unit": unit, "unit_g": unit_g, "tags": tags,
        }
        for k in MACRO_KEYS:
            food[k] = round(a.get(k, 0.0), 2)
        food["micros"] = {k: round(v, 3) for k, v in sorted(a.items()) if k not in MACRO_KEYS}
        out.append(food)
    return out


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    foods = build(Path(sys.argv[1]))
    text = json.dumps({"source": "USDA FoodData Central, SR Legacy (public domain)", "foods": foods},
                      ensure_ascii=False, indent=1) + "\n"
    for dest in (ROOT / "backend/app/data/foods.json", ROOT / "frontend/src/data/foods.json"):
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(text, encoding="utf-8")
        print(f"wrote {len(foods)} foods -> {dest.relative_to(ROOT)}")


if __name__ == "__main__":
    main()

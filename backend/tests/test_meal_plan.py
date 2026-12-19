"""Diet planner math (services/diet/meal_plan.py) and its endpoints.

The pure-math cases live in tests/fixtures/meal_plan_cases.json and are shared
with frontend/src/local/mealPlan.test.js, so phone and server stay identical.
"""
import json
from datetime import date
from pathlib import Path

import pytest

from app.models import WeightLog
from app.services.diet import meal_plan as mp
from tests.conftest import TestingSession

CASES = json.loads((Path(__file__).parent / "fixtures" / "meal_plan_cases.json").read_text())
ROOT = Path(__file__).resolve().parents[2]


def test_food_library_copies_identical():
    back = (ROOT / "backend/app/data/foods.json").read_text(encoding="utf-8")
    front = (ROOT / "frontend/src/data/foods.json").read_text(encoding="utf-8")
    assert back == front


def test_every_food_has_three_names_and_a_known_group():
    for f in mp.library().values():
        assert f["names"]["en"] and f["names"]["pt-BR"] and f["names"]["de"]
        assert f["group"] in mp.GROUPS


@pytest.mark.parametrize("case", CASES["generate"], ids=lambda c: json.dumps(c["args"]))
def test_generate_shared_cases(case):
    r = mp.generate(**case["args"])
    assert r["items"] == case["items"]
    assert r["gaps"] == case["gaps"]


def test_generate_close_to_target_and_rounded():
    r = mp.generate(calorie_target=2300, protein_g=180, fat_g=70, meals=4)
    t = mp.totals(r["items"])
    assert abs(t["kcal"] - 2300) / 2300 < 0.05
    for it in r["items"]:
        f = mp.library()[it["food"]]
        if not f["unit"]:
            assert it["amount"] % 10 == 0


def test_generate_respects_preferences():
    r = mp.generate(calorie_target=2300, protein_g=150, fat_g=70, meals=4, prefs=["vegan"])
    assert all(mp.allowed(mp.library()[it["food"]], ["vegan"]) for it in r["items"])


@pytest.mark.parametrize("case", CASES["swap"], ids=lambda c: f'{c["item"]["food"]}->{c["to"]}')
def test_swap_shared_cases(case):
    assert mp.swap(case["item"], case["to"]) == case["expect"]


def test_swap_keeps_calories_close_and_reports_protein_drop():
    r = mp.swap({"meal": 1, "food": "chicken_breast", "amount": 150, "role": "protein"}, "beef_ground_80")
    assert abs(r["delta"]["kcal"]) <= 30
    assert r["delta"]["protein_g"] < 0


@pytest.mark.parametrize("case", CASES["resize"], ids=lambda c: f'{c["old"]}->{c["new"]}')
def test_resize_shared_cases(case):
    assert mp.resize_carbs(case["items"], case["old"], case["new"]) == case["expect"]


def test_resize_only_touches_carbs():
    items = CASES["resize"][0]["items"]
    out = mp.resize_carbs(items, 2300, 2100)["items"]
    before = {(i["meal"], i["food"]): i["amount"] for i in items if i["role"] != "carb"}
    after = {(i["meal"], i["food"]): i["amount"] for i in out if i["role"] != "carb"}
    assert before == after


@pytest.mark.parametrize("case", CASES["fat_min"], ids=lambda c: f'{c["weight"]}/{c["kcal"]}')
def test_fat_minimum_shared_cases(case):
    assert mp.fat_minimum_g(case["weight"], case["kcal"]) == case["expect"]


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

PLAN = {
    "mode": "preset", "meals_per_day": 3, "meal_names": [None, "Lunch at work", None],
    "based_on_kcal": 2300,
    "templates": [{
        "id": "t1", "name": "Normal day", "weekdays": [], "style": "normal", "protein_pref": "any",
        "items": [{"meal": 1, "food": "chicken_breast", "amount": 150, "role": "protein"}],
    }],
}


def test_save_and_read_plan(auth_client):
    r = auth_client.put("/api/settings", json={"diet_plan": PLAN})
    assert r.status_code == 200, r.text
    assert r.json()["diet_plan"]["meal_names"][1] == "Lunch at work"
    d = auth_client.get("/api/diet").json()
    assert d["diet_plan"]["mode"] == "preset"
    assert d["fat_min_g"] > 0


@pytest.mark.parametrize("bad", [
    {**PLAN, "meals_per_day": 7},
    {**PLAN, "templates": [{**PLAN["templates"][0], "items": [{"meal": 0, "food": "unicorn", "amount": 1, "role": "protein"}]}]},
    {**PLAN, "templates": [{**PLAN["templates"][0], "items": [{"meal": 5, "food": "egg", "amount": 1, "role": "protein"}]}]},
])
def test_invalid_plan_rejected(auth_client, bad):
    assert auth_client.put("/api/settings", json={"diet_plan": bad}).status_code == 422


def test_fat_minimum_enforced_on_save(auth_client):
    # No real weight ⇒ 20 % of calories: 2,300 × 0.2 / 9 ≈ 51 g
    r = auth_client.put("/api/settings", json={"fat_max_g": 30})
    assert r.status_code == 422
    assert r.json()["code"] == "fat_below_minimum"
    assert auth_client.put("/api/settings", json={"fat_max_g": 60}).status_code == 200


def test_fat_minimum_uses_real_weight(auth_client):
    db = TestingSession()
    db.add(WeightLog(user_id=auth_client.test_user_id, date=date.today(), weight_kg=100.0, source="manual"))
    db.commit()
    db.close()
    # 0.6 g × 100 kg = 60 g
    assert auth_client.put("/api/settings", json={"fat_max_g": 55}).json()["code"] == "fat_below_minimum"
    assert auth_client.put("/api/settings", json={"fat_max_g": 60}).status_code == 200


def test_generate_endpoint_uses_my_targets(auth_client):
    r = auth_client.post("/api/diet/plan/generate", json={"meals_per_day": 4, "style": "normal", "protein_pref": "fish"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert {it["meal"] for it in body["items"]} == {0, 1, 2, 3}
    fish = {k for k, f in mp.library().items() if "fish" in f["tags"]}
    assert any(it["food"] in fish for it in body["items"] if it["meal"] > 0)


def test_generate_requires_auth(client):
    assert client.post("/api/diet/plan/generate", json={"meals_per_day": 3}).status_code == 401


# ---------------------------------------------------------------------------
# Phases 2-4: custom foods, prices, saved meals, preferences, meal tracking
# ---------------------------------------------------------------------------

from app.models import NutritionDay  # noqa: E402

OATMEAL = {"key": "c_oat001", "name": "Gran's porridge", "group": "carb", "kcal": 120, "protein_g": 4,
           "carbs_g": 20, "fat_g": 2.5, "fiber_g": 3}


def test_custom_food_counts_in_totals_and_swaps():
    foods = mp.food_index([OATMEAL])
    t = mp.totals([{"meal": 0, "food": "c_oat001", "amount": 200, "role": "carb"}], foods)
    assert t["kcal"] == 240 and t["protein_g"] == 8
    opts = mp.swap_options({"meal": 0, "food": "rice_white", "amount": 200, "role": "carb"}, foods=foods)
    assert any(o["item"]["food"] == "c_oat001" for o in opts)


def test_costs():
    prices = {"chicken_breast": {"price": 10, "per": "kg"}, "egg": {"price": 0.3, "per": "unit"},
              "milk_skim": {"price": 1.2, "per": "l"}}
    items = [{"meal": 1, "food": "chicken_breast", "amount": 150, "role": "protein"},
             {"meal": 0, "food": "egg", "amount": 3, "role": "protein"},
             {"meal": 0, "food": "milk_skim", "amount": 250, "role": "dairy"},
             {"meal": 1, "food": "rice_white", "amount": 100, "role": "carb"}]
    assert mp.item_cost(items[0], prices) == 1.5
    assert mp.cost_summary(items, prices) == {"total": 2.7, "priced": 3, "unpriced": 1}
    # "per unit" only makes sense for foods counted in units
    assert mp.item_cost(items[3], {"rice_white": {"price": 1, "per": "unit"}}) is None


def test_currency_follows_language_until_chosen():
    assert mp.currency_for(None, "pt-BR") == "BRL"
    assert mp.currency_for(None, "de") == "EUR"
    assert mp.currency_for("USD", "de") == "USD"


def test_save_custom_food_prices_and_saved_meal(auth_client):
    r = auth_client.put("/api/settings", json={
        "custom_foods": [OATMEAL],
        "food_prices": {"c_oat001": {"price": 3.5, "per": "kg"}},
        "saved_meals": [{"id": "m1", "name": "Porridge", "items": [{"food": "c_oat001", "amount": 200, "role": "carb"}]}],
        "currency": "EUR",
    })
    assert r.status_code == 200, r.text
    assert r.json()["custom_foods"][0]["name"] == "Gran's porridge"
    # A plan may now use the custom food
    plan = {**PLAN, "templates": [{**PLAN["templates"][0], "items": [{"meal": 0, "food": "c_oat001", "amount": 200, "role": "carb"}]}]}
    assert auth_client.put("/api/settings", json={"diet_plan": plan}).status_code == 200
    # ...and deleting it while the plan still uses it is refused
    r = auth_client.put("/api/settings", json={"custom_foods": []})
    assert r.status_code == 422 and r.json()["code"] == "unknown_food"


def test_unknown_food_and_bad_custom_food_rejected(auth_client):
    plan = {**PLAN, "templates": [{**PLAN["templates"][0], "items": [{"meal": 0, "food": "unicorn", "amount": 1, "role": "protein"}]}]}
    assert auth_client.put("/api/settings", json={"diet_plan": plan}).json()["code"] == "unknown_food"
    bad = {**OATMEAL, "unit": "piece"}  # a unit without its grams
    assert auth_client.put("/api/settings", json={"custom_foods": [bad]}).status_code == 422
    assert auth_client.put("/api/settings", json={"dietary_prefs": ["carnivore"]}).status_code == 422


def test_generate_follows_dietary_preferences(auth_client):
    auth_client.put("/api/settings", json={"dietary_prefs": ["vegan"], "disliked_foods": ["tofu"]})
    items = auth_client.post("/api/diet/plan/generate", json={"meals_per_day": 3}).json()["items"]
    assert items
    for it in items:
        assert it["food"] != "tofu"
        assert mp.allowed(mp.library()[it["food"]], ["vegan"])


def _nutrition(user_id, day):
    db = TestingSession()
    try:
        return db.query(NutritionDay).filter(NutritionDay.user_id == user_id, NutritionDay.date == day).first()
    finally:
        db.close()


def test_ticking_meals_writes_manual_nutrition_and_unticking_clears_it(auth_client):
    day = date.today()
    items = [{"meal": 0, "food": "egg", "amount": 2, "role": "protein"},
             {"meal": 0, "food": "banana", "amount": 1, "role": "fruit", "extra": True}]
    r = auth_client.put(f"/api/diet/log/{day}", json={"template_id": "t1", "eaten": [0], "items": items})
    assert r.status_code == 200, r.text
    assert r.json()["eaten"] == [0]
    row = _nutrition(auth_client.test_user_id, day)
    assert row.source == "manual"
    assert round(row.calories) == round(143 + 89 * 1.18)
    assert row.micros["fiber_g"] > 0
    assert auth_client.get(f"/api/diet/log/{day}").json()["items"][1]["extra"] is True
    # untick everything -> the plan's nutrition entry goes away
    auth_client.put(f"/api/diet/log/{day}", json={"template_id": "t1", "eaten": [], "items": []})
    assert _nutrition(auth_client.test_user_id, day) is None


def test_tracking_off_keeps_ticks_but_not_nutrition(auth_client):
    auth_client.put("/api/settings", json={"plan_tracking": False})
    day = date.today()
    r = auth_client.put(f"/api/diet/log/{day}", json={"eaten": [0], "items": [{"meal": 0, "food": "egg", "amount": 2, "role": "protein"}]})
    assert r.json()["tracking"] is False and r.json()["eaten"] == [0]
    assert _nutrition(auth_client.test_user_id, day) is None


def test_ticked_meals_beat_apple_health(auth_client):
    from app.schemas import NutritionDayCreate
    from app.services.health.store import upsert_nutrition
    day = date.today()
    auth_client.put(f"/api/diet/log/{day}", json={"eaten": [0], "items": [{"meal": 0, "food": "egg", "amount": 2, "role": "protein"}]})
    db = TestingSession()
    upsert_nutrition(db, NutritionDayCreate(date=day, calories=999, protein_g=1, carbs_g=1, fat_g=1, source="apple_health"),
                     auth_client.test_user_id)
    db.close()
    assert round(_nutrition(auth_client.test_user_id, day).calories) == 143


def test_log_window_and_unknown_food(auth_client):
    assert auth_client.put("/api/diet/log/2020-01-01", json={"eaten": []}).status_code == 422
    r = auth_client.put(f"/api/diet/log/{date.today()}", json={"items": [{"meal": 0, "food": "unicorn", "amount": 1, "role": "protein"}]})
    assert r.json()["code"] == "unknown_food"

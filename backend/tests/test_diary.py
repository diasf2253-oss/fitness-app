"""The food diary (services/diet/diary.py): what is logged becomes the day's
nutrition, beats Apple Health, and survives syncing and deleting."""
import json
from datetime import date, datetime, timedelta
from pathlib import Path

from app.models import AppSettings, FoodEntry, NutritionDay
from app.schemas import FoodEntryIn, NutritionDayCreate
from app.services.diet import diary
from app.services.diet.meal_plan import food_index
from app.services.diet.nutrition_rda import canonical_micros
from app.services.health.store import upsert_nutrition
from tests.conftest import TestingSession, _make_user, sign_in

DAY = date.today()
OATS = {"date": str(DAY), "meal": "breakfast", "name": "Oats", "grams": 50, "source": "usda", "source_id": "173904",
        "nutrients": {"kcal": 380, "protein_g": 13, "carbs_g": 68, "fat_g": 6.5, "fiber_g": 10, "iron_mg": 4}}


def nutrition(user_id, day=DAY):
    with TestingSession() as db:
        return db.query(NutritionDay).filter_by(user_id=user_id, date=day).first()


def add(client, **change):
    r = client.post("/api/diet/diary", json={**OATS, **change})
    assert r.status_code == 201, r.text
    return r.json()


def test_adding_changing_and_deleting_moves_the_day(auth_client):
    uid = auth_client.test_user_id
    e = add(auth_client)
    assert (nutrition(uid).calories, nutrition(uid).source) == (190, "manual")
    assert nutrition(uid).micros == {"iron_mg": 2, "fiber_g": 5}
    assert auth_client.put(f"/api/diet/diary/{e['id']}", json={"grams": 100, "meal": "snack"}).json()["meal"] == "snack"
    day = auth_client.get(f"/api/diet/diary/{DAY}").json()
    assert [x["grams"] for x in day["entries"]] == [100] and day["nutrition"]["calories"] == 380
    assert auth_client.delete(f"/api/diet/diary/{e['id']}").status_code == 204
    assert auth_client.get(f"/api/diet/diary/{DAY}").json() == {"date": str(DAY), "entries": [], "nutrition": None}
    assert auth_client.delete(f"/api/diet/diary/{e['id']}").status_code == 404


def test_logged_food_beats_apple_health(auth_client):
    uid = auth_client.test_user_id
    apple = NutritionDayCreate(date=DAY, calories=999, protein_g=1, carbs_g=1, fat_g=1, source="apple_health")
    with TestingSession() as db:
        upsert_nutrition(db, apple, uid)
    add(auth_client)
    assert nutrition(uid).calories == 190        # Apple's total is replaced, not added to
    with TestingSession() as db:
        upsert_nutrition(db, apple, uid)
    assert nutrition(uid).calories == 190


def test_emptying_a_day_puts_apple_health_back(auth_client):
    uid = auth_client.test_user_id
    with TestingSession() as db:
        upsert_nutrition(db, NutritionDayCreate(date=DAY, calories=1900, protein_g=100, carbs_g=200, fat_g=60,
                                                micros={"folate_ug": 300}, source="apple_health"), uid)
    e = add(auth_client)
    assert len(auth_client.get(f"/api/diet/diary/{DAY}").json()["entries"]) == 1      # the kept copy isn't shown
    auth_client.delete(f"/api/diet/diary/{e['id']}")
    row = nutrition(uid)
    assert (row.calories, row.protein_g, row.micros, row.source) == (1900, 100, {"folate_ug": 300}, "apple_health")


def test_tracking_off_does_not_count_ticked_meals_twice(auth_client):
    uid = auth_client.test_user_id
    tick = {"eaten": [0], "items": [{"meal": 0, "food": "egg", "amount": 2, "role": "protein"}]}
    auth_client.put(f"/api/diet/log/{DAY}", json=tick)
    auth_client.put("/api/settings", json={"plan_tracking": False})
    add(auth_client)
    auth_client.put("/api/settings", json={"plan_tracking": True})
    add(auth_client)
    assert nutrition(uid).calories == 143 + 190 + 190


def test_an_old_day_keeps_its_ticked_meals(auth_client):
    uid, old = auth_client.test_user_id, DAY - timedelta(days=70)
    items = [{"meal": 0, "food": "egg", "amount": 2, "role": "protein"}]
    with TestingSession() as db:
        db.query(AppSettings).filter_by(user_id=uid).delete()
        db.add(AppSettings(user_id=uid, meal_log={str(old): {"eaten": [0], "items": items}}))
        db.commit()
    e = add(auth_client, date=str(old))
    auth_client.put(f"/api/diet/log/{DAY}", json={"eaten": [0], "items": items})      # this forgets the old day
    auth_client.put(f"/api/diet/diary/{e['id']}", json={"grams": 100})
    assert nutrition(uid, old).calories == 143 + 380


def test_vitamins_from_apple_health_and_foods_share_a_name():
    assert canonical_micros({"folate_ug": 300, "folate_mcg": 50, "iron_mg": 2, "zinc_mg": None}) == {"folate_mcg": 350, "iron_mg": 2}


def test_a_typed_total_is_kept_as_an_entry(auth_client):
    auth_client.post("/api/nutrition", json={"date": str(DAY), "calories": 1500, "protein_g": 90, "carbs_g": 150, "fat_g": 50})
    add(auth_client)
    day = auth_client.get(f"/api/diet/diary/{DAY}").json()
    assert [e["source"] for e in day["entries"]] == ["typed", "usda"]
    assert day["nutrition"]["calories"] == 1690
    assert day["entries"][0]["id"] == f"total-{auth_client.test_user_id}-{DAY}"      # the same on every device


def test_ticked_meals_and_entries_add_up(auth_client):
    uid = auth_client.test_user_id
    add(auth_client)
    tick = {"eaten": [0], "items": [{"meal": 0, "food": "egg", "amount": 2, "role": "protein"}]}
    auth_client.put(f"/api/diet/log/{DAY}", json=tick)
    assert nutrition(uid).calories == 190 + 143
    auth_client.put(f"/api/diet/log/{DAY}", json={"eaten": [], "items": []})
    assert nutrition(uid).calories == 190


def test_shared_case_with_the_phone():
    c = json.loads((Path(__file__).parent / "fixtures/diary_cases.json").read_text())
    t = diary.day_total(date.fromisoformat(c["day"]), c["ticked"],
                        [FoodEntry(grams=e["grams"], nutrients=e["nutrients"]) for e in c["entries"]], food_index([]))
    assert (t.calories, t.protein_g, t.carbs_g, t.fat_g) == (634.6, 20.8, 37.1, 16.5)
    assert t.micros["sugar_g"] == 12 and t.micros["calcium_mg"] == 299.515 and t.micros["fiber_g"] == 0


def test_bad_values_are_refused(auth_client):
    for bad in ({"nutrients": {"protein_g": 1}}, {"nutrients": {"kcal": -1}}, {"nutrients": {"kcal": 1, "gold_mg": 1}},
                {"grams": 0}, {"meal": "brunch"}, {"source": "typed"}, {"date": str(DAY + timedelta(days=5))}):
        assert auth_client.post("/api/diet/diary", json={**OATS, **bad}).status_code == 422, bad


def test_entries_are_private(client):
    _make_user("a@example.com")
    _make_user("b@example.com")
    sign_in(client, "a@example.com")
    e = add(client)
    sign_in(client, "b@example.com")
    assert client.get(f"/api/diet/diary/{DAY}").json()["entries"] == []
    assert client.get("/api/diet/recent").json() == []
    assert client.put(f"/api/diet/diary/{e['id']}", json={"grams": 1}).status_code == 404
    assert client.delete(f"/api/diet/diary/{e['id']}").status_code == 404


def test_recent_foods_come_once_newest_first(auth_client):
    add(auth_client)
    add(auth_client, name="Egg", source_id="1")
    add(auth_client, name="Lunch out", source="quick", source_id=None)
    add(auth_client, grams=80)
    assert [(f["name"], f["grams"]) for f in auth_client.get("/api/diet/recent").json()] == [("Oats", 80), ("Egg", 50)]


def synced(uuid, at, **change):
    row = {k: v for k, v in OATS.items()} | {"uuid": uuid, "created_at": at.isoformat(), "updated_at": at.isoformat(),
                                             "deleted": False}
    return row | change


def test_two_phones_adding_to_one_day_add_up(auth_client):
    uid, now = auth_client.test_user_id, datetime.utcnow()
    total = {"date": str(DAY), "calories": 190, "protein_g": 6.5, "carbs_g": 34, "fat_g": 3.3, "micros": {},
             "source": "manual"}
    for i, uuid in enumerate(("phone-a", "phone-b")):
        at = now + timedelta(seconds=i)
        r = auth_client.post("/api/sync/push", json={"tables": {
            "food_entry": [synced(uuid, at)], "nutrition_day": [{**total, "updated_at": at.isoformat()}]}})
        assert r.status_code == 200, r.text
    assert nutrition(uid).calories == 380
    pulled = auth_client.get("/api/sync/pull").json()["tables"]["food_entry"]
    assert {e["uuid"] for e in pulled} == {"phone-a", "phone-b"}


def test_ticks_from_a_phone_that_missed_the_food_still_add_up(auth_client):
    uid, now = auth_client.test_user_id, datetime.utcnow()
    add(auth_client)
    total = {"date": str(DAY), "calories": 143, "protein_g": 12, "carbs_g": 1, "fat_g": 10, "micros": {}, "source": "manual"}
    log = {str(DAY): {"eaten": [0], "items": [{"meal": 0, "food": "egg", "amount": 2, "role": "protein"}]}}
    for at in (now + timedelta(minutes=1), now + timedelta(minutes=2)):
        r = auth_client.post("/api/sync/push", json={"tables": {
            "nutrition_day": [{**total, "updated_at": at.isoformat()}],
            "settings": [{"meal_log": log, "updated_at": at.isoformat()}]}})
        assert r.status_code == 200, r.text
        assert nutrition(uid).calories == 143 + 190


def test_a_synced_delete_clears_the_day_but_not_a_later_typed_total(auth_client):
    uid, now = auth_client.test_user_id, datetime.utcnow()
    push = lambda row: auth_client.post("/api/sync/push", json={"tables": {"food_entry": [row]}})  # noqa: E731
    push(synced("x", now))
    assert nutrition(uid).calories == 190
    push(synced("x", now + timedelta(minutes=1), deleted=True))
    assert nutrition(uid) is None
    push(synced("y", now - timedelta(hours=1), deleted=True))
    auth_client.post("/api/nutrition", json={"date": str(DAY), "calories": 1500, "protein_g": 90, "carbs_g": 150, "fat_g": 50})
    push(synced("z", now - timedelta(hours=1), deleted=True))
    assert nutrition(uid).calories == 1500


def test_keys_match_the_food_files():
    root = Path(__file__).resolve().parents[2] / "frontend/public/foods"
    for f in root.glob("*.json"):
        assert set(json.loads(f.read_text(encoding="utf-8"))["keys"]) == FoodEntryIn.KEYS, f.name

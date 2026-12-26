"""The shared exercise library: the original core list, and how RepDB's
exercises (https://repdb.co) map onto this app's own terms.

Pure logic (no DB, no network) — app/cli/import_exercises.py does the writing.

RepDB's free licence allows use inside an app with a visible credit, but not
republishing the set as a dataset. This repo is public, so their data and
drawings are never committed; only this mapping (our own work) is.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from app.services.training.muscles import suggest_muscle_group

# The hand-picked core library (app/cli/seed.py) -> its RepDB drawing.
# Two jobs: these rows keep their name and history when the big library is
# imported, and the workout generator picks only from them (plus the user's
# own exercises) — it chooses alphabetically, so the full library would give
# odd programs. Names mirrored in frontend/src/local/api/coreExercises.js.
CORE_MEDIA: dict[str, str] = {
    "Barbell Bench Press": "bench-press",
    "Incline Barbell Press": "incline-bench-press",
    "Dumbbell Bench Press": "db-bench-press",
    "Incline Dumbbell Press": "incline-db-press",
    "Cable Fly": "cable-fly",
    "Dumbbell Fly": "db-fly",
    "Barbell Row": "barbell-row",
    "Pull-Up": "pull-up",
    "Lat Pulldown": "lat-pulldown",
    "Seated Cable Row": "seated-cable-row",
    "Dumbbell Row": "bent-over-db-row",
    "Deadlift": "deadlift",
    "T-Bar Row": "t-bar-row",
    "Overhead Press (Barbell)": "ohp",
    "Dumbbell Shoulder Press": "dumbbell-shoulder-press",
    "Lateral Raise": "lateral-raise",
    "Cable Lateral Raise": "cable-lateral-raise",
    "Face Pull": "face-pull",
    "Rear Delt Fly": "rear-delt-fly",
    "Barbell Curl": "barbell-curl",
    "Dumbbell Curl": "bicep-curl",
    "Hammer Curl": "hammer-curl",
    "Cable Curl": "cable-curl",
    "Incline Dumbbell Curl": "incline-db-curl",
    "Tricep Pushdown": "tricep-pushdown",
    "Overhead Tricep Extension": "cable-overhead-tricep-extension",
    "Close-Grip Bench Press": "close-grip-bench-press",
    "Skull Crusher": "skull-crusher",
    "Barbell Squat": "squat",
    "Leg Press": "leg-press",
    "Bulgarian Split Squat": "bulgarian-split-squat",
    "Leg Extension": "leg-extension",
    "Hack Squat": "hack-squat",
    "Romanian Deadlift": "romanian-deadlift",
    "Leg Curl (Lying)": "leg-curl",
    "Hip Thrust": "hip-thrust",
    "Cable Pull-Through": "cable-pull-through",
    "Standing Calf Raise": "standing-calf-raise",
    "Seated Calf Raise": "seated-calf-raise",
    "Plank": "plank",
    "Cable Crunch": "cable-crunch",
    "Hanging Leg Raise": "hanging-leg-raise",
}
CORE_EXERCISES = frozenset(CORE_MEDIA)

# Only these count towards ranks, weekly sets and the generator. Stretches,
# cardio and jumps get no muscle group, which keeps them out of all three.
LIFT_CATEGORIES = frozenset({"strength", "olympic"})
CATEGORIES = LIFT_CATEGORIES | {"stretching", "cardio", "plyometrics"}

# RepDB muscle -> (the app's display term, the app's muscle group or None).
_MUSCLES: dict[str, tuple[str, Optional[str]]] = {
    "pectoralis_major": ("chest", "Chest"),
    "serratus_anterior": ("chest", None),
    "latissimus_dorsi": ("back", "Back"),
    "rhomboids": ("back", "Back"),
    "trapezius": ("traps", "Back"),
    "erector_spinae": ("lower back", "Back"),
    "quadratus_lumborum": ("lower back", None),
    "anterior_deltoid": ("front delts", "Shoulders"),
    "lateral_deltoid": ("side delts", "Shoulders"),
    "posterior_deltoid": ("rear delts", "Shoulders"),
    "infraspinatus_teres_minor": ("rear delts", "Shoulders"),
    "supraspinatus": ("side delts", "Shoulders"),
    "biceps_brachii": ("biceps", "Biceps"),
    "brachialis": ("brachialis", "Biceps"),
    "triceps_brachii": ("triceps", "Triceps"),
    "forearms": ("forearms", None),
    "forearm_flexors": ("forearms", None),
    "forearm_extensors": ("forearms", None),
    "brachioradialis": ("forearms", None),
    "quadriceps": ("quads", "Quads"),
    "hamstrings": ("hamstrings", "Hamstrings"),
    "gluteus_maximus": ("glutes", "Glutes"),
    "gluteus_medius": ("glutes", "Glutes"),
    "abductors": ("glutes", "Glutes"),
    "adductors": ("adductors", "Adductors"),
    "gastrocnemius": ("calves", "Calves"),
    "soleus": ("calves", "Calves"),
    "tibialis_anterior": ("calves", None),
    "rectus_abdominis": ("core", "Abs"),
    "obliques": ("core", "Abs"),
    "transverse_abdominis": ("core", "Abs"),
    "hip_flexors": ("core", "Abs"),
}

# RepDB lists primary muscles alphabetically, not by importance (a squat reads
# "glutes, quads"), so "take the first" is wrong. When the name doesn't settle
# it, the first of these that the exercise trains wins.
_GROUP_PRIORITY = (
    "Chest", "Quads", "Back", "Shoulders", "Glutes", "Hamstrings",
    "Triceps", "Biceps", "Adductors", "Calves", "Abs",
)
_GROUP_TERM = {"Abs": "core"}
# Reviewed by hand: upstream's muscles disagree with this app's conventions
# (every deadlift counts as a Back lift — see muscles._NAME_RULES).
_GROUP_OVERRIDE = {"sumo-deadlift": "Back", "front-lever": "Back"}

_EQUIPMENT: dict[str, str] = {
    "barbell": "barbell", "ez_bar": "barbell", "trap_bar": "barbell",
    "dumbbell": "dumbbell", "kettlebell": "kettlebell",
    "cable": "cable", "lat_pulldown_machine": "cable", "seated_row_machine": "cable",
    "smith_machine": "smith",
    "resistance_band": "band", "loop_band": "band",
    # Things you use with your own bodyweight as the load.
    "pull_up_bar": "bodyweight", "dip_station": "bodyweight", "flat_bench": "bodyweight",
    "rings": "bodyweight", "suspension_trainer": "bodyweight", "bosu_ball": "bodyweight",
    "stability_ball": "bodyweight", "plyo_box": "bodyweight", "ab_wheel": "bodyweight",
    "glute_ham_developer": "bodyweight", "climbing_rope": "bodyweight", "jump_rope": "bodyweight",
    "leg_press": "machine", "leg_curl": "machine", "leg_extension": "machine",
    "hack_squat": "machine", "pec_deck": "machine",
    "treadmill": "machine", "air_bike": "machine", "elliptical": "machine", "rower": "machine",
    "ski_erg": "machine", "stair_climber": "machine", "stationary_bike": "machine",
}


def counts_for_rank(name: str, equipment: Optional[str], media_slug: Optional[str]) -> bool:
    """False for imported bodyweight and band moves: what gets logged is only
    the weight ADDED (or a band's guess), which says nothing next to a barbell
    benchmark — a squat holding 10 kg would drag the whole muscle's rank down.
    They still count as weekly sets. Twin: countsForRank in local/api/ranks.js."""
    imported = bool(media_slug) and name not in CORE_EXERCISES
    return not (imported and equipment in ("bodyweight", "band"))


@dataclass(frozen=True)
class LibraryExercise:
    media_slug: str
    name: str
    category: str
    primary_muscle: Optional[str]
    primary_muscle_group: Optional[str]
    secondary_muscles: list[str]
    equipment: str


def map_equipment(value: Optional[str]) -> str:
    if not value:
        return "bodyweight"
    if value.endswith("_machine"):
        return _EQUIPMENT.get(value, "machine")
    return _EQUIPMENT.get(value, "other")


def pick_muscle_group(name: str, primaries: list[str]) -> Optional[str]:
    """The one group an exercise counts for: what its name says, as long as
    RepDB agrees that muscle is a primary mover; else by _GROUP_PRIORITY."""
    groups = {_MUSCLES[m][1] for m in primaries} - {None}
    named = suggest_muscle_group(name)
    if named in groups:
        return named
    return next((g for g in _GROUP_PRIORITY if g in groups), None)


def map_exercise(raw: dict) -> LibraryExercise:
    """One RepDB record in this app's terms. Raises ValueError on anything
    unexpected, so a changed upstream format stops the import before it writes."""
    slug, name, category = raw.get("id"), (raw.get("name_en") or "").strip(), raw.get("category")
    if not slug or not name:
        raise ValueError(f"exercise without id or name: {slug!r}")
    if category not in CATEGORIES:
        raise ValueError(f"{slug}: unknown category {category!r}")
    primaries = raw.get("primary_muscles") or []
    secondaries = raw.get("secondary_muscles") or []
    unknown = [m for m in [*primaries, *secondaries] if m not in _MUSCLES]
    if unknown:
        raise ValueError(f"{slug}: unknown muscles {unknown}")

    group = _GROUP_OVERRIDE.get(slug) or pick_muscle_group(name, primaries)
    if group:
        primary = _GROUP_TERM.get(group, group.lower())
    else:
        primary = _MUSCLES[primaries[0]][0] if primaries else None
    others = [_MUSCLES[m][0] for m in [*primaries, *secondaries]
              if not (group and _MUSCLES[m][1] == group)]
    return LibraryExercise(
        media_slug=slug, name=name, category=category, primary_muscle=primary,
        primary_muscle_group=group if category in LIFT_CATEGORIES else None,
        secondary_muscles=[m for m in dict.fromkeys(others) if m != primary],
        equipment=map_equipment(raw.get("equipment")),
    )

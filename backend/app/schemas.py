"""
Pydantic v2 schemas for request/response validation.
We never return raw SQLAlchemy objects from API endpoints — always use these.
"""
import math
from datetime import date, datetime
from typing import ClassVar, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# ---------------------------------------------------------------------------
# Shared config: enable from_attributes so we can build schemas from ORM rows
# ---------------------------------------------------------------------------

class OrmBase(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------------------
# Exercise
# ---------------------------------------------------------------------------

class ExerciseBase(BaseModel):
    name: str
    primary_muscle: Optional[str] = None
    # Canonical taxonomy for Ranks/analytics; auto-tagged when omitted
    primary_muscle_group: Optional[str] = None
    secondary_muscles: list[str] = []
    equipment: Optional[str] = None
    notes: Optional[str] = None


class ExerciseCreate(ExerciseBase):
    is_custom: bool = True


class ExerciseUpdate(ExerciseBase):
    name: Optional[str] = None
    is_custom: Optional[bool] = None


class ExerciseOut(OrmBase, ExerciseBase):
    id: int
    # Stable cross-device identity. The local-first twin hands `id` a uuid, so
    # anything persisted against an exercise (e.g. settings.exercise_brands)
    # must key on this, not on the device-local integer id.
    uuid: str
    is_custom: bool
    # Set by the library import only, never by a client (see models.Exercise)
    media_slug: Optional[str] = None
    category: Optional[str] = None


# ---------------------------------------------------------------------------
# Routine
# ---------------------------------------------------------------------------

class RoutineExerciseBase(BaseModel):
    exercise_id: int
    position: int
    target_sets: int = 3
    target_rep_low: int = 8
    target_rep_high: int = 12
    # None = the person's own default rest (settings.default_rest_seconds)
    rest_seconds: Optional[int] = Field(default=None, ge=0, le=3600)
    target_rir: Optional[int] = None
    planned_sets: Optional[list[dict]] = None


class RoutineExerciseCreate(RoutineExerciseBase):
    pass


class RoutineExerciseOut(OrmBase, RoutineExerciseBase):
    id: int
    exercise: ExerciseOut


class SplitCreate(BaseModel):
    # Optional when `template` is given — the template supplies its own name.
    name: Optional[str] = None
    # Optional key from split_templates.SPLIT_TEMPLATES — builds the days and
    # their exercises in one go. Omit for an empty split.
    template: Optional[str] = None


class SplitUpdate(BaseModel):
    name: Optional[str] = None
    position: Optional[int] = None


class SplitOut(OrmBase):
    id: int
    name: str
    position: int
    created_at: datetime
    routine_count: int = 0


class RoutineBase(BaseModel):
    name: str
    split_id: Optional[int] = None
    notes: Optional[str] = None


class RoutineCreate(RoutineBase):
    exercises: list[RoutineExerciseCreate] = []


class RoutineUpdate(BaseModel):
    name: Optional[str] = None
    split_id: Optional[int] = None
    notes: Optional[str] = None
    exercises: Optional[list[RoutineExerciseCreate]] = None


class RoutineOut(OrmBase, RoutineBase):
    id: int
    source: str = "manual"        # 'manual' | 'generated'
    created_at: datetime
    exercises: list[RoutineExerciseOut] = []


# ---------------------------------------------------------------------------
# Next-session (routine) notes
# ---------------------------------------------------------------------------

class RoutineNoteCreate(BaseModel):
    text: str
    created_in_session_id: Optional[int] = None


class RoutineNoteUpdate(BaseModel):
    text: Optional[str] = None
    archived: Optional[bool] = None


class RoutineNoteOut(OrmBase):
    id: int
    routine_id: int
    text: str
    created_at: datetime
    created_in_session_id: Optional[int] = None
    surfaced_in_session_id: Optional[int] = None
    archived_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Session (workout)
# ---------------------------------------------------------------------------

class SetBase(BaseModel):
    set_number: int
    weight_kg: float = 0.0
    reps: int = 0
    rpe: Optional[float] = None
    rir: Optional[int] = None
    is_warmup: bool = False
    is_completed: bool = False


class SetCreate(SetBase):
    pass


class SetUpdate(BaseModel):
    weight_kg: Optional[float] = None
    reps: Optional[int] = None
    rpe: Optional[float] = None
    rir: Optional[int] = None
    is_warmup: Optional[bool] = None
    is_completed: Optional[bool] = None
    completed_at: Optional[datetime] = None


class SetOut(OrmBase, SetBase):
    id: int
    session_exercise_id: int
    completed_at: Optional[datetime] = None


class SessionExerciseBase(BaseModel):
    exercise_id: int
    position: int


class SessionExerciseOrder(BaseModel):
    """Every exercise slot of the workout (its id, not the exercise's), in the new order."""
    order: list[int]


class SessionExerciseCreate(SessionExerciseBase):
    sets: list[SetCreate] = []


class SessionExerciseOut(OrmBase, SessionExerciseBase):
    id: int
    session_id: int
    exercise: ExerciseOut
    sets: list[SetOut] = []


class SessionCreate(BaseModel):
    name: str
    routine_id: Optional[int] = None
    notes: Optional[str] = None


class SessionUpdate(BaseModel):
    name: Optional[str] = None
    ended_at: Optional[datetime] = None
    notes: Optional[str] = None


class SessionOut(OrmBase):
    id: int
    name: str
    routine_id: Optional[int] = None
    started_at: datetime
    ended_at: Optional[datetime] = None
    notes: Optional[str] = None
    exercises: list[SessionExerciseOut] = []
    # Next-session notes surfaced at the start of this session (from the routine).
    next_session_notes: list[RoutineNoteOut] = []


class SessionSummary(OrmBase):
    """Lightweight session for history list (no nested exercises)."""
    id: int
    name: str
    routine_id: Optional[int] = None
    started_at: datetime
    ended_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Health & nutrition
# ---------------------------------------------------------------------------

class WeightLogCreate(BaseModel):
    date: date
    weight_kg: float
    source: str = "manual"


class WeightLogOut(OrmBase):
    id: int
    date: date
    weight_kg: float
    source: str


class WeightEstimateOut(BaseModel):
    """Weight to prefill for a date: a real reading, or an interpolated
    estimate from surrounding weigh-ins (estimated=True). weight_kg is null
    when there is no weight data to estimate from at all."""
    date: date
    weight_kg: Optional[float] = None
    estimated: bool = False
    method: Optional[str] = None   # interpolated | carried_forward | carried_back
    source: Optional[str] = None


class StepsLogCreate(BaseModel):
    date: date
    steps: int
    source: str = "manual"


class StepsLogOut(OrmBase):
    id: int
    date: date
    steps: int
    source: str


class SleepLogCreate(BaseModel):
    date: date
    asleep_minutes: int
    in_bed_minutes: int
    deep_minutes: Optional[int] = None
    rem_minutes: Optional[int] = None
    core_minutes: Optional[int] = None
    source: str = "manual"


class SleepLogOut(OrmBase):
    id: int
    date: date
    asleep_minutes: int
    in_bed_minutes: int
    deep_minutes: Optional[int] = None
    rem_minutes: Optional[int] = None
    core_minutes: Optional[int] = None
    source: str


class HealthMetricFreshness(BaseModel):
    """How current one health metric is. `last_date` counts real readings
    only — an interpolated or demo row must never make data look fresh."""
    last_date: Optional[date] = None
    days_stale: Optional[int] = None


class HealthSyncStatusOut(BaseModel):
    """
    Per-metric freshness, so the UI can say something specific ("steps are 3
    days old") instead of a single opaque "synced/not synced". Drives the
    stale-data banner and the Settings sync card.
    """
    last_ingest: Optional[datetime] = None
    stalest_days: Optional[int] = None
    has_any_data: bool = False
    weight: HealthMetricFreshness = HealthMetricFreshness()
    steps: HealthMetricFreshness = HealthMetricFreshness()
    sleep: HealthMetricFreshness = HealthMetricFreshness()
    nutrition: HealthMetricFreshness = HealthMetricFreshness()


class NutritionDayCreate(BaseModel):
    date: date
    calories: float
    # None = unknown (a food logged with calories only), which is not zero
    protein_g: Optional[float] = None
    carbs_g: Optional[float] = None
    fat_g: Optional[float] = None
    # Optional micronutrients; omitting it on a manual macro correction
    # preserves whatever micros Apple Health already synced for that day
    micros: Optional[dict] = None
    source: str = "manual"


class NutritionDayOut(OrmBase):
    id: int
    date: date
    calories: float
    protein_g: Optional[float] = None
    carbs_g: Optional[float] = None
    fat_g: Optional[float] = None
    micros: Optional[dict] = None
    source: str


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# Diet planner (settings.diet_plan) — see services/diet/meal_plan.py.
# Twin of these checks: frontend/src/local/settingsRules.js dietPlanError.
# ---------------------------------------------------------------------------

class DietPlanItem(BaseModel):
    meal: int = Field(ge=0, le=5)
    food: str = Field(min_length=1, max_length=40)
    amount: float = Field(gt=0, le=5000)
    role: Literal["protein", "carb", "veg", "fruit", "dairy", "fat"]

    # Whether the food exists (built-in library or this user's custom foods) is
    # checked on the merged settings row in routers/settings.py.


class DietLogItem(DietPlanItem):
    extra: bool = False   # off-plan food, not from the day's template


class CustomFood(BaseModel):
    key: str = Field(pattern=r"^c_[a-z0-9]{4,20}$")
    name: str = Field(min_length=1, max_length=40)
    group: Literal["protein", "carb", "veg", "fruit", "dairy", "fat"]
    unit: Optional[Literal["piece", "slice", "tbsp"]] = None
    unit_g: Optional[float] = Field(None, gt=0, le=1000)
    tags: list[Literal["meat", "pork", "fish", "dairy", "egg", "gluten", "nuts", "soy"]] = Field(default_factory=list)
    # per 100 g
    kcal: float = Field(ge=0, le=900)
    protein_g: float = Field(ge=0, le=100)
    carbs_g: float = Field(ge=0, le=100)
    fat_g: float = Field(ge=0, le=100)
    fiber_g: float = Field(0, ge=0, le=100)

    @model_validator(mode="after")
    def _unit_needs_grams(self):
        if self.unit and not self.unit_g:
            raise ValueError("a unit needs its weight in grams")
        return self


class SavedMealItem(BaseModel):
    food: str = Field(min_length=1, max_length=40)
    amount: float = Field(gt=0, le=5000)
    role: Literal["protein", "carb", "veg", "fruit", "dairy", "fat"]


class SavedMeal(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=40)
    items: list[SavedMealItem] = Field(min_length=1, max_length=20)


class FoodPrice(BaseModel):
    price: float = Field(ge=0, le=100000)
    per: Literal["kg", "l", "unit"]


DietaryPref = Literal["vegetarian", "vegan", "pescatarian", "lactose_free", "gluten_free", "no_pork", "nut_allergy"]


class DietLogIn(BaseModel):
    template_id: Optional[str] = Field(None, max_length=40)
    eaten: list[int] = Field(default_factory=list, max_length=6)
    items: list[DietLogItem] = Field(default_factory=list, max_length=120)


class DietLogOut(BaseModel):
    date: date
    template_id: Optional[str] = None
    eaten: list[int] = Field(default_factory=list)
    items: list[DietLogItem] = Field(default_factory=list)
    tracking: bool = True     # false ⇒ ticks are kept but not written to nutrition


def _nutrient_values(v: dict[str, float]) -> dict[str, float]:
    if set(v) - FoodEntryIn.KEYS:
        raise ValueError("unknown nutrient")
    if any(not math.isfinite(x) or x < 0 or x > 1_000_000 for x in v.values()):
        raise ValueError("nutrients must be positive numbers")
    if "kcal" not in v:
        raise ValueError("calories are needed")
    return v


class FoodEntryIn(BaseModel):
    KEYS: ClassVar[frozenset[str]] = frozenset((
        "kcal protein_g carbs_g fat_g fiber_g sugar_g sat_fat_g sodium_mg potassium_mg calcium_mg iron_mg "
        "magnesium_mg zinc_mg phosphorus_mg copper_mg manganese_mg vitamin_c_mg thiamin_mg riboflavin_mg niacin_mg "
        "vitamin_b6_mg vitamin_a_mcg folate_mcg vitamin_b12_mcg vitamin_d_mcg vitamin_e_mg vitamin_k_mcg "
        "pantothenic_mg choline_mg selenium_mcg iodine_mcg"
    ).split())

    date: date
    meal: Literal["breakfast", "lunch", "dinner", "snack"]
    name: str = Field(min_length=1, max_length=200)
    grams: float = Field(gt=0, le=5000)
    source: Literal["library", "custom", "usda", "bls", "taco", "off", "quick"]
    source_id: Optional[str] = Field(None, max_length=64)
    nutrients: dict[str, float]     # per 100 g; a missing key = unknown

    _nutrients = field_validator("nutrients")(_nutrient_values)


class FoodEntryPatch(BaseModel):
    meal: Optional[Literal["breakfast", "lunch", "dinner", "snack"]] = None
    grams: Optional[float] = Field(None, gt=0, le=5000)


class FoodEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str = Field(validation_alias="uuid")
    date: date
    meal: str
    name: str
    grams: float
    source: str
    source_id: Optional[str] = None
    nutrients: dict[str, float]


class DiaryOut(BaseModel):
    date: date
    entries: list[FoodEntryOut]
    # The day's totals wherever they came from: the diary, Apple Health or typed
    nutrition: Optional[NutritionDayOut] = None


class DietTemplate(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=40)
    weekdays: list[int] = Field(default_factory=list, max_length=7)
    style: Literal["normal", "high_carb", "low_carb"] = "normal"
    protein_pref: Literal["any", "meat", "fish", "plant"] = "any"
    items: list[DietPlanItem] = Field(default_factory=list, max_length=80)

    @field_validator("weekdays")
    @classmethod
    def _weekdays(cls, v: list[int]) -> list[int]:
        if any(d < 0 or d > 6 for d in v) or len(set(v)) != len(v):
            raise ValueError("weekdays must be distinct numbers 0-6")
        return v


class DietPlan(BaseModel):
    # none = just the targets (today's Diet page) · preset = generated · own = built by hand
    mode: Literal["none", "preset", "own"] = "none"
    meals_per_day: int = Field(3, ge=2, le=6)
    # One entry per meal; null = the default name for that position
    meal_names: list[Optional[str]] = Field(default_factory=list, max_length=6)
    # The calorie target the items were sized for; when the adaptive target
    # moves away from it, the app re-sizes carbs (meal_plan.resize_carbs).
    based_on_kcal: Optional[int] = None
    templates: list[DietTemplate] = Field(default_factory=list, max_length=7)

    @field_validator("meal_names")
    @classmethod
    def _names(cls, v):
        if any(n is not None and len(n) > 30 for n in v):
            raise ValueError("meal names are at most 30 characters")
        return v

    @model_validator(mode="after")
    def _items_fit_meals(self):
        for t in self.templates:
            if any(it.meal >= self.meals_per_day for it in t.items):
                raise ValueError("an item points at a meal past meals_per_day")
        return self


class DietGenerateIn(BaseModel):
    meals_per_day: int = Field(3, ge=2, le=6)
    style: Literal["normal", "high_carb", "low_carb"] = "normal"
    protein_pref: Literal["any", "meat", "fish", "plant"] = "any"


class NutrientGap(BaseModel):
    nutrient: str
    pct: int
    suggest: Optional[str] = None


class DietGenerateOut(BaseModel):
    items: list[DietPlanItem]
    gaps: list[NutrientGap]


class AppSettingsUpdate(BaseModel):
    # Never below 1,600 kcal, on any save (MIN_CALORIES in starting_target.py)
    calorie_target: Optional[int] = Field(None, ge=1600)
    # Protein ratio, g per kg of trend weight (0.1 steps)
    protein_g_per_kg: Optional[float] = Field(None, ge=1.8, le=2.2)
    # Legacy (older app versions): grams, converted to protein_g_per_kg on save
    protein_target_g: Optional[int] = Field(None, ge=0, le=600)
    fat_max_g: Optional[int] = None
    unit_system: Optional[str] = None
    sex: Optional[str] = None
    rank_config: Optional[dict] = None
    # Profile / onboarding
    age: Optional[int] = None
    height_cm: Optional[float] = Field(None, ge=100, le=250)
    onboarded: Optional[bool] = None
    # Intro answers. Cross-field rules (below −0.5 kg/week or 7 days need
    # "3plus") are checked in routers/settings.py on the merged row.
    intro_reason: Optional[Literal["lose_fat", "build_muscle", "get_stronger", "get_healthier", "exploring"]] = None
    training_experience: Optional[Literal["new", "lt1", "1to3", "3plus"]] = None
    training_days_per_week: Optional[int] = Field(None, ge=0, le=7)
    tour_seen: Optional[bool] = None
    # Interface language (NULL/unset = English)
    language: Optional[Literal["en", "pt-BR", "de"]] = None
    # Areas switched on (NULL/unset = all three); at least one stays on
    enabled_areas: Optional[list[Literal["health", "training", "diet"]]] = Field(None, min_length=1, max_length=3)
    # Adaptive calorie engine — goal is the signed slider in % of bodyweight
    # per week (0.25 steps): − cut · 0 maintain · + bulk
    goal_pct_per_week: Optional[float] = Field(None, ge=-1.0, le=1.0)
    # Legacy (older app versions): kg/week, converted to goal_pct_per_week on save
    goal_kg_per_week: Optional[float] = Field(None, ge=-1.0, le=0.5)
    adapt_step_kcal: Optional[int] = None
    adapt_tolerance_kg: Optional[float] = None
    calorie_floor: Optional[int] = Field(None, ge=1600)
    calorie_ceiling: Optional[int] = None
    # Training
    volume_targets: Optional[dict] = None
    exercise_brands: Optional[dict] = None
    streak_rest_gap: Optional[int] = None
    default_rest_seconds: Optional[int] = None
    goal_rate_kg_per_week: Optional[float] = None
    # Diet planner (null = never answered "follow a diet?")
    diet_plan: Optional[DietPlan] = None
    custom_foods: Optional[list[CustomFood]] = Field(None, max_length=200)
    saved_meals: Optional[list[SavedMeal]] = Field(None, max_length=50)
    food_prices: Optional[dict[str, FoodPrice]] = Field(None, max_length=400)
    currency: Optional[Literal["GBP", "EUR", "BRL", "USD"]] = None
    dietary_prefs: Optional[list[DietaryPref]] = Field(None, max_length=7)
    disliked_foods: Optional[list[str]] = Field(None, max_length=100)
    plan_tracking: Optional[bool] = None

    @field_validator("enabled_areas")
    @classmethod
    def _areas_once(cls, v):
        if v is not None and len(set(v)) != len(v):
            raise ValueError("enabled_areas lists an area twice")
        return v

    @field_validator("goal_pct_per_week")
    @classmethod
    def _pct_step(cls, v):
        if v is not None and abs(v / 0.25 - round(v / 0.25)) > 1e-6:
            raise ValueError("goal_pct_per_week moves in steps of 0.25")
        return v

    @field_validator("protein_g_per_kg")
    @classmethod
    def _protein_step(cls, v):
        if v is not None and abs(v / 0.1 - round(v / 0.1)) > 1e-6:
            raise ValueError("protein_g_per_kg moves in steps of 0.1")
        return v


class AppSettingsOut(OrmBase):
    id: int
    calorie_target: int
    # Derived: round(protein_g_per_kg × trend weight) — see effective_targets
    protein_target_g: int
    protein_g_per_kg: float = 2.0
    fat_max_g: int
    unit_system: str
    sex: str = "male"
    rank_config: Optional[dict] = None
    health_last_ingest: Optional[datetime] = None
    # Profile / onboarding
    age: int = 19
    height_cm: Optional[float] = None
    onboarded: bool = False
    intro_reason: Optional[str] = None
    training_experience: Optional[str] = None
    training_days_per_week: Optional[int] = None
    tour_seen: Optional[bool] = None
    language: Optional[str] = None
    enabled_areas: Optional[list] = None
    diet_plan: Optional[dict] = None
    custom_foods: Optional[list] = None
    saved_meals: Optional[list] = None
    food_prices: Optional[dict] = None
    currency: Optional[str] = None
    dietary_prefs: Optional[list] = None
    disliked_foods: Optional[list] = None
    plan_tracking: Optional[bool] = None
    # Adaptive calorie engine (goal is signed: − cut · 0 maintain · + bulk)
    goal_pct_per_week: float = -0.5
    # Derived: goal_pct_per_week / 100 × trend weight (0 with no weigh-in)
    goal_kg_per_week: float = -0.5
    weight_trend_kg: Optional[float] = None
    adapt_step_kcal: int = 100
    adapt_tolerance_kg: float = 0.15
    calorie_floor: int = 1800
    calorie_ceiling: Optional[int] = None
    last_adapted_week: Optional[date] = None
    # Training
    volume_targets: Optional[dict] = None
    exercise_brands: Optional[dict] = None
    streak_rest_gap: int = 1
    default_rest_seconds: int = 120
    # Legacy (retired, unused)
    goal_rate_kg_per_week: float = -0.25
    expenditure_kcal: Optional[float] = None
    calorie_target_set_at: Optional[date] = None


# ---------------------------------------------------------------------------
# Training streak
# ---------------------------------------------------------------------------

class StreakOut(BaseModel):
    current: int = 0
    longest: int = 0
    last_workout_date: Optional[date] = None
    rest_gap: int = 1
    alive: bool = False
    at_risk: bool = False


# ---------------------------------------------------------------------------
# Workout generator
# ---------------------------------------------------------------------------

class GeneratorRequest(BaseModel):
    priority_muscles: list[str] = []      # ranked: order is the priority order
    days_per_week: int = Field(ge=1, le=7)
    split_type: str                       # 'full_body' | 'upper_lower' | 'ppl' | 'bro'


# ---------------------------------------------------------------------------
# Diet — activities, adaptive energy, micronutrients
# ---------------------------------------------------------------------------

class ActivityCreate(BaseModel):
    date: date
    type: str
    duration_min: int = Field(gt=0, le=600)
    notes: Optional[str] = None


class ActivityOut(BaseModel):
    id: int
    date: date
    type: str
    duration_min: int
    notes: Optional[str] = None
    calories_est: Optional[int] = None   # computed (METs × duration × weight)


class NutrientStatus(BaseModel):
    name: str
    label: str
    category: str        # 'vitamin' | 'mineral'
    amount: float
    unit: str
    rda: float
    pct: int
    status: str          # 'low' | 'slightly_low' | 'meets' | 'above'


class EnergySummary(BaseModel):
    # ---- the adaptive target + macros ----
    calorie_target: int
    goal_pct_per_week: float
    goal_kg_per_week: float                       # derived from the % and the trend weight
    protein_g_per_kg: float
    protein_target_g: int                         # derived from the g/kg and the trend weight
    fat_target_g: int
    carb_target_g: Optional[int] = None
    # ---- adaptive context (all from the weekly trend) ----
    adaptive_ready: bool                          # has it adapted at least once?
    weekly_change_kg: Optional[float] = None      # last completed wk − prior wk
    last_adapted: Optional[date] = None
    next_adapt: Optional[date] = None             # next Monday it can move
    entries_last_week: Optional[int] = None
    floor: int
    ceiling: Optional[int] = None
    weight_trend_kg: Optional[float] = None       # latest weekly average
    # ---- intake context ----
    avg_intake_7d: Optional[int] = None
    avg_intake_14d: Optional[int] = None
    note: Optional[str] = None                    # hold reason / gathering data


class DietOut(BaseModel):
    energy: EnergySummary
    diet_plan: Optional[dict] = None   # settings.diet_plan (null = not answered yet)
    fat_min_g: int                     # lowest fat target a save accepts
    nutrients: list[NutrientStatus]
    nutrient_days: int          # how many days the micro average covers
    activities: list[ActivityOut]


# ---------------------------------------------------------------------------
# Stats / PRs
# ---------------------------------------------------------------------------

class PRRecord(BaseModel):
    exercise_id: int
    exercise_name: str
    heaviest_weight_kg: float
    best_estimated_1rm: float
    best_set_volume: float  # weight × reps for one set


class PRHit(BaseModel):
    """A PR achieved during a specific session."""
    exercise_id: int
    exercise_name: str
    kind: str           # 'heaviest' | 'best_1rm' | 'best_volume'
    value: float
    previous_best: Optional[float] = None  # None if this is the first ever record


class SessionSummaryStats(BaseModel):
    """Computed summary shown when a workout is finished."""
    session_id: int
    duration_minutes: Optional[int] = None
    total_volume_kg: float
    completed_sets: int
    prs_hit: list[PRHit] = []


class SessionExerciseRank(BaseModel):
    """One exercise's rank now, and what this workout added to it."""
    exercise_id: int
    exercise_name: str
    trained: bool                       # at least one set ticked, warm-ups included
    ranked: bool
    # bodyweight | band | added_weight | no_muscle_group | no_bodyweight | no_sets
    reason: Optional[str] = None
    tier: Optional[str] = None
    division: Optional[str] = None
    lp: Optional[int] = None
    color: str
    first_rank: bool                    # ranked for the first time ⇒ lp_gained is null
    lp_gained: Optional[int] = None
    new_best: bool
    percent_of_best: Optional[int] = None


class SessionRanksOut(BaseModel):
    lp_gained: int                      # sum over the exercises
    exercises: list[SessionExerciseRank] = []


# ---------------------------------------------------------------------------
# Dashboard (Phase 2) — one payload for the whole home screen
# ---------------------------------------------------------------------------

class WeightPoint(BaseModel):
    date: date
    weight_kg: float
    estimated: bool = False   # interpolated fill for an untracked day


class MovingAvgPoint(BaseModel):
    date: date
    avg_kg: float


class DashboardWeight(BaseModel):
    series: list[WeightPoint] = []
    moving_avg_7d: list[MovingAvgPoint] = []


class StepsPoint(BaseModel):
    date: date
    steps: int


class SleepPoint(BaseModel):
    date: date
    asleep_hours: float


class NutritionToday(BaseModel):
    """Today's intake; `logged` is False when nothing was recorded yet."""
    date: date
    logged: bool
    calories: float = 0.0
    # None = something was logged, but this isn't known
    protein_g: Optional[float] = 0.0
    carbs_g: Optional[float] = 0.0
    fat_g: Optional[float] = 0.0
    micros: dict = {}


class DashboardTargets(BaseModel):
    calorie_target: int
    protein_target_g: int
    fat_max_g: int
    unit_system: str


class RecentPR(PRHit):
    """A PR hit, annotated with the session date it happened on."""
    date: date


class DashboardTraining(BaseModel):
    week_volume_kg: float = 0.0
    sessions_this_week: int = 0
    recent_prs: list[RecentPR] = []


class DashboardOut(BaseModel):
    weight: DashboardWeight
    steps: list[StepsPoint] = []
    sleep: list[SleepPoint] = []
    nutrition_today: NutritionToday
    targets: DashboardTargets
    training: DashboardTraining
    streak: StreakOut = StreakOut()


# ---------------------------------------------------------------------------
# Trackers (Phase 6)
# ---------------------------------------------------------------------------

TRACKER_KINDS = ("habit", "scale", "number", "text")


class TrackerCreate(BaseModel):
    name: str
    kind: str  # validated in the router against TRACKER_KINDS
    unit: Optional[str] = None


class TrackerUpdate(BaseModel):
    name: Optional[str] = None
    unit: Optional[str] = None
    position: Optional[int] = None
    is_archived: Optional[bool] = None


class TrackerLogValue(BaseModel):
    """Today's (or any day's) entry for a tracker."""
    date: date
    value_num: Optional[float] = None
    value_text: Optional[str] = None


class TrackerOut(OrmBase):
    id: int
    name: str
    kind: str
    unit: Optional[str] = None
    position: int
    is_archived: bool
    # Enriched by the list endpoint for the daily check-in:
    today: Optional[TrackerLogValue] = None
    streak: Optional[int] = None  # habits only


class TrackerLogOut(OrmBase):
    date: date
    value_num: Optional[float] = None
    value_text: Optional[str] = None


# ---------------------------------------------------------------------------
# Insights (Phase 7)
# ---------------------------------------------------------------------------

class HabitWeek(BaseModel):
    name: str
    done: int
    days: int


class ScaleWeek(BaseModel):
    name: str
    avg: Optional[float] = None


class WeekMetrics(BaseModel):
    date_from: date
    date_to: date
    volume_kg: float = 0.0
    sessions: int = 0
    steps_avg: Optional[int] = None
    sleep_avg_h: Optional[float] = None
    calories_avg: Optional[int] = None
    protein_avg_g: Optional[int] = None
    # Last reading minus first reading inside the window (needs ≥2 readings)
    weight_change_kg: Optional[float] = None
    scales: list[ScaleWeek] = []
    habits: list[HabitWeek] = []


class WeeklyReviewOut(BaseModel):
    current: WeekMetrics
    previous: WeekMetrics


class CorrelationPoint(BaseModel):
    date: date
    a: float
    b: float


class CorrelationPair(BaseModel):
    label_a: str
    label_b: str
    r: float
    n: int
    points: list[CorrelationPoint] = []


class TrainingSplit(BaseModel):
    """Average of a scale tracker on training days vs rest days."""
    name: str
    with_avg: float
    without_avg: float
    n_with: int
    n_without: int


class CorrelationsOut(BaseModel):
    window_days: int
    pairs: list[CorrelationPair] = []
    training_splits: list[TrainingSplit] = []


# ---------------------------------------------------------------------------
# Calendar + day detail (Phase 4) — desktop right rail
# ---------------------------------------------------------------------------

class CalendarDay(BaseModel):
    """Markers for one day that has any data. Days without data are omitted."""
    date: date
    sessions: int = 0
    steps: Optional[int] = None
    has_weight: bool = False
    has_sleep: bool = False
    has_nutrition: bool = False
    trackers: int = 0  # tracker entries logged that day
    plan_items: int = 0  # planned items that day


class MonthCalendarOut(BaseModel):
    year: int
    month: int
    days: list[CalendarDay] = []


class DaySession(BaseModel):
    """One workout on the selected day, summarized via Phase 1 stats."""
    id: int
    name: str
    duration_minutes: Optional[int] = None
    total_volume_kg: float
    completed_sets: int


class DayTracker(BaseModel):
    """A tracker entry shown in the day-detail panel."""
    name: str
    kind: str
    unit: Optional[str] = None
    value_num: Optional[float] = None
    value_text: Optional[str] = None


# ---------------------------------------------------------------------------
# Plan items (Phase 8)
# ---------------------------------------------------------------------------

PLAN_CATEGORIES = ("workout", "study", "task", "meal", "other")


class PlanItemBase(BaseModel):
    title: str
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    category: str = "task"
    notes: Optional[str] = None


class PlanItemCreate(PlanItemBase):
    source: str = "manual"


class PlanItemUpdate(BaseModel):
    title: Optional[str] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    category: Optional[str] = None
    notes: Optional[str] = None
    is_done: Optional[bool] = None
    position: Optional[int] = None


class PlanItemOut(OrmBase):
    id: int
    date: date
    title: str
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    category: str
    notes: Optional[str] = None
    is_done: bool
    position: int
    source: str


class DayDetailOut(BaseModel):
    date: date
    sessions: list[DaySession] = []
    weight_kg: Optional[float] = None
    weight_estimated: bool = False   # weight_kg is an interpolated estimate
    steps: Optional[int] = None
    sleep: Optional[SleepLogOut] = None
    nutrition: Optional[NutritionDayOut] = None
    trackers: list[DayTracker] = []
    plan: list[PlanItemOut] = []


# ---------------------------------------------------------------------------
# Sync (Phase 9) — device-to-device pull/push
# ---------------------------------------------------------------------------

class SyncTableInfo(BaseModel):
    rows: int
    last_updated: Optional[datetime] = None


class SyncManifestOut(BaseModel):
    """Cheap 'anything new since my last sync?' check."""
    server_time: datetime
    tables: dict[str, SyncTableInfo]


class SyncPullOut(BaseModel):
    server_time: datetime
    since: Optional[datetime] = None
    # table name -> payload rows (uuid-keyed entities / date-keyed health)
    tables: dict[str, list[dict]]


class SyncPushIn(BaseModel):
    tables: dict[str, list[dict]]


class SyncPushOut(BaseModel):
    status: str = "ok"
    server_time: datetime
    # table -> {received, inserted, updated, skipped_older, ...}
    counts: dict[str, dict[str, int]]
    warnings: list[str] = []
    # Rows not stored: {table, key, reason: 'missing_parent' | 'refused', parent?}.
    # The device keeps them and sends them again.
    rejected: list[dict] = []
    # {table: {uuid the device sent: uuid of the row it was merged into}}
    renamed: dict[str, dict[str, str]] = {}


# ---------------------------------------------------------------------------
# Auth (Phase 1-2 friends beta)
# ---------------------------------------------------------------------------

class JoinRequest(BaseModel):
    # Email and password aren't here: the caller is already signed in with
    # Supabase, and the email comes from their verified access token.
    code: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=200)


class JoinOut(BaseModel):
    """The account's status after joining: 'pending' for a new account, or
    the existing account's status when this login was already linked."""
    status: str


class UpdateMeRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class UserMeOut(OrmBase):
    id: int
    email: str
    name: str
    role: str
    status: str          # 'pending' | 'active' | 'disabled'
    ingest_token: str


# ---------------------------------------------------------------------------
# Admin (Phase 1-2 friends beta) — user management only, no per-user data
# drill-down.
# ---------------------------------------------------------------------------

class AdminUserOut(OrmBase):
    id: int
    email: str
    name: str
    role: str
    status: str
    created_at: datetime
    last_login_at: Optional[datetime] = None
    login_linked: bool = False   # has signed in through Supabase yet


class UserStatusUpdate(BaseModel):
    # Only values the auth layer understands — a typo would otherwise be
    # stored and silently lock the person out (require_auth treats anything
    # but 'active' as disabled).
    status: Optional[Literal["active", "disabled"]] = None
    role: Optional[Literal["admin", "user"]] = None


class ResetLinkOut(BaseModel):
    email: str
    action_link: str


class InviteCodeCreate(BaseModel):
    label: Optional[str] = Field(default=None, max_length=60)   # e.g. "gym friends"
    max_uses: Optional[int] = Field(default=None, ge=1)          # None = unlimited


class InviteCodeUpdate(BaseModel):
    active: bool


class InviteCodeOut(OrmBase):
    id: int
    code: str
    label: Optional[str] = None
    active: bool
    max_uses: Optional[int] = None
    uses: int
    created_at: datetime


# ---------------------------------------------------------------------------
# Push notifications (rest-over alerts) — see services/push.py
# ---------------------------------------------------------------------------

class PushConfigOut(BaseModel):
    enabled: bool
    vapid_public_key: str = ""      # the browser needs it to subscribe


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=1, max_length=255)
    auth: str = Field(min_length=1, max_length=255)


class PushSubscriptionIn(BaseModel):
    """The browser's PushSubscription.toJSON(), as-is."""
    endpoint: str = Field(min_length=1, max_length=2000)
    keys: PushKeys

    @field_validator("endpoint")
    @classmethod
    def _https_only(cls, v: str) -> str:
        # Push services are always https; anything else would make the server
        # POST to an arbitrary address on our behalf.
        if not v.startswith("https://"):
            raise ValueError("endpoint must be https")
        return v


class PushUnsubscribeIn(BaseModel):
    endpoint: str = Field(min_length=1, max_length=2000)


class RestAlertIn(BaseModel):
    seconds: int = Field(ge=1, le=3600)
    # Already in the user's language — the server doesn't know it.
    title: str = Field(default="Rest over", max_length=120)
    body: str = Field(default="", max_length=240)


class RestAlertOut(BaseModel):
    scheduled: bool
    ends_at: Optional[datetime] = None

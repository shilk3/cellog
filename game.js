/* CELLOG — Excel Esports Manager
 * Single-file game engine: state, daily simulation, season/league structure,
 * matches, shop, UI rendering.
 */

const APP_VERSION = "5.29.21";
// One save slot per game length. The Full game keeps the original key, so
// a career from before game lengths carries on as the Full game.
const SAVE_KEY = "cellgrind_save_v1";
const ACTIVE_GAME_KEY = "cellgrind_active_game"; // which slot was played last
// What this page last read or wrote in its slot — so a save made while the
// app is hidden can tell whether it has anything new, and whether another
// tab has saved since (then that one's newer game is left alone). Up here:
// the save is loaded before the rest of the file has run.
let lastWritten = { key: null, str: null };
function slotKey(len) {
  return len === "full" ? SAVE_KEY : `cellgrind_save_${len}`;
}
const SAVE_BACKUP_KEY = "cellgrind_save_unreadable";
// Bumped when a save's shape changes. Older saves aren't converted (there's
// only ever been one tester) — anything missing is filled from a new
// career's defaults (see migrateSave), and a save too different to use is
// refused.
const SAVE_VERSION = 7;

// Nested records a save might be missing a newer field in: filled from a
// new career's defaults, keeping everything the save already has.
const SAVE_DEFAULT_PATHS = [
  "stats", "stats.skills", "stats.xp", "allocation", "allocation.skills", "employment", "staff", "items", "items.crash",
  "equipment", "matchHistory", "injury", "burnout", "yearCashFlow", "upgrades", "completion", "edu", "trophies",
];

/* ---------------------------------------------------------------------- */
/* Balance constants — tune game feel here                                */
/* ---------------------------------------------------------------------- */
const BAL = {
  fullResultSeasons: 2, // Match History keeps full results for this many seasons (this one and last)
  idealSleep: 7, // also the Rest decay threshold: sleep below this drains Rest
  relaxComposureThreshold: 3, // Calm's decay threshold, in relaxation hours
  skillDecayThresholdHours: 1, // an active skill/Exercise below this hour count rusts
  skillRustMax: 0.075, // rust a day: value × skillRustRate, at most this (about ½ a point a week)
  skillRustRate: 0.0015,
  skillGainBase: 0.24,
  exerciseGainBase: 0.6,
  nutritionGainBase: 5, // per hour allocated, before diminishing returns near the cap
  nutritionDecayFlat: 9, // lost per day when under the 1h threshold
  softFatigueCap: 8, // hours per activity before in-day fatigue kicks in
  hardFatigueCap: 12,
  fatigueMultSoft: 0.6, // effectiveness for hours between soft and hard cap
  fatigueMultHard: 0.3, // effectiveness for hours beyond hard cap
  // Calm comes from Relax alone: 3h holds it, each hour short costs
  // this much a day, each hour over adds it (only 3 extra hours count).
  relaxComposureRelief: 2.4,
  // Sleep's bonus to Calm on top: 7h gives half, 8h+ the full amount.
  sleepComposureBonusIdeal: 1.5,
  sleepComposureBonusLong: 3,
  // Calm above 100 is a reserve: Relax past what's needed banks at half
  // rate up to this cap, fading this much a day. Match day counts 100 max.
  calmBankCap: 130,
  calmBankRate: 0.5,
  calmBankFade: 1,
  // Rest below this starts wearing on Calm and Health, by these much
  // per point under it per day.
  restDragThreshold: 80,
  restDragComposure: 0.08,
  restDragHealth: 0.04,
  // Employed: Work can run this many hours past the requirement, each paid
  // at half the job's hourly rate.
  overtimeMaxHours: 4,
  // Food past 1h with Nutrition already at 100 banks hours for tomorrow.
  carbLoadMaxHours: 3,
  // 🏆 A pro's day (only while pro — lost the moment the sponsor goes): the
  // sponsor's 🥤 energy drinks cut the sleep Rest needs to proSleepWithDrinks
  // (a drink a night under idealSleep; the fridge holds fridgeSize and is
  // restocked by any day with an hour past what Pro Duties require; none on
  // annual leave or at camp). More Gym (for show: half the injury risk an
  // hour), more Relax, and a Support bar starting lower with more hours.
  proSleepWithDrinks: 4,
  fridgeSize: 8,
  proGymMin: 2,
  proInjuryMult: 0.5,
  proRelaxMin: 5,
  proSupportStart: 10,
  proSupportMaxHours: 8,
  injuryChancePerHour: 0.025, // every Gym hour adds this much injury chance that day — only 0h is risk-free
  gymMaxHours: 8,
  injuryPhysLoss: [5, 10],
  injuryDaysRange: [3, 5],
  burnoutComposureThreshold: 0,
  burnoutRecoverThreshold: 35,
  burnoutEffectivenessMult: 0.2,
  detrainThresholdHours: 1, // exercise hours below this triggers slow detraining
  detrainDecay: 0.35,
  // Rest is the only stat with a training-effectiveness effect: a smooth
  // slide from ×1 at this Rest (and below) up to ×2 at 100.
  restTrainingBoostFloor: 70,
  // Calm's match-day effect: low Calm halves your skill on the
  // day it matters most, recovering in the same step pattern in reverse.
  composureMatchLow: 10, // <10 Calm: 50% skill
  composureMatchMid: 20, // 10-19: 75% skill; >=20: 100% skill
  // Nutrition governs the total hours available to allocate each day —
  // neglect it and the day itself gets shorter, not just less effective.
  nutritionHoursCapLow: 40, // <=40 Nutrition: only the floor below
  nutritionHoursCapHigh: 90, // >=90 Nutrition: the full day
  dailyHoursFloor: 16,
  dailyHoursCeiling: 24,
  // Season structure. The values marked (length) are the Full game's —
  // applyGameLength() swaps in the chosen game length's (GAME_LENGTHS).
  // Preseason is also annual leave (see onLeave). It starts the day after
  // the Final (the playoff window's last day), so that's when a year ends.
  preseasonDays: 21, // (length)
  preseasonCoachPrice: 0.5, // skill coaches' wages in preseason, as a share of normal
  seasonRounds: 39, // (length) leagueSize − 1: everyone plays everyone once
  roundIntervalDays: 7,
  playoffSize: 16, // (length)
  // Missing the playoffs ends your season 4 rounds early compared to a
  // Final run — give that time back as an explicit training camp instead
  // of just a short generic break, so missing the cut isn't strictly worse
  // for preparing next season than qualifying and getting knocked out fast.
  // It runs to the day of the Final: one week per playoff round.
  trainingCampDays: 28, // (length; set from the playoff rounds by applyGameLength)
  statCapBase: 70, // Physical Health ceiling with zero relevant upgrades
  statCapPerLevel: 10, // + this much per Physio level (max 3 levels -> +30 -> 100)
  // Skill ceilings stack two independent gates: the hired coach's level
  // (per skill, 5 levels) and the league you've ever reached (peak, not
  // current — getting relegated doesn't lower it). Effective cap is the
  // lower of the two.
  skillShopCapBase: 50,
  skillShopCapPerLevel: 10, // levels 1-5 -> 60/70/80/90/100
  // League structure: 5 tiers of leagueSize competitors (5 × leagueSize − 1
  // persistent rivals + the player, who occupies one slot in whichever tier
  // they're currently in).
  leagueCount: 5,
  leagueSize: 40, // (length)
  // Promotion: the playoff champion plus the top (relegationCount − 1) of
  // the table *other than* the champion — so as many go up as come down
  // and every tier stays at exactly leagueSize.
  promotionTablePlaces: 3, // (length)
  relegationCount: 4, // (length)
  // Specialisations: 3 skills you pick can reach your best league's skill
  // cap; the other 4 stop this much lower. Changeable any time — a skill
  // that stops being one drops straight to the lower cap.
  specialisationCount: 3,
  otherSkillCapGap: 20,
  // Match day: match-day rating = performance × perfWeight + the focus-skill
  // edge (skillEdgeWeight per point your focus skills average above the
  // opponent's) + luck. Rating isn't part of it.
  perfWeight: 8,
  skillEdgeWeight: 10,
  // Match-day luck: the match-day gap that makes one side a 10-to-1 favourite.
  matchLuckScale: 250,
  // A dead heat — the two match-day totals within this much after luck —
  // is shown as level scores and settled on finish time: the faster
  // submission wins. No draws. About 1 even game in 4.
  deadHeatBand: 60,
  winPoints: 3, // league table: a win (drawPoints only for draws in older saves)
  drawPoints: 1,
  // Finish time: nobody takes longer than finishLimit minutes. Every
  // xpPerMinute XP (your focus skills' average) finishes a minute sooner,
  // and the day's form takes off another 0–finishFormSpread minutes.
  finishLimit: 30,
  xpPerMinute: 10,
  finishFormSpread: 6,
  // Rivals' experience: set by their league, a little higher or lower with
  // their rating (per point from the league's middle).
  rivalXpByTier: { 1: 65, 2: 45, 3: 25, 4: 10, 5: 0 },
  rivalXpSpread: 0.03,
  rivalBelowCap: 10, // a mid-league rival's ⭐ skills this far under the league cap
  rivalSkillSpread: 0.04, // + this per rating point above the league's mid rating (so a league's best sit a few under its cap)
  // How many focus skills an in-season week has: chance of 1, 2 or 3.
  focusSkillOdds: { 1: 0.3, 2: 0.5, 3: 0.2 },
  // Rating (Elo) scale: the rating gap that makes one side a 10-to-1
  // favourite for rating changes (classic Elo uses 400).
  luckScale: 300,
  // Rivals' Health / Calm / Rest on match day, for their performance.
  rivalCondition: 80,
  // Rating change per match: up to this many points, scaled by how
  // unlikely the result was (Elo).
  ratingK: 24,
  // Rating bounds — the same for the player and every rival. The floor only
  // stops a long losing run going negative; the ceiling is well above any
  // rating the game produces.
  ratingMin: 0,
  ratingMax: 5000,
  // Employment: a mandatory day job funds the whole career until you can
  // go pro. Work/Pro Duties share one slider and one strike system —
  // only what's "required" and what it's called changes with status.
  workHoursRequired: 9, // Employed: Work hours/day required to avoid a strike
  // 👪 Support (family & friends): a bar that starts each match week 50%
  // good / 50% bad; each hour turns supportPerHour% of it good, down to a
  // pressure floor of bad that grows with the stakes. On match day it's
  // rolled: good adds supportEffect to your match-day rating, bad takes it off.
  supportMaxHours: 3,
  supportPerHour: 2,
  supportEffect: 30,
  supportFloors: { regular: 10, playoffs: 20, final: 30, event: [20, 30, 40] },
  playoffWorkHours: 6, // …while you're in the playoffs: your employer sponsors the run (full pay; overtime still from 9h)
  proDutyHoursRequired: 5, // Pro: Pro Duties hours/day required (Knowledge mode off); hours above this master techniques
  // 📘 Knowledge mode on: Pro Duties are proDutyHoursMax a day, less an hour
  // a day that week for each of the week's proStudyQs 🆕 New Features
  // questions you get right (7h → 4h).
  proDutyHoursMax: 7,
  proStudyQs: 3,
  // Pay isn't flat: it rises $10 at each year end in whichever role you're
  // in, tracked per role (state.employment.workPay / .proPay). A day job's
  // raises stop after payRaiseMaxYears ($150); a pro's never stop. Pay never
  // drops: experience carries over, so losing a job or the sponsor keeps
  // your rate, and going pro starts at proPayMin or your work pay if higher.
  workPayMin: 70, // Employed: starting daily pay
  proPayMin: 150, // Pro: starting daily pay (at least your work pay)
  payRaisePerYear: 10,
  payRaiseMaxYears: 8, // a day job's raises stop after this many ($70 → $150); a pro's don't
  // Match prize: a win pays base + rating ÷ div; a loss pays nothing.
  prizeWinBase: 60,
  prizeRatingDiv: 20,
  prizeLoss: 0,
  championCash: 1000,
  championRating: 40,
  dailyExpenses: 50, // cost of living, charged every single day regardless of employment status —
  // this is what makes losing your job actually cost you money, not just stall your income
  strikeWindowDays: 21, // 3 weeks — each strike expires this many days after it's earned
  strikesToFire: 3,
  jobSearchHoursRange: [10, 40], // Unemployed: cumulative hours to get re-hired — rolled fresh each time you lose a job
  jobSearchMinHours: 1, // Unemployed: at least this much Job Search a day, or the day can't end (no idling into endless debt)
  // Employed + reached this league (ever) + a skill average of at least
  // goProAverage[best league] right now -> Pro, automatically. The bar
  // scales with your best league, since its caps limit the best average.
  goProLeagueTier: 2,
  goProAverage: { 1: 85, 2: 75 },
  // Pros must stay current: a new technique queues up periodically: only
  // the front of the queue is "in progress" at once, taking hours above
  // the Pro Duties minimum. Falling behind never loses progress, but every
  // not-yet-mastered technique costs match performance.
  // There are EXCEL_TECHNIQUES.length techniques in all, each turning up
  // once (an unmastered one each time) — about 2.5 years as a pro to master
  // the lot in every game length. (length)
  techniqueIntervalDays: 38,
  proChanceBackPerHour: 0.1, // Pro: spare Pro Duties hours win back chances (most recent loss first)
  proSpareTechniqueDaysPerHour: 0.25, // Pro: spare hours with nothing to learn and every chance kept bring the next technique this many days sooner
  techniqueMinHours: 30,
  techniqueMaxHours: 45,
  techniquePenaltyPerUnmastered: 0.05,
  // Experience: every match a ⭐ specialisation is in focus earns it XP
  // (0–100, never rusts): xpPerMatch × xpSpecMult, playoff matches counting
  // xpPlayoffMult times. A focus skill that isn't a ⭐ earns nothing in the
  // league and xpPerMatch in a playoff. Only while you play in League
  // xpFromTier or higher. xpPerMatch is the game length's (length), so a ⭐
  // fills in roughly 3–5 seasons in every length.
  xpPerMatch: 1, // (length)
  xpSpecMult: 2,
  xpMax: 100,
  xpFromTier: 4,
  xpPlayoffMult: 2,
  // 🛌 Bye week choices (the top tier, with an odd number of players).
  byeScoutEdge: 2,
  byeRecoverMult: 2,
  // An invitational's skill: only a few games a year, so each counts for
  // more (the game length's: Full 16, Half 24, Short 32).
  xpEventPerGame: 16, // (length)
};

// Game lengths, chosen when a game starts (state.gameLength). Each has its
// own save slot. A year ends on the day of the Final either way.
const GAME_LENGTHS = {
  short: { key: "short", name: "Short", icon: "⚡", blurb: "a quarter-length season", leagueSize: 10, playoffSize: 4, moveCount: 2, preseasonDays: 7, xpPerMatch: 4, xpEventPerGame: 32, techniqueDays: 10, techniqueHours: [8, 12], topRoundRobins: 1 },
  half: { key: "half", name: "Half", icon: "🌗", blurb: "a half-length season", leagueSize: 20, playoffSize: 8, moveCount: 3, preseasonDays: 14, xpPerMatch: 2, xpEventPerGame: 24, techniqueDays: 19, techniqueHours: [15, 23], topRoundRobins: 2 },
  full: { key: "full", name: "Full", icon: "🏟️", blurb: "the full season", leagueSize: 40, playoffSize: 16, moveCount: 4, preseasonDays: 21, xpPerMatch: 1, xpEventPerGame: 16, techniqueDays: 38, techniqueHours: [30, 45], topRoundRobins: 4 },
};
const GAME_LENGTH_KEYS = ["short", "half", "full"];
const ALL_PLAYOFF_STAGES = ["r16", "qf", "sf", "f"];
// A league's playoff rounds: 16 → R16 to Final, 8 → QF on, 4 → SF on. No
// tier: the game length's leagues (1–5).
function playoffStages(tier) {
  return ALL_PLAYOFF_STAGES.slice(ALL_PLAYOFF_STAGES.length - Math.log2(playoffSizeFor(tier)));
}
// The player's own league's playoff rounds.
function playerStages() {
  return playoffStages(state.leagueTier);
}
function gameLengthInfo(key) {
  return GAME_LENGTHS[key] || GAME_LENGTHS.full;
}
// Sets the season-structure BAL values for a game length. Called before a
// game's state is built or loaded, since the engine reads BAL throughout.
function applyGameLength(key) {
  const g = gameLengthInfo(key);
  BAL.gameLength = g.key;
  BAL.leagueSize = g.leagueSize;
  BAL.seasonRounds = g.leagueSize - 1;
  BAL.playoffSize = g.playoffSize;
  BAL.relegationCount = g.moveCount;
  BAL.promotionTablePlaces = g.moveCount - 1;
  BAL.preseasonDays = g.preseasonDays;
  BAL.xpPerMatch = g.xpPerMatch;
  BAL.xpEventPerGame = g.xpEventPerGame;
  BAL.techniqueIntervalDays = g.techniqueDays;
  [BAL.techniqueMinHours, BAL.techniqueMaxHours] = g.techniqueHours;
  BAL.topRoundRobins = g.topRoundRobins;
  BAL.trainingCampDays = playoffStages().length * BAL.roundIntervalDays;
}
// A game length's numbers in one line, for the pickers.
function gameLengthSummary(key) {
  const g = gameLengthInfo(key);
  const weeks = (g.preseasonDays + (g.leagueSize - 1) * 7 + Math.log2(g.playoffSize) * 7) / 7;
  return `${g.leagueSize} per league (${g.leagueSize - 1} rounds) · top ${g.playoffSize} playoffs · ${g.moveCount} up, ${g.moveCount} down · ${g.preseasonDays / 7}-week preseason · ~${Math.round(weeks)} weeks a year`;
}

// Flavor pool for technique-queue entries — real Excel features, cycled
// without repeating one already in the queue.
const EXCEL_TECHNIQUES = [
  "XLOOKUP", "Dynamic Arrays", "LAMBDA Functions", "Power Query", "Power Pivot",
  "FILTER & SORT Functions", "LET Functions", "Spill Ranges", "Data Tables",
  "Conditional Formatting Rules", "Array Formulas", "Pivot Table Slicers",
  "What-If Analysis", "Macros & VBA Basics", "Named Ranges", "INDEX-MATCH Mastery",
  "TEXTSPLIT & TEXTJOIN", "XMATCH", "Structured Table References", "Power Automate Flows",
];
// The next technique: one not yet mastered and not already queued — or
// null once every technique has been mastered (or is on its way).
function pickTechniqueName() {
  const emp = state.employment;
  const known = new Set([...(emp.techniquesMastered || []), ...emp.techniqueQueue.map((t) => t.name)]);
  let pool = EXCEL_TECHNIQUES.filter((n) => !known.has(n));
  if (!pool.length && inTop()) pool = TOP_TECHNIQUE_NAMES.filter((n) => !known.has(n));
  return pool.length ? pool[randInt(0, pool.length - 1)] : null;
}
function techniquesMasteredCount(emp = state.employment) {
  const m = emp.techniquesMastered || [];
  return EXCEL_TECHNIQUES.filter((n) => m.includes(n)).length;
}
// Queued entries that cost performance while unmastered (signature moves don't).
function penaltyQueueLength(emp = state.employment) {
  return emp.techniqueQueue.filter((t) => !TOP_TECHNIQUE_NAMES.includes(t.name)).length;
}

// Skill cap granted by the highest league tier ever reached (1 = top).
const LEAGUE_SKILL_CAP = { 0: 100, 1: 100, 2: 90, 3: 80, 4: 70, 5: 60 };

// ---- Tier 0 ----
// A small invitation-only league above League 1, kept quiet until reached.
// Its own rules: TOP_SIZE players (odd, so each round one has a bye week),
// TOP_PLAYOFF_SIZE playoffs, no relegation,
// and three skills of its own in place of the seven (which by then are
// mastered and held at 100 by their XP).
const TOP_TIER = 0;
const TOP_SIZE = 11;
const TOP_PLAYOFF_SIZE = 4;
const TOP_LEAGUE_NAME = "Titan League";
const TOP_SKILLS = [
  { key: "single", name: "Single-Cell Solutions", icon: "🧬" },
  { key: "lambda", name: "LAMBDA Craft", icon: "🌀" },
  { key: "speed", name: "Speed & Shortcuts", icon: "⌨️" },
];
const TOP_SKILL_KEYS = TOP_SKILLS.map((s) => s.key);
const TOP_SKILL_START = 50; // where yours start on arrival (no XP yet)
const TOP_SPEED_MAX_SECONDS = 120; // Speed & Shortcuts at 100 → finishes 2 minutes sooner
const TOP_EDGE_WEIGHT = { single: 2, lambda: 1, speed: 1 }; // Single-Cell counts double in the edge
// Signature moves: mastered like techniques (Pro Duties hours past the
// minimum), but each one is a bonus rather than a penalty while missing.
const TOP_TECHNIQUES = [
  { name: "REDUCE & SCAN", desc: "+2 LAMBDA Craft in the focus-skill edge", edge: { lambda: 2 } },
  { name: "MAKEARRAY Grids", desc: "+2 Single-Cell Solutions in the focus-skill edge", edge: { single: 2 } },
  { name: "Recursive LAMBDA", desc: "finish 30s sooner", seconds: 30 },
  { name: "GROUPBY & PIVOTBY", desc: "+1 performance", perf: 1 },
  { name: "REGEX Functions", desc: "finish 30s sooner", seconds: 30 },
  { name: "Mouse-free Mastery", desc: "finish 45s sooner", seconds: 45 },
  { name: "Formula Golf", desc: "wins a dead heat that's level to the second", golf: true },
  // Earned, not learned: the first time you win the preseason exhibition.
  { name: "Python in Excel", desc: "+2 on every focus skill in the edge, finish 30s sooner", edge: { "*": 2 }, seconds: 30, granted: true },
];
const TOP_TECHNIQUE_NAMES = TOP_TECHNIQUES.filter((t) => !t.granted).map((t) => t.name);
// The ten already there (the newest world champion first).
const TOP_RIVALS = [
  { name: "YunyiQue", rating: 2650, skills: { single: 97, lambda: 95, speed: 96 }, xp: 90, moves: 5 },
  { name: "TheEarlyBird", rating: 2600, skills: { single: 96, lambda: 93, speed: 94 }, xp: 85, moves: 5 },
  { name: "NgaiLander", rating: 2560, skills: { single: 94, lambda: 96, speed: 90 }, xp: 85, moves: 5 },
  { name: "AirJarman", rating: 2500, skills: { single: 92, lambda: 90, speed: 93 }, xp: 80, moves: 4 },
  { name: "DangDynamic", rating: 2440, skills: { single: 90, lambda: 88, speed: 91 }, xp: 75, moves: 4 },
  { name: "BenDiagram", rating: 2380, skills: { single: 89, lambda: 88, speed: 86 }, xp: 70, moves: 3 },
  { name: "HarryUp", rating: 2320, skills: { single: 86, lambda: 85, speed: 93 }, xp: 65, moves: 3 },
  { name: "TopBoberg", rating: 2260, skills: { single: 85, lambda: 84, speed: 86 }, xp: 60, moves: 2 },
  { name: "ThaiBreaker", rating: 2200, skills: { single: 84, lambda: 85, speed: 84 }, xp: 60, moves: 2 },
  { name: "Dupreecision", rating: 2140, skills: { single: 84, lambda: 82, speed: 83 }, xp: 55, moves: 2 },
];
// Earlier names, renamed in saves that already have them.
const TOP_RENAMED = { WrapRowsWolleh: "ThaiBreaker", JackOfAllTabs: "Dupreecision", NickOfTime: "TopBoberg" };

// ---- The preseason exhibition (from your second year at the top) ----
// Each preseason there, everything else is set aside for Python: one skill
// and a three-part course (two sliders), then a best-of-three exhibition
// against its one master. Kept quiet until it starts.
const PY_SKILL = { key: "python", name: "Python", icon: "🐍" };
const PY_GAIN_MULT = { full: 1, half: 1.5, short: 3 }; // each length's preseason worth the same
const PY_COURSE = [
  { name: "Python Basics", icon: "🐍", hours: 20, desc: "+2 Python in the focus-skill edge", edge: { python: 2 } },
  { name: "pandas DataFrames", icon: "🐼", hours: 30, desc: "+3 Python in the focus-skill edge", edge: { python: 3 } },
  { name: "Advanced Python", icon: "🧠", hours: 40, desc: "finish 45s sooner", seconds: 45 },
];
const PY_COURSE_SCALE = { full: 1, half: 2 / 3, short: 1 / 3 }; // hours, by preseason length
const PY_GAMES = 3; // best of three
const PY_RIVAL = { name: "JasPy", rating: 2700, python: 100, xp: 20, condition: 95 };
const PY_EVENT_NAME = "Python Invitational";

// ---- The Mobile Invitational (after a season without promotion) ----
// The same shape — one skill (it never rusts), a three-part course, a
// best of three on the preseason's last days — against PocketLacaze, who
// plays Excel on a phone. Below the top its two sliders sit alongside your
// seven skills; at the top it sets everything else aside, like Python.
// He plays to your league, and a series win pays a prize. Offered from
// League 4 up, in a preseason after a season with no promotion. Kept quiet
// until it starts.
const MOB_SKILL = { key: "mobile", name: "Mobile Excel", icon: "📱" };
const MOB_COURSE = [
  { name: "Touch Navigation", icon: "👆", hours: 20, desc: "+2 Mobile Excel in the focus-skill edge", edge: { mobile: 2 } },
  { name: "Formulas on the Go", icon: "📲", hours: 30, desc: "+3 Mobile Excel in the focus-skill edge", edge: { mobile: 3 } },
  { name: "Split-Screen Scouting", icon: "🪟", hours: 40, desc: "finish 45s sooner", seconds: 45 },
];
const MOB_GAIN_BOOST = 2; // trains twice as fast as Python: it shares the preseason with your seven
const MOB_RIVAL_NAME = "PocketLacaze";
const MOB_EVENT_NAME = "Mobile Invitational";
// PocketLacaze by your league (0 = the top), and the series prize. Below
// the top, its preseasons are in the leagues listed here.
const MOB_BY_TIER = {
  4: { mobile: 50, xp: 0, condition: 75, rating: 750, prize: 400 },
  3: { mobile: 60, xp: 5, condition: 80, rating: 1050, prize: 500 },
  2: { mobile: 75, xp: 10, condition: 85, rating: 1400, prize: 750 },
  1: { mobile: 90, xp: 15, condition: 90, rating: 1900, prize: 1000 },
  0: { mobile: 100, xp: 20, condition: 95, rating: 2650, prize: 1500 },
};
// ---- The Triangle Series invitationals ----
// Three players: you and two specialists. Everyone plays everyone (you vs
// A, you vs B, and A vs B off-screen), then a final on the last day: the
// player who won both against the one who won one — or, if all three are
// 1–1, a three-way final where the highest score wins. Lose both and you
// watch the final. The Lambda Invitational is a knockout instead: four
// players (you and three specialists), seeded by rating, 1 v 4 and 2 v 3 in
// the semi-finals, then the final and a third-place match (see ko*). Same
// skill + three-part course as the others; the first one each is a must (Power Query in your first League 4 preseason,
// VBA in League 3, OA Robot in League 2, Lambda in your third year at the
// top). Each stays quiet until it starts.
const TRI_EVENTS = {
  pq: {
    skill: { key: "pq", name: "Power Query", icon: "⚡" }, name: "Power Query Invitational", icon: "⚡", firstTier: 4, rivals: ["UnpivotAshleigh", "OzOfQueries"],
    course: [
      { name: "Merge & Append", icon: "🔗", hours: 20, desc: "+2 Power Query in the focus-skill edge", edge: { pq: 2 } },
      { name: "Unpivot & Group By", icon: "🔄", hours: 30, desc: "+3 Power Query in the focus-skill edge", edge: { pq: 3 } },
      { name: "Custom M Functions", icon: "🧮", hours: 40, desc: "finish 45s sooner", seconds: 45 },
    ],
  },
  vba: {
    skill: { key: "vba", name: "VBA", icon: "💾" }, name: "VBA Invitational", icon: "💾", firstTier: 3, rivals: ["LoopLindén", "AshtonOnError"],
    course: [
      { name: "Recorded Macros", icon: "⏺️", hours: 20, desc: "+2 VBA in the focus-skill edge", edge: { vba: 2 } },
      { name: "Loops & Ranges", icon: "🔁", hours: 30, desc: "+3 VBA in the focus-skill edge", edge: { vba: 3 } },
      { name: "Events & UserForms", icon: "🪟", hours: 40, desc: "finish 45s sooner", seconds: 45 },
    ],
  },
  robot: {
    skill: { key: "robot", name: "OA Robot", icon: "🤖" }, name: "OA Robot Invitational", icon: "🤖", firstTier: 2, rivals: ["JaqBot", "RoboOehm"],
    course: [
      { name: "Command Shortcuts", icon: "🎛️", hours: 20, desc: "+2 OA Robot in the focus-skill edge", edge: { robot: 2 } },
      { name: "Exact Pastes", icon: "📋", hours: 30, desc: "+3 OA Robot in the focus-skill edge", edge: { robot: 3 } },
      { name: "Colour-aware Commands", icon: "🎨", hours: 40, desc: "finish 45s sooner", seconds: 45 },
    ],
  },
  lam: {
    skill: { key: "lamlib", name: "Lambda Library", icon: "🧩" }, name: "Lambda Invitational", icon: "🧩", firstTier: TOP_TIER, topYear: 3, ko: true, rivals: ["RydobonFire", "LetWisemanLambda", "FreeLambrary"],
    course: [
      { name: "Name Manager Libraries", icon: "📇", hours: 20, desc: "+2 Lambda Library in the focus-skill edge", edge: { lamlib: 2 } },
      { name: "Recursion", icon: "♾️", hours: 30, desc: "+3 Lambda Library in the focus-skill edge", edge: { lamlib: 3 } },
      { name: "Array Wizardry", icon: "🪄", hours: 40, desc: "finish 45s sooner", seconds: 45 },
    ],
  },
};
// The two specialists play to your league (A a little stronger than B),
// and a series win pays a prize.
const TRI_BY_TIER = {
  4: { skill: 52, xp: 0, condition: 75, rating: 700, prize: 400 },
  3: { skill: 62, xp: 5, condition: 80, rating: 1000, prize: 500 },
  2: { skill: 74, xp: 10, condition: 85, rating: 1300, prize: 750 },
  1: { skill: 87, xp: 15, condition: 90, rating: 1800, prize: 1000 },
  0: { skill: 97, xp: 20, condition: 95, rating: 2600, prize: 1500 },
};
const TRI_SPREAD = 3; // A's skill above the table, B's below
// A specialist's skill above (or below) the table by slot: two players ±,
// three (a knockout) +, level, −.
function triSpread(id, slot) {
  const n = EVENTS[id].rivals.length;
  return n > 2 ? [TRI_SPREAD, 0, -TRI_SPREAD][slot] || 0 : slot ? -TRI_SPREAD : TRI_SPREAD;
}
// A knockout's prizes for 1st, 2nd and 3rd (of the winner's prize).
const KO_PRIZE_SHARE = [1, 0.5, 0.25];
// Specialists renamed since (old name → new).
const EV_RENAMED = { ForEachFreelove: "AshtonOnError" };
// Every invitational, for what they share.
const EVENTS = {
  py: { id: "py", skill: PY_SKILL, course: PY_COURSE, name: PY_EVENT_NAME, icon: "🐍", courseAct: "pycourse", stateKey: "python" },
  mob: { id: "mob", skill: MOB_SKILL, course: MOB_COURSE, name: MOB_EVENT_NAME, icon: "📱", courseAct: "mobcourse", stateKey: "mobile" },
  ...Object.fromEntries(Object.entries(TRI_EVENTS).map(([id, t]) => [id, { id, ...t, tri: true, courseAct: `${id}course`, stateKey: `${id}Inv` }])),
};
const EVENT_IDS = Object.keys(EVENTS);
const TRI_IDS = EVENT_IDS.filter((id) => EVENTS[id].tri);
const EVENT_SKILL_KEYS = EVENT_IDS.map((id) => EVENTS[id].skill.key);
// Skills of the invitationals that first come below the top: they train
// twice as fast, sharing the preseason with your seven.
const EVENT_BOOSTED = ["mob", ...eventIdsBelowTop()].map((id) => EVENTS[id].skill.key);
function eventIdsBelowTop() {
  return TRI_IDS.filter((id) => EVENTS[id].firstTier > TOP_TIER);
}
let exhibitionEvent = null; // set while an exhibition game is being played
// Runs fn as invitational id's game: its one skill in focus, then back.
function withExhibition(id, fn) {
  const saved = state.activeSkills;
  state.activeSkills = [EVENTS[id].skill.key];
  exhibitionEvent = id;
  try {
    return fn();
  } finally {
    exhibitionEvent = null;
    state.activeSkills = saved;
  }
}
function inTop(s) {
  // Safe while a new career's state is still being built.
  try {
    s = s || state;
  } catch (e) {
    return false;
  }
  return !!s && s.leagueTier === TOP_TIER;
}
function isTopSkill(key) {
  return TOP_SKILL_KEYS.includes(key);
}
// From your second year at the top.
function pyUnlocked(s) {
  try {
    s = s || state;
  } catch (e) {
    return false;
  }
  return inTop(s) && s.topSince != null && s.year > s.topSince;
}
function isEventSkill(key) {
  return EVENT_SKILL_KEYS.includes(key);
}
// The state, or null while a new career's state is still being built.
function liveState() {
  try {
    return state || null;
  } catch (e) {
    return null;
  }
}
// This year's preseason invitational: "py", "mob" or null (none, or
// declined). Set when the year starts — see decidePreseasonEvent.
function preseasonEvent() {
  const s = liveState();
  const e = s && s.events;
  return e && e.year === s.year ? e.choice : null;
}
// The invitational whose sliders are in the plan now (its preseason only).
function courseEvent() {
  return isPreseason() ? preseasonEvent() : null;
}
function swapEvent() {
  return (inTop() && courseEvent()) || null;
}
function alongsideEvent() {
  return (!inTop() && courseEvent()) || null;
}
function evState(id) {
  return state[EVENTS[id].stateKey];
}
function evCourseHours(id, i) {
  return Math.round(EVENTS[id].course[i].hours * (PY_COURSE_SCALE[BAL.gameLength] || 1));
}
function evMastered(id) {
  const e = evState(id);
  return (e && e.mastered) || [];
}
function evMoves(id) {
  return EVENTS[id].course.filter((t) => evMastered(id).includes(t.name));
}
// The course's current part (in order), or null once all three are done.
function evCurrent(id) {
  const i = EVENTS[id].course.findIndex((t) => !evMastered(id).includes(t.name));
  return i < 0 ? null : i;
}
// Which invitational a rival plays (an EVENTS id), and their fixed profile
// ({ <skill key>, xp, condition }).
function rivalEvent(r) {
  return !r ? null : r.py ? "py" : r.mob ? "mob" : r.ev || null;
}
function rivalEventProfile(r) {
  return r.py || r.mob || r.evp;
}
function evRival(id, s = state) {
  return s.rivals.find((r) => rivalEvent(r) === id);
}
// A Triangle Series' two specialists, A then B.
function evRivals(id, s = state) {
  return s.rivals.filter((r) => rivalEvent(r) === id).sort((a, b) => (a.slot || 0) - (b.slot || 0));
}
function evRevealed(id, s = state) {
  const e = s[EVENTS[id].stateKey];
  return !!(e && e.revealed);
}
// Met in this career or an earlier one you kept your 📘 Knowledge from —
// for what's yours to look at (Links, 🆕 New Features), not when it's offered.
function evKnown(id, s = state) {
  return evRevealed(id, s) || !!(s.carried && (s.carried.events || []).includes(id));
}
function evWon(id, s = state) {
  const e = s[EVENTS[id].stateKey];
  return !!(e && e.wonYears.length);
}
// Your year at the top: 1 the first, 2 the next…
function topYear(s = state) {
  return s.leagueTier === TOP_TIER && s.topSince != null ? s.year - s.topSince + 1 : 0;
}
function pyCourseHours(i) {
  return evCourseHours("py", i);
}
function pyMastered() {
  return evMastered("py");
}
// The Mobile Invitational has been offered to you (its first preseason).
function mobRevealed() {
  return !!(state.mobile && state.mobile.revealed);
}
// The invitationals' order of first appearance, below the top and at it.
const EVENT_ORDER_BELOW = ["pq", "vba", "robot"];
const EVENT_ORDER_TOP = ["py", "lam", "pq", "vba", "robot", "mob"];
// The Mobile Invitational's door: from League 4 up, after a season without
// a promotion (stayed up or went down). At the top, any year from the fourth.
function mobOnOffer() {
  const s = state;
  return s.leagueTier <= 4 && s.lastStandingsTier != null && s.leagueTier >= s.lastStandingsTier;
}
// What this year's preseason offers. Each invitational's first time is a
// must (one a year; any you missed are caught up, in order); after that it's
// yours to join or not. Below the top: ⚡ Power Query from League 4, 💾 VBA
// from League 3, 🤖 OA Robot from League 2, 📱 Mobile after a season without
// promotion. At the top: nothing the first year, 🐍 Python the second,
// 🧩 Lambda the third, then a free choice of everything (or nothing).
function eventOptions() {
  const must = (id) => ({ options: [id], def: id, must: true });
  // Retired: every invitational you haven't played this year, or none.
  if (state.retired) {
    const done = state.retired.done || [];
    const opts = EVENT_ORDER_TOP.filter((id) => !done.includes(id));
    return { options: [...opts, null], def: opts.find((id) => evRevealed(id)) || opts[0] || null };
  }
  if (inTop()) {
    const y = topYear();
    if (y <= 1) return { options: [], def: null };
    if (y === 2) return must("py");
    if (y === 3) return must("lam");
    const missed = EVENT_ORDER_TOP.find((id) => !evRevealed(id));
    if (missed) return must(missed);
    const def = !evWon("py") ? "py" : !evWon("lam") ? "lam" : null;
    return { options: [...EVENT_ORDER_TOP, null], def };
  }
  const tier = state.leagueTier;
  const missed = EVENT_ORDER_BELOW.find((id) => tier <= EVENTS[id].firstTier && !evRevealed(id));
  if (missed) return must(missed);
  if (mobOnOffer() && !evRevealed("mob")) return must("mob");
  const opts = EVENT_ORDER_BELOW.filter((id) => evRevealed(id));
  if (mobOnOffer()) opts.push("mob");
  return opts.length ? { options: [...opts, null], def: null } : { options: [], def: null };
}
// Called as each year starts: the default stands until you choose. An
// invitational's first time is its reveal (the new year's splash tells you
// about it: events.reveal).
function decidePreseasonEvent() {
  const o = eventOptions();
  state.events = { year: state.year, choice: o.def, options: o.options, must: !!o.must, reveal: null };
  o.options.filter(Boolean).forEach((id) => initEvent(id));
  const first = o.must && o.def && !evRevealed(o.def) ? o.def : null;
  if (first) {
    evState(first).revealed = true;
    evState(first).firstYear = state.year;
    state.events.reveal = first;
  }
}
// The invitational revealed this year (older saves: revealMob).
function eventRevealedNow(evs) {
  return evs ? evs.reveal || (evs.revealMob ? "mob" : null) : null;
}
// The choice can change until the invitational's first game.
function canChooseEvent() {
  const e = state.events;
  return !!e && e.year === state.year && e.options.length > 1 && isPreseason() && state.phaseDay <= BAL.preseasonDays - PY_GAMES;
}
function chooseEvent(choice) {
  if (!canChooseEvent() || !state.events.options.includes(choice)) return;
  state.events.choice = choice;
  if (choice) initEvent(choice);
  // Retired, an invitational you never had: this is its first.
  if (choice && !evRevealed(choice)) {
    evState(choice).revealed = true;
    evState(choice).firstYear = state.year;
  }
}
// Sets an invitational up the first time it's needed (s: a save being
// migrated, before it's the live state).
function initEvent(id, s = state) {
  const E = EVENTS[id];
  // A record from an older save gets any fields it's missing.
  const tpl = { course: [0, 0, 0], mastered: [], series: null, wonYears: [], sweeps: [], revealed: false, ...(E.tri ? { lastStanding: [] } : {}) };
  if (!s[E.stateKey]) s[E.stateKey] = tpl;
  else Object.keys(tpl).forEach((k) => s[E.stateKey][k] === undefined && (s[E.stateKey][k] = tpl[k]));
  if (s.stats.skills[E.skill.key] == null) s.stats.skills[E.skill.key] = 0;
  if (s.stats.xp[E.skill.key] == null) s.stats.xp[E.skill.key] = 0;
  if (E.tri) {
    // Any slot still empty (a knockout's third player joins older saves too).
    const t = TRI_BY_TIER[4];
    E.rivals.forEach((name, slot) => {
      if (evRivals(id, s).some((r) => (r.slot || 0) === slot)) return;
      s.rivals.push({
        id: Math.max(...s.rivals.map((r) => r.id)) + 1, name, rating: t.rating, league: -1, ev: id, slot,
        evp: { [E.skill.key]: t.skill + triSpread(id, slot), xp: t.xp, condition: t.condition },
        wins: 0, draws: 0, losses: 0, promotions: 0, relegations: 0,
      });
    });
    return;
  }
  if (!evRival(id, s)) {
    const profile = id === "py" ? { python: PY_RIVAL.python, xp: PY_RIVAL.xp, condition: PY_RIVAL.condition } : { ...MOB_BY_TIER[3] };
    s.rivals.push({
      id: Math.max(...s.rivals.map((r) => r.id)) + 1, name: id === "py" ? PY_RIVAL.name : MOB_RIVAL_NAME, rating: id === "py" ? PY_RIVAL.rating : MOB_BY_TIER[3].rating, league: -1,
      wins: 0, draws: 0, losses: 0, promotions: 0, relegations: 0, [id]: profile,
    });
  }
}

// ---- Completion: one percentage over every goal you know about so far.
// More come into view three times (the Mobile Invitational, the top, then
// Python), so it drops.
// Each goal counts its weight (partly done counts partly); each one keeps its
// best, so the percentage never slips back.
const COMPLETION_PART = 0.5; // weight of each technique / signature move
function completionStage() {
  return !inTop() ? 0 : pyUnlocked() ? 2 : 1;
}
function completionGoals(stage = completionStage()) {
  const s = state.stats, feats = state.completion.feats, emp = state.employment.techniquesMastered || [];
  const unit = (v) => ((v || 0) >= 99.95 ? 1 : Math.max(0, Math.min(1, (v || 0) / 100)));
  const all = (keys, src) => keys.reduce((a, k) => a + unit(src[k]), 0);
  const full = (keys, src) => keys.filter((k) => unit(src[k]) >= 1).length;
  const goal = (id, icon, name, w, got, done, of) => ({ id, icon, name, w, got, done, of });
  const flag = (id, icon, name, on) => goal(id, icon, name, 1, on ? 1 : 0, on ? 1 : 0, 1);
  const climbed = 5 - Math.max(1, state.peakLeagueTier);
  const tech = techniquesMasteredCount();
  const goals = [
    goal("leagues", "🪜", "Leagues climbed", 4, climbed, climbed, 4),
    goal("skills", "📊", "Skills at 100", SKILL_KEYS.length, all(SKILL_KEYS, s.skills), full(SKILL_KEYS, s.skills), SKILL_KEYS.length),
    goal("xp", "🎓", "Skill XP at 100", SKILL_KEYS.length, all(SKILL_KEYS, s.xp), full(SKILL_KEYS, s.xp), SKILL_KEYS.length),
    goal("techniques", "📚", "Pro techniques", EXCEL_TECHNIQUES.length * COMPLETION_PART, tech * COMPLETION_PART, tech, EXCEL_TECHNIQUES.length),
    flag("l1Table", "🥇", "Top of the League 1 table", feats.l1Table),
    flag("l1Champ", "🏆", "League 1 playoff champion", feats.l1Champ),
  ];
  if (mobRevealed()) {
    const m = state.mobile;
    const course = MOB_COURSE.reduce((a, t, i) => a + (evMastered("mob").includes(t.name) ? 1 : Math.min(1, (m.course[i] || 0) / evCourseHours("mob", i))), 0);
    goals.push(
      goal("mobile", "📱", "Mobile Excel at 100", 1, unit(s.skills.mobile), unit(s.skills.mobile) >= 1 ? 1 : 0, 1),
      goal("mobCourse", "📚", "Mobile Excel course", MOB_COURSE.length, course, evMastered("mob").length, MOB_COURSE.length),
      flag("mobWon", "📱", MOB_EVENT_NAME, m.wonYears.length > 0),
      flag("mobSweep", "🧹", "Mobile clean sweep (3–0)", m.sweeps.length > 0),
    );
  }
  // Each Triangle Series, once it's been revealed.
  TRI_IDS.filter((id) => evRevealed(id)).forEach((id) => {
    const E = EVENTS[id], es = evState(id), key = E.skill.key;
    const course = E.course.reduce((a, t, i) => a + (evMastered(id).includes(t.name) ? 1 : Math.min(1, (es.course[i] || 0) / evCourseHours(id, i))), 0);
    goals.push(
      goal(`${id}Skill`, E.skill.icon, `${E.skill.name} at 100`, 1, unit(s.skills[key]), unit(s.skills[key]) >= 1 ? 1 : 0, 1),
      goal(`${id}Course`, "📚", `${E.skill.name} course`, E.course.length, course, evMastered(id).length, E.course.length),
      flag(`${id}Won`, E.icon, E.name, es.wonYears.length > 0),
      ...(E.ko ? [] : [
        flag(`${id}Sweep`, "🧹", `${E.skill.name} clean sweep (3–0)`, es.sweeps.length > 0),
        flag(`${id}Last`, "🔺", `${E.skill.name}: Last One Standing`, (es.lastStanding || []).length > 0),
      ]),
    );
  });
  if (stage >= 1) {
    const moves = TOP_TECHNIQUE_NAMES.filter((n) => emp.includes(n)).length;
    goals.push(
      goal("topSkills", "🧬", `${TOP_LEAGUE_NAME} skills at 100`, TOP_SKILL_KEYS.length, all(TOP_SKILL_KEYS, s.skills), full(TOP_SKILL_KEYS, s.skills), TOP_SKILL_KEYS.length),
      goal("topXp", "🎓", `${TOP_LEAGUE_NAME} skill XP at 100`, TOP_SKILL_KEYS.length, all(TOP_SKILL_KEYS, s.xp), full(TOP_SKILL_KEYS, s.xp), TOP_SKILL_KEYS.length),
      goal("moves", "✨", "Signature moves", TOP_TECHNIQUE_NAMES.length * COMPLETION_PART, moves * COMPLETION_PART, moves, TOP_TECHNIQUE_NAMES.length),
      flag("topTable", "🥇", `Top of the ${TOP_LEAGUE_NAME} table`, feats.topTable),
      flag("topChamp", "👑", `${TOP_LEAGUE_NAME} Champion`, feats.topChamp),
      flag("unbeaten", "🛡️", "Unbeaten regular season", state.trophies.unbeaten.length > 0),
    );
  }
  // 📘 Knowledge mode only: every esports-set function you can be asked so
  // far, mastered (the total grows with your best league, so its id does
  // too — the goal can drop like the stages do). Completionist extras don't
  // count here: they have a trophy of their own.
  if (eduOn()) {
    const avail = eduAvailable();
    const done = eduMasteredCount(avail);
    goals.push(goal(`formulas${state.peakLeagueTier}`, "📘", "Formulas mastered", EDU.masteryWeight, (EDU.masteryWeight * done) / Math.max(1, avail.length), done, avail.length));
    const gAvail = eduGenAvailable(), gDone = eduGenMasteredCount(gAvail);
    if (gAvail.length) goals.push(goal(`knowledge${state.peakLeagueTier}`, "💡", "General knowledge mastered", EDU.genGoalWeight, (EDU.genGoalWeight * gDone) / gAvail.length, gDone, gAvail.length));
    if (stage >= 2 && state.python && state.python.revealed) {
      const py = eduMasteredCount(EDU_PY);
      goals.push(goal("pandas", "🐍", "Python functions mastered", EDU.pandasWeight, (EDU.pandasWeight * py) / EDU_PY.length, py, EDU_PY.length));
    }
    // Each invitational's own question sets, once played (Completion only —
    // not needed to finish the game).
    eduMergedSets().forEach((id) => {
      const list = EDU_SETS[id], done = eduGenMasteredCount(list);
      goals.push(goal(`set_${id}`, eduSetIcon(id), `${EDU_SET_INFO[id].name} mastered`, EDU.setGoalWeight, (EDU.setGoalWeight * done) / list.length, done, list.length));
    });
    // Each Triangle Series' bank (its esports set), once revealed.
    TRI_IDS.filter((id) => evRevealed(id)).forEach((id) => {
      const list = eduBankCore(id), done = eduMasteredCount(list);
      goals.push(goal(`bank_${id}`, EVENTS[id].icon, `${EDU_BANK_INFO[id].name} mastered`, EDU.pandasWeight, (EDU.pandasWeight * done) / Math.max(1, list.length), done, list.length));
    });
  }
  if (stage >= 2 && state.python) {
    const course = PY_COURSE.reduce((a, t, i) => a + (pyMastered().includes(t.name) ? 1 : Math.min(1, (state.python.course[i] || 0) / pyCourseHours(i))), 0);
    goals.push(
      goal("python", "🐍", "Python at 100", 1, unit(s.skills.python), unit(s.skills.python) >= 1 ? 1 : 0, 1),
      goal("course", "📚", "Python course", PY_COURSE.length, course, pyMastered().length, PY_COURSE.length),
      flag("invitational", "🐍", PY_EVENT_NAME, state.python.wonYears.length > 0),
      flag("sweep", "🧹", "Clean sweep (3–0)", state.trophies.sweeps.length > 0),
      flag("finished", "🌟", "Game complete", !!state.gameComplete),
    );
  }
  // Never below the best each goal has reached.
  const best = state.completion.best;
  goals.forEach((g) => (g.got = Math.max(g.got, Math.min(g.w, best[g.id] || 0))));
  return goals;
}
// Records each goal's best so far (once a day, and whenever it's shown).
function updateCompletion() {
  const best = state.completion.best;
  completionGoals().forEach((g) => (best[g.id] = Math.max(best[g.id] || 0, g.got)));
}
// Whole percent, rounded down: 100 only when everything in view is done.
function completionPct(stage = completionStage()) {
  const goals = completionGoals(stage);
  const w = goals.reduce((a, g) => a + g.w, 0), got = goals.reduce((a, g) => a + g.got, 0);
  return Math.floor((100 * got) / w + 1e-9);
}
function completionBarHtml(pct) {
  return `<div class="completion-bar"><div class="completion-fill" style="width:${pct}%"></div></div>`;
}
// PocketLacaze plays to your league — one league easier the first time
// (below the top), since your Mobile Excel starts from nothing.
function mobTierFor() {
  if (inTop()) return 0;
  const tier = MOB_BY_TIER[state.leagueTier] ? state.leagueTier : 4;
  return state.mobile && state.mobile.firstYear === state.year ? Math.min(4, tier + 1) : tier;
}
// "League 3" — or the top tier's own name.
function lg(tier) {
  return Number(tier) === TOP_TIER ? TOP_LEAGUE_NAME : `League ${tier}`;
}
// Leagues the tabs show: 1–5, and the top tier once you've been there.
function tabTiers() {
  return state.peakLeagueTier === TOP_TIER ? [TOP_TIER, 1, 2, 3, 4, 5] : [1, 2, 3, 4, 5];
}
function tabLabel(t) {
  return t === TOP_TIER ? "Titan" : `L${t}`;
}
function leagueSizeFor(tier) {
  return tier === TOP_TIER ? topSize() : BAL.leagueSize;
}
// The top tier's size this season: its players, you included (a save from
// before YunyiQue joined plays out its 10-player season first).
function topSize() {
  const s = liveState();
  const n = s && s.rivals ? s.rivals.filter((r) => r.league === TOP_TIER).length : 0;
  return n ? n + 1 : TOP_SIZE;
}
// An odd-sized league needs a round more per round robin: each round, one
// player has a bye week.
function roundsFor(tier) {
  if (tier !== TOP_TIER) return BAL.seasonRounds;
  const n = topSize();
  return (n % 2 ? n : n - 1) * (BAL.topRoundRobins || 1);
}
function playoffSizeFor(tier) {
  return tier === TOP_TIER ? TOP_PLAYOFF_SIZE : BAL.playoffSize;
}
// Every league running this season: 1–5, plus the top tier once you're in it.
function leagueTiers(playerTier = state.leagueTier) {
  return playerTier === TOP_TIER ? [TOP_TIER, 1, 2, 3, 4, 5] : [1, 2, 3, 4, 5];
}
// Training camp: the player's playoff window, a week a round.
function campDays() {
  return playerStages().length * BAL.roundIntervalDays;
}
// The skills a match is about: the seven — or, at the top, its three.
function playSkillKeys() {
  if (exhibitionEvent) return [EVENTS[exhibitionEvent].skill.key];
  const sw = swapEvent();
  if (sw) return [EVENTS[sw].skill.key];
  return inTop() ? TOP_SKILL_KEYS : SKILL_KEYS;
}
// Every skill you have a value for.
function allSkillKeys() {
  return SKILL_KEYS.concat(TOP_SKILL_KEYS.filter((k) => state.stats.skills[k] != null), EVENT_SKILL_KEYS.filter((k) => state.stats.skills[k] != null));
}
function topMovesFor(names) {
  return TOP_TECHNIQUES.filter((t) => names.includes(t.name));
}
function playerTopMoves() {
  // In an invitational (its game, or its preseason at the top), only its course counts.
  const ev = exhibitionEvent || swapEvent();
  return ev ? evMoves(ev) : topMovesFor(state.employment.techniquesMastered || []);
}
function rivalTopMoves(r) {
  return r && r.top ? topMovesFor(r.top.moves) : [];
}
function movesEdge(moves, key) {
  return moves.reduce((a, m) => a + ((m.edge && (m.edge[key] || m.edge["*"])) || 0), 0);
}
function movesSeconds(moves) {
  return moves.reduce((a, m) => a + (m.seconds || 0), 0);
}
function movesPerf(moves) {
  return moves.reduce((a, m) => a + (m.perf || 0), 0);
}
function movesGolf(moves) {
  return moves.some((m) => m.golf);
}

/* ---------------------------------------------------------------------- */
/* The 7 case specialties                                                 */
/* ---------------------------------------------------------------------- */
const SKILLS = [
  { key: "data", name: "Data Analysis", icon: "📈" },
  { key: "map", name: "Mapping", icon: "🗺️" },
  { key: "text", name: "Text Parsing", icon: "📝" },
  { key: "games", name: "Game Logic", icon: "🎲" },
  { key: "math", name: "Math & Formula", icon: "🔢" },
  { key: "time", name: "Time & Dates", icon: "⏱️" },
  { key: "cards", name: "Cards & Rand", icon: "🃏" },
];
const SKILL_KEYS = SKILLS.map((s) => s.key);
function skillMeta(key) {
  const ev = Object.values(EVENTS).find((E) => E.skill.key === key);
  return SKILLS.find((s) => s.key === key) || TOP_SKILLS.find((s) => s.key === key) || (ev && ev.skill);
}
function coachKey(key) {
  return `coach_${key}`;
}
// Each round focuses on 1-3 randomly chosen skills, revealed only once the
// previous round's week is over — the other 4-6 skills can't be trained
// (and quietly rust) until they come up again.
function rollActiveSkills() {
  let n = 1;
  for (let r = Math.random(); n < 3 && r >= BAL.focusSkillOdds[n]; n++) r -= BAL.focusSkillOdds[n];
  const pool = playSkillKeys().slice();
  n = Math.min(n, pool.length);
  const picked = [];
  for (let i = 0; i < n; i++) {
    const idx = randInt(0, pool.length - 1);
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}
function isPreseason() {
  const s = liveState(); // safe while a new career's state is still being built
  return !!s && s.seasonPhase === "preseason";
}
// Regular season and playoffs: the stretch with a match every week.
function inSeason() {
  return state.seasonPhase === "regular" || state.seasonPhase === "playoffs";
}
// Only in-season weeks have a match to prepare for, so only they restrict
// training to that week's revealed 1-3 active skills. Preseason and the
// off-season (including training camp) open all 7.
function trainableSkills() {
  if (inSeason()) return byeChoice() === "train" ? playSkillKeys() : state.activeSkills;
  // Below the top, the invitational's skill trains alongside the seven.
  const al = alongsideEvent();
  return al ? playSkillKeys().concat([EVENTS[al].skill.key]) : playSkillKeys();
}

// Initial rating bands per league tier (1 = top, 5 = bottom) — only used to
// seed a fresh roster. Ratings drift from there via real simulated results.
const LEAGUE_RATING_BANDS = {
  0: [2100, 2650],
  1: [1350, 1900],
  2: [1000, 1400],
  3: [750, 1050],
  4: [550, 800],
  5: [350, 600],
};

// Staff: 7 skill coaches (5 levels) and 7 support roles (3 levels). Each
// level's fields are that level's total (not additive) effect, and
// state.upgrades[key] is the highest level unlocked. Staff are hired a week
// at a time (see hireStaff). Each level is a one-off fee to unlock — only
// once your peak league allows it — plus a weekly wage to have that level
// on hand. Level 1 is free to unlock. Wages are tuned so
// your weekly spare money covers ~90% of what you'd want in a 1-skill week
// and ~40% in a 3-skill week, in every league at that league's best level.
const SKILL_COACH_LEVELS = [
  { cost: 0, wage: 185, unlock: 5, bonus: 0.05, capAdd: 10 },
  { cost: 600, wage: 245, unlock: 4, bonus: 0.1, capAdd: 20 },
  { cost: 1000, wage: 300, unlock: 3, bonus: 0.15, capAdd: 30 },
  { cost: 1600, wage: 360, unlock: 2, bonus: 0.22, capAdd: 40 },
  { cost: 2500, wage: 470, unlock: 1, bonus: 0.3, capAdd: 50 },
];
const SUPPORT_LEVEL_FEES = [0, 500, 1200];
const SUPPORT_LEVEL_UNLOCK = [5, 3, 1];
const SUPPORT_WAGES = {
  physio: [30, 48, 75],
  nutritionist: [20, 32, 50],
  manager: [20, 32, 50],
  sleepApp: [15, 24, 38],
  meditation: [15, 24, 38],
  recovery: [15, 24, 38],
  psych: [15, 24, 38],
};
const UPGRADES = {};
SKILLS.forEach((sk) => {
  UPGRADES[coachKey(sk.key)] = {
    name: `${sk.name} Coach`,
    icon: sk.icon,
    levels: SKILL_COACH_LEVELS.map((lvl) => ({
      cost: lvl.cost,
      wage: lvl.wage,
      unlock: lvl.unlock,
      bonus: lvl.bonus,
      desc: `+${Math.round(lvl.bonus * 100)}% training, ceiling ${BAL.skillShopCapBase + lvl.capAdd}`,
    })),
  };
});
Object.assign(UPGRADES, {
  physio: {
    name: "Sports Physio",
    icon: "🩺",
    levels: [
      { injuryReduceMult: 0.8, exerciseBonus: 0.05, desc: "-20% injury risk, +5% Gym gains, Health ceiling 80" },
      { injuryReduceMult: 0.65, exerciseBonus: 0.1, desc: "-35% injury risk, +10% Gym gains, Health ceiling 90" },
      { injuryReduceMult: 0.5, exerciseBonus: 0.18, desc: "-50% injury risk, +18% Gym gains, Health ceiling 100" },
    ],
  },
  sleepApp: {
    name: "Sleep Coach App",
    icon: "💤",
    levels: [
      { sleepDebtMult: 0.85, restBonus: 1, desc: "-15% Rest lost from poor sleep, +1 Rest a night of 7h+" },
      { sleepDebtMult: 0.75, restBonus: 2, desc: "-25% Rest lost from poor sleep, +2 Rest a night of 7h+" },
      { sleepDebtMult: 0.6, restBonus: 3, desc: "-40% Rest lost from poor sleep, +3 Rest a night of 7h+" },
    ],
  },
  nutritionist: {
    name: "Nutritionist",
    icon: "🥗",
    levels: [
      { nutritionGainMult: 1.15, nutritionDecayMult: 0.85, desc: "+15% Nutrition gain, -15% Nutrition lost when neglected" },
      { nutritionGainMult: 1.3, nutritionDecayMult: 0.7, desc: "+30% Nutrition gain, -30% Nutrition lost when neglected" },
      { nutritionGainMult: 1.5, nutritionDecayMult: 0.5, desc: "+50% Nutrition gain, -50% Nutrition lost when neglected" },
    ],
  },
  meditation: {
    name: "Meditation Coach",
    icon: "🧘",
    levels: [
      { reliefMult: 1.2, desc: "+20% Calm relief from Relax" },
      { reliefMult: 1.4, desc: "+40% Calm relief from Relax" },
      { reliefMult: 1.65, desc: "+65% Calm relief from Relax" },
    ],
  },
  recovery: {
    name: "Recovery Program",
    icon: "🧊",
    levels: [
      { injuryDaysReduce: 1, detrainMult: 0.7, desc: "-1 day injury duration (even mid-injury), -30% detraining" },
      { injuryDaysReduce: 2, detrainMult: 0.45, desc: "-2 days injury duration (even mid-injury), -55% detraining" },
      { injuryDaysReduce: 3, detrainMult: 0.2, desc: "-3 days injury duration (even mid-injury), -80% detraining" },
    ],
  },
  // 👪 Support's bar starts higher (it's a head start, added while hired).
  psych: {
    name: "Sports Psychologist",
    icon: "🧠",
    levels: [
      { supportStart: 55, desc: "👪 Support bar starts match weeks at 55% good (not 50%)" },
      { supportStart: 60, desc: "👪 Support bar starts match weeks at 60% good" },
      { supportStart: 65, desc: "👪 Support bar starts match weeks at 65% good" },
    ],
  },
  manager: {
    name: "Team Manager",
    icon: "🧑‍💼",
    levels: [
      // Negotiates the coaches' contracts: their wages drop while hired.
      { rankLossMult: 0.9, coachWageMult: 0.95, desc: "-10% rating lost on defeat, -5% coach wages" },
      { rankLossMult: 0.8, coachWageMult: 0.9, desc: "-20% rating lost on defeat, -10% coach wages" },
      { rankLossMult: 0.65, coachWageMult: 0.85, desc: "-35% rating lost on defeat, -15% coach wages" },
    ],
  },
});
// Support fees, wages and unlocks are shared by level — filled in here.
Object.keys(SUPPORT_WAGES).forEach((key) => {
  UPGRADES[key].levels.forEach((lvl, i) => {
    lvl.cost = SUPPORT_LEVEL_FEES[i];
    lvl.wage = SUPPORT_WAGES[key][i];
    lvl.unlock = SUPPORT_LEVEL_UNLOCK[i];
  });
});

// Highest level unlocked (fee paid; level 1 is free, so always at least 1).
function upgradeLevel(key) {
  return Math.max(1, state.upgrades[key] || 0);
}
// Level hired for this week (0 = not hired). Staff only do anything while
// hired, so every effect below reads this, not the unlocked level.
function hiredLevel(key) {
  return (state.staff && state.staff.hired && state.staff.hired[key]) || 0;
}
// The level whose effect applies today: the one hired this week — or, at
// the training camp, its own staff: every support role at the best level
// your league allows and every coach at the highest level you've unlocked.
function staffLevel(key) {
  if (!UPGRADES[key]) return 0; // Python, Mobile and Titan skills have no coach
  if (inCamp()) return key.startsWith("coach_") ? upgradeLevel(key) : leagueStaffLevel(key);
  return hiredLevel(key);
}
function upgradeEffect(key) {
  const lvl = staffLevel(key);
  return lvl > 0 ? UPGRADES[key].levels[lvl - 1] : null;
}
// Skill coaches are half price in preseason (annual leave).
function coachSaleActive() {
  return state.seasonPhase === "preseason";
}
// A level's weekly wage right now (after any preseason discount).
// A hired Team Manager takes a share off coaches' wages, on top of it.
function staffWage(key, level) {
  const wage = UPGRADES[key].levels[level - 1].wage;
  if (!key.startsWith("coach_")) return wage;
  return Math.ceil(wage * (coachSaleActive() ? BAL.preseasonCoachPrice : 1) * coachWageMult());
}
function coachWageMult() {
  const m = upgradeEffect("manager");
  return m ? m.coachWageMult : 1;
}
// This week's wage for a level, pro-rated by the days left in the week
// (today included) and rounded up to the dollar.
function staffCost(key, level) {
  const wage = staffWage(key, level);
  return Math.ceil((wage * daysLeftInCalendarWeek()) / 7);
}
// The best level your best league so far allows (at least 1).
function leagueStaffLevel(key) {
  let lvl = 1;
  while (canUnlockLevel(key, lvl + 1)) lvl++;
  return lvl;
}
function canUnlockLevel(key, level) {
  const lvl = UPGRADES[key].levels[level - 1];
  return !!lvl && state.peakLeagueTier <= lvl.unlock;
}
// Hiring someone already on this week moves them up a level: you pay only
// the difference in wages for the days left.
function staffUpgradeCost(key, level) {
  const now = hiredLevel(key);
  return Math.max(0, staffCost(key, level) - (now ? staffCost(key, now) : 0));
}
function hireStaff(key, level) {
  // At camp, camp's own staff cover everything: no hiring until it's over.
  if (inCamp()) return false;
  if (level <= hiredLevel(key) || level < 1 || level > upgradeLevel(key)) return false;
  const cost = staffUpgradeCost(key, level);
  if (state.cash < cost) return false;
  state.cash -= cost;
  state.yearCashFlow.expenses += cost;
  state.staff.hired[key] = level;
  applyRecoveryToInjury();
  return true;
}
// A Recovery Program shortens an injury: by its level's days when hired
// before it, or — hired (or moved up) mid-injury — off the days left, at
// least 1 left. Each injury counts it once: injury.reduced is the days
// already taken off, so rehiring never takes off more.
function applyRecoveryToInjury() {
  const inj = state.injury, eff = upgradeEffect("recovery");
  if (!inj || !inj.active || !eff) return;
  const extra = eff.injuryDaysReduce - (inj.reduced || 0);
  if (extra <= 0) return;
  const before = inj.daysLeft;
  inj.daysLeft = Math.max(1, inj.daysLeft - extra);
  inj.reduced = eff.injuryDaysReduce;
  if (inj.daysLeft < before) {
    logEvent(`🧊 Recovery Program: injury shortened by ${before - inj.daysLeft} ${before - inj.daysLeft === 1 ? "day" : "days"} — Gym back in ${inj.daysLeft} ${inj.daysLeft === 1 ? "day" : "days"}.`, "event-good");
  }
}
const SUPPORT_KEYS = ["physio", "nutritionist", "manager", "sleepApp", "meditation", "recovery", "psych"];

// 🎟️ Family Tickets: family & friends in the crowd — +10% good on this
// match's 👪 Support bar. Once per match (each invitational game too).
const FAMILY_TICKETS = { icon: "🎟️", name: "Family Tickets", price: 150, good: 10 };
function ticketsBooked() {
  return !!(state.support && state.support.tickets);
}
function buyFamilyTickets() {
  if (!supportActive() || ticketsBooked() || state.cash < FAMILY_TICKETS.price) return false;
  state.cash -= FAMILY_TICKETS.price;
  state.yearCashFlow.expenses += FAMILY_TICKETS.price;
  if (!state.support) state.support = { good: 50 };
  state.support.tickets = true;
  logEvent(`${FAMILY_TICKETS.icon} ${FAMILY_TICKETS.name} (−$${FAMILY_TICKETS.price}): 👪 Support +${FAMILY_TICKETS.good}% good for this match.`, "event-good");
  return true;
}
// What's added on top of the hours: the psychologist's head start and tickets.
function supportBonus() {
  const psych = upgradeEffect("psych");
  return (psych ? psych.supportStart - 50 : 0) + (ticketsBooked() ? FAMILY_TICKETS.good : 0) + supportProOffset();
}

// Energy items: an instant top-up, each usable once a week. The cheap ones
// crash the next day.
const ENERGY_ITEMS = [
  { key: "coffee", icon: "☕", name: "Coffee", price: 40, rest: 10, composure: 0, crash: { rest: 4, composure: 0 } },
  { key: "energy", icon: "🧃", name: "Energy Drink", price: 90, rest: 15, composure: 10, crash: { rest: 5, composure: 3 } },
  { key: "spa", icon: "💆", name: "Spa Day", price: 250, rest: 10, composure: 30, crash: null },
];
// Equipment: bought outright (never pro-rated), works until the current
// year ends, then it's gone.
// Prices keep real-life proportions (monitor < headphones < chair <
// mattress < PC), scaled to the game's money.
const EQUIPMENT = [
  { key: "monitor", icon: "🖥️", name: "Second Monitor", price: 700, desc: "+5% skill training", training: 0.05 },
  { key: "pc", icon: "💻", name: "Gaming PC", price: 5000, desc: "+10% skill training", training: 0.1 },
  { key: "chair", icon: "🪑", name: "Ergonomic Chair", price: 2400, desc: "−20% Gym injury risk", injuryMult: 0.8 },
  // Half a point, not a whole one: +1 exactly covered a missing Relax hour
  // alongside 7h sleep's bonus — a free hour a day.
  { key: "headphones", icon: "🎧", name: "Noise-cancelling Headphones", price: 900, desc: "+0.5 Calm a day", calmPerDay: 0.5 },
  { key: "mattress", icon: "🛏️", name: "Memory-foam Mattress", price: 2800, desc: "−25% Rest lost from short sleep", sleepDebtMult: 0.75 },
];
function ownsEquipment(key) {
  return !!(state.equipment && state.equipment.owned[key]);
}
function ownedEquipment() {
  return EQUIPMENT.filter((e) => ownsEquipment(e.key));
}
// Combined effect of everything owned (bonuses add, multipliers multiply).
function equipmentEffects() {
  const eff = { training: 0, injuryMult: 1, calmPerDay: 0, sleepDebtMult: 1 };
  for (const e of ownedEquipment()) {
    eff.training += e.training || 0;
    eff.injuryMult *= e.injuryMult || 1;
    eff.calmPerDay += e.calmPerDay || 0;
    eff.sleepDebtMult *= e.sleepDebtMult || 1;
  }
  return eff;
}
function buyEquipment(key) {
  const e = EQUIPMENT.find((x) => x.key === key);
  if (!e || ownsEquipment(key) || state.cash < e.price) return false;
  state.cash -= e.price;
  state.yearCashFlow.expenses += e.price;
  state.equipment.owned[key] = true;
  logEvent(`${e.icon} Bought ${e.name} (−$${fmt(e.price)}): ${e.desc} until Year ${state.year} ends.`, "event-good");
  return true;
}
function itemUsed(key) {
  return !!(state.items && state.items.used[key]);
}
function useEnergyItem(key) {
  const item = ENERGY_ITEMS.find((i) => i.key === key);
  if (!item || itemUsed(key) || state.cash < item.price) return false;
  state.cash -= item.price;
  state.yearCashFlow.expenses += item.price;
  const s = state.stats;
  const restGain = Math.min(item.rest, 100 - s.rest);
  const compGain = Math.max(0, Math.min(item.composure, 100 - s.composure));
  s.rest += restGain;
  s.composure += compGain;
  state.items.used[key] = true;
  if (item.crash) {
    state.items.crash.rest += item.crash.rest;
    state.items.crash.composure += item.crash.composure;
  }
  const gains = [item.rest ? `Rest +${fmt(restGain)}` : "", item.composure ? `Calm +${fmt(compGain)}` : ""].filter(Boolean).join(", ");
  const crashText = item.crash ? ` — crash tomorrow` : "";
  logEvent(`${item.icon} ${item.name} (−$${item.price}): ${gains}${crashText}`, "event-good");
  return true;
}
function isAutoRehire(key) {
  return !!(state.staff.auto && state.staff.auto[key]);
}
// A week's contracts just ended: staff on auto-rehire are kept on
// at the same level for the new week if the cash is there; everyone else
// waits to be hired again.
function staffWeekEnded(ended) {
  // At camp, staff are paused (no wages): auto-rehire waits until it's over.
  if (inCamp()) {
    const keep = Object.fromEntries(Object.entries(ended).filter(([key]) => isAutoRehire(key)));
    state.staff.paused = { ...(state.staff.paused || {}), ...keep };
    logEvent(`📋 Staff contracts have ended. 🏕️ At camp they're paused — no wages${Object.keys(keep).length ? "; auto-rehire picks them up again after camp" : ""}.`, "event-season");
    return;
  }
  const rehired = [];
  const missed = [];
  let others = 0;
  // The manager first, so coaches rehired after get the discount.
  for (const key of Object.keys(ended).sort((x, y) => (y === "manager") - (x === "manager"))) {
    const level = ended[key];
    const name = `${UPGRADES[key].name} Lv${level}`;
    if (!isAutoRehire(key)) {
      others += 1;
      continue;
    }
    const cost = staffCost(key, level);
    if (hireStaff(key, level)) rehired.push(`${name} ($${fmt(cost)})`);
    else {
      // Can't pay: the switch turns itself off rather than quietly retrying.
      state.staff.auto[key] = false;
      missed.push({ name, cost });
    }
  }
  state.staff.missed = missed;
  const parts = ["📋 Staff contracts have ended."];
  if (rehired.length) parts.push(`🔁 Auto-rehired ${rehired.join(", ")}.`);
  if (others) parts.push(`Hire ${rehired.length ? "the rest" : "for the new week"} in 🧑‍🏫 Staff.`);
  logEvent(parts.join(" "), "event-season");
  for (const m of missed) {
    logEvent(`🔁 Couldn't afford to rehire ${m.name} ($${fmt(m.cost)}) — not hired this week, and auto-rehire is now off.`, "event-bad");
  }
}
function unlockStaffLevel(key) {
  const next = upgradeLevel(key) + 1;
  const lvl = UPGRADES[key].levels[next - 1];
  if (!lvl || !canUnlockLevel(key, next) || state.cash < lvl.cost) return false;
  state.cash -= lvl.cost;
  state.yearCashFlow.expenses += lvl.cost;
  state.upgrades[key] = next;
  return true;
}
// Today's injury chance from Gym hours — shared by the roll in resolveDay()
// and the "#% 🤕" readout on the Gym row so the two always agree.
function injuryChance(gymHours) {
  const physioEff = upgradeEffect("physio");
  const mult = (physioEff ? physioEff.injuryReduceMult : 1.0) * equipmentEffects().injuryMult * (proPerks() ? BAL.proInjuryMult : 1);
  return clamp(gymHours * BAL.injuryChancePerHour * mult, 0, 1);
}
function physCap() {
  return BAL.statCapBase + BAL.statCapPerLevel * staffLevel("physio");
}
// Effective skill ceiling stacks two independent gates: the hired coach's
// level (per skill, 5 levels) and the highest league ever reached (peak
// tier) — full for a specialisation, otherSkillCapGap lower for the rest.
function skillShopCap(key) {
  return BAL.skillShopCapBase + BAL.skillShopCapPerLevel * staffLevel(coachKey(key));
}
function isSpecialisation(key, s = state) {
  return (s.specialisations || []).includes(key);
}
// The league's cap for a skill (no key: a specialisation's, the top one).
function leagueSkillCap(key = null, s = state) {
  const top = LEAGUE_SKILL_CAP[s.peakLeagueTier] || LEAGUE_SKILL_CAP[5];
  return key && !isSpecialisation(key, s) ? top - BAL.otherSkillCapGap : top;
}
function skillCap(key) {
  if (isTopSkill(key) || isEventSkill(key)) return 100; // no coaches, no league caps
  return Math.min(skillShopCap(key), leagueSkillCap(key));
}
// A skill's experience: also its floor — it never rusts below it, and
// dropping it as a specialisation never takes it below it either.
function skillXp(key, s = state) {
  return (s.stats.xp && s.stats.xp[key]) || 0;
}
// Where a skill lands if it stops being a specialisation: the lower cap, or
// its XP if that's higher (never above where it is now).
function specDropTo(key, s = state) {
  return Math.min(s.stats.skills[key], Math.max(leagueSkillCap(key, s), skillXp(key, s)));
}
// Sets your specialisations. A skill that stops being one drops straight
// to the lower cap — or to its XP, if that's higher. Returns what was
// lost: [{ key, from, to }].
function setSpecialisations(keys, s = state) {
  s.specialisations = keys.slice(0, BAL.specialisationCount);
  const losses = [];
  SKILL_KEYS.forEach((k) => {
    const to = specDropTo(k, s);
    if (s.stats.skills[k] > to + 1e-9) {
      losses.push({ key: k, from: s.stats.skills[k], to });
      s.stats.skills[k] = to;
    }
  });
  return losses;
}
// The number after the slash (plan and Career): the most a skill can reach
// or hold right now — its training ceiling, or what its XP holds it at if
// that's higher. So a skill held at 80 by its XP
// with no coach reads 80/80 (safe, maxed for now), while one above its
// ceiling that XP doesn't hold reads e.g. 58/50 (it rusts without an hour).
function skillShownCap(key) {
  const cap = skillCap(key);
  if (isTopSkill(key) || isEventSkill(key)) return cap;
  const held = Math.min(state.stats.skills[key], skillXp(key));
  return Math.max(cap, Math.floor(held + 1e-9));
}
// What sets that number, for Career's "cap: …" note.
function skillShownCapCause(key) {
  const shown = skillShownCap(key);
  if (shown <= skillCap(key)) return skillCapCause(key);
  return shown >= leagueSkillCap(key) ? `${lg(state.peakLeagueTier)}${isSpecialisation(key) ? "" : ", not a ⭐"}` : "XP";
}
// Which gate is holding a skill's ceiling down — tells the player whether
// the fix is hiring a coach (Staff) or a promotion (peak league).
function skillCapCause(key) {
  if (isTopSkill(key) || isEventSkill(key)) return null;
  const shop = skillShopCap(key);
  const league = leagueSkillCap(key);
  if (Math.min(shop, league) >= 100) return null;
  const lvl = staffLevel(coachKey(key));
  const coachText = lvl > 0 ? `${inCamp() ? "camp " : ""}Coach Lv${lvl}` : "no coach";
  const leagueText = `${lg(state.peakLeagueTier)}${isSpecialisation(key) ? "" : ", not a ⭐"}`;
  if (shop < league) return coachText;
  if (league < shop) return leagueText;
  return `${coachText} + ${leagueText}`;
}
// 🏆 A pro's day: the minimums that change while you're pro (see BAL).
function proPerks(s = state) {
  return !!(s && s.employment && s.employment.status === "pro");
}
// 🥤 The sponsor's energy drinks: in use on a pro's working days (not on
// annual leave or at camp).
function fridgeInUse(s = state) {
  return proPerks(s) && !onLeave(s.employment.status, s) && !inCamp(s);
}
function fridgeDrinks(s = state) {
  return fridgeInUse(s) ? (s.employment.fridge == null ? BAL.fridgeSize : s.employment.fridge) : 0;
}
// The sleep Rest needs tonight: 7h, or 4h with a drink in the fridge.
function sleepMin(s = state) {
  return fridgeDrinks(s) > 0 ? BAL.proSleepWithDrinks : BAL.idealSleep;
}
function relaxMin(s = state) {
  return proPerks(s) ? BAL.proRelaxMin : BAL.relaxComposureThreshold;
}
function gymMin(s = state) {
  return proPerks(s) ? BAL.proGymMin : BAL.detrainThresholdHours;
}
function supportMaxHours(s = state) {
  return proPerks(s) ? BAL.proSupportMaxHours : BAL.supportMaxHours;
}
// A pro's Support bar starts match weeks lower (25% good, not 50%).
function supportProOffset(s = state) {
  return proPerks(s) ? BAL.proSupportStart - 50 : 0;
}
function restTrainingMultiplier(rest, sleepH = 0, min = sleepMin()) {
  const floor = BAL.restTrainingBoostFloor;
  const base = 1 + clamp((rest - floor) / (100 - floor), 0, 1);
  // Overcharge: with Rest already full, every hour of sleep past what Rest
  // needs (7h; 4h for a pro with a drink) pushes the day's training past
  // ×2 — +⅓ an hour for 3 hours (×3), then +½ an hour, up to ×4.
  if (rest >= 100 - 1e-6 && sleepH > min) {
    const x = sleepH - min;
    const over = x <= 3 ? 2 + x / 3 : Math.min(4, 3 + (x - 3) / 2);
    return Math.max(base, over);
  }
  return base;
}
// Calm's reserve: above 100 it fades a little each day, and gains past 100
// bank at half rate up to the cap. Losses come straight off (the reserve
// drains first, since it's on top).
function applyCalmChange(calm, delta) {
  let c = calm > 100 ? Math.max(100, calm - BAL.calmBankFade) : calm;
  if (delta > 0) {
    const toHundred = Math.min(delta, Math.max(0, 100 - c));
    c += toHundred + (delta - toHundred) * BAL.calmBankRate;
  } else {
    c += delta;
  }
  return clamp(c, 0, BAL.calmBankCap);
}
function calmBank(calm = state.stats.composure) {
  return Math.max(0, calm - 100);
}
// Sleep's Calm bonus: half at the ideal 7h, full from 8h.
function sleepComposureBonus(sleepH) {
  if (sleepH >= BAL.idealSleep + 1) return BAL.sleepComposureBonusLong;
  if (sleepH >= BAL.idealSleep) return BAL.sleepComposureBonusIdeal;
  return 0;
}
function composureMatchMultiplier(composure) {
  if (composure >= BAL.composureMatchMid) return 1.0;
  if (composure >= BAL.composureMatchLow) return 0.75;
  return 0.5;
}
// How many hours the day actually has to allocate, driven by Nutrition —
// linear between the floor (at/below the low anchor) and a full 24h
// (at/above the high anchor).
// Today's full budget: Nutrition's cap plus any carb-loaded hours banked
// by yesterday's extra Food.
function todayHours() {
  if (inCamp()) return 24 - CAMP.activityHours;
  return dailyHoursCap(state.stats.nutrition) + (state.carbHours || 0);
}
// Carb loading: once Nutrition is already full (100 at the start of the
// day, as shown), each Food hour past the 1h minimum banks one extra hour
// for tomorrow only (up to 3, at Food's 4h max). Exactly 1:1, so it moves
// hours between days rather than adding any. Below 100 the extra Food goes
// into Nutrition as usual.
function carbHoursFrom(foodH, nutrition) {
  if (Math.round(nutrition) < 100) return 0;
  return clamp((foodH || 0) - BAL.skillDecayThresholdHours, 0, BAL.carbLoadMaxHours);
}
function dailyHoursCap(nutrition) {
  const { nutritionHoursCapLow: lo, nutritionHoursCapHigh: hi, dailyHoursFloor: floor, dailyHoursCeiling: ceil } = BAL;
  if (nutrition <= lo) return floor;
  if (nutrition >= hi) return ceil;
  const t = (nutrition - lo) / (hi - lo);
  return Math.round(floor + t * (ceil - floor));
}

/* ---------------------------------------------------------------------- */
/* Employment: Work -> Pro, with Unemployed as the failure/recovery state  */
/* ---------------------------------------------------------------------- */
// The 7 skills' average (as shown, i.e. rounded) and the bar it must reach
// to go (or stay) pro — which depends on your best league.
function skillAverage() {
  return Math.round(SKILL_KEYS.reduce((a, k) => a + state.stats.skills[k], 0) / SKILL_KEYS.length);
}
function proAverageBar() {
  return BAL.goProAverage[Math.max(1, Math.min(state.peakLeagueTier, BAL.goProLeagueTier))];
}
function meetsProSkillBar() {
  return state.peakLeagueTier <= BAL.goProLeagueTier && skillAverage() >= proAverageBar();
}
function checkGoProEligible() {
  return !state.retired && meetsProSkillBar();
}
// Fractional strikes for falling short of the daily requirement — indexed by
// hours actually worked. Hand-tuned, not a formula: a near-miss costs far
// less than blowing the day off entirely, which always costs a full strike.
const WORK_STRIKE_TABLE = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.1, 0]; // Work: 9h/day required
const PRO_STRIKE_TABLE = [1, 0.7, 0.4, 0.2, 0.1, 0]; // Pro Duties: by hours short of what's required (4–7h)
function strikeAmount(hours, isPro) {
  const table = isPro ? PRO_STRIKE_TABLE : WORK_STRIKE_TABLE;
  // By hours short of what's required (a sponsored playoff day needs fewer).
  // No hours at all is always a full chance, however few are required.
  if (Math.floor(hours) <= 0) return 1;
  const short = (isPro ? proDutyHours() : requiredWorkHours("employed")) - Math.floor(hours);
  return table[clamp(table.length - 1 - short, 0, table.length - 1)];
}
// 🎁 Through to the playoffs and employed: your employer sponsors the run —
// Work needs only BAL.playoffWorkHours a day (still full pay) until you're
// out or the Final's been played.
function playoffSponsored(s = state) {
  return s.employment.status === "employed" && s.seasonPhase === "playoffs";
}
function employmentStrikeCount() {
  const raw = state.employment.strikes.reduce((sum, s) => sum + (s.amount != null ? s.amount : 1), 0);
  return Math.round(raw * 10) / 10;
}
// A pro's spare Pro Duties hours (past what's required): first the technique
// queue, then winning back chances (the most recent loss first), then — with
// nothing to learn and every chance kept — the next technique sooner.
// Returns where they'd go; apply: true does it.
function techniqueLeftToLearn(emp = state.employment) {
  const known = new Set([...(emp.techniquesMastered || []), ...emp.techniqueQueue.map((t) => t.name)]);
  return EXCEL_TECHNIQUES.some((n) => !known.has(n)) || (inTop() && TOP_TECHNIQUE_NAMES.some((n) => !known.has(n)));
}
function proSpareHours(extra, apply = false, emp = state.employment) {
  let left = Math.max(0, extra);
  const queueNeeds = emp.techniqueQueue.reduce((n, t) => n + Math.max(0, t.hoursNeeded - t.hoursDone), 0);
  const r = { technique: 0, mastered: [], chances: 0, chanceHours: 0, soonerDays: 0, soonerHours: 0, wasted: 0 };
  for (const t of emp.techniqueQueue) {
    if (left <= 0) break;
    const used = Math.min(left, Math.max(0, t.hoursNeeded - t.hoursDone));
    left -= used;
    r.technique += used;
    if (apply) {
      t.hoursDone += used;
      if (t.hoursDone >= t.hoursNeeded) r.mastered.push(t.name);
    }
    if (t.hoursDone + (apply ? 0 : used) < t.hoursNeeded) break;
  }
  // In tenths of a chance, so 0.7 + 0.3 is exactly 1.
  let tenths = Math.floor(left * BAL.proChanceBackPerHour * 10 + 1e-9);
  [...emp.strikes].sort((a, b) => b.day - a.day).forEach((st) => {
    const amt = Math.round((st.amount != null ? st.amount : 1) * 10), use = Math.min(amt, tenths);
    tenths -= use;
    r.chances += use / 10;
    if (apply) st.amount = (amt - use) / 10;
  });
  r.chances = Math.round(r.chances * 10) / 10;
  r.chanceHours = r.chances / BAL.proChanceBackPerHour;
  left = Math.max(0, left - r.chanceHours);
  if (apply) emp.strikes = emp.strikes.filter((st) => st.amount == null || st.amount > 0);
  if (left > 0 && r.technique >= queueNeeds && techniqueLeftToLearn(emp)) {
    // Up to the day before it's due: the day's own tick brings it.
    const room = Math.max(0, BAL.techniqueIntervalDays - 1 - emp.techniqueDayCounter);
    r.soonerDays = Math.min(room, left * BAL.proSpareTechniqueDaysPerHour);
    r.soonerHours = r.soonerDays / BAL.proSpareTechniqueDaysPerHour;
    left -= r.soonerHours;
    if (apply) emp.techniqueDayCounter += r.soonerDays;
  }
  r.wasted = Math.max(0, Math.round(left * 10) / 10);
  return r;
}
// Lives remaining before firing — the same number as the strike count, just
// framed as what's left (full at the start) instead of what's been lost.
function livesRemaining() {
  return Math.max(0, Math.round((BAL.strikesToFire - employmentStrikeCount()) * 10) / 10);
}
// A synthetic 0-100 "job security" readout for the Work/Pro Duties bar —
// full with no strikes, shrinking toward 0 as they stack up.
function jobSecurityPct() {
  return clamp((livesRemaining() / BAL.strikesToFire) * 100, 0, 100);
}
// Today's projected hit to job security if the day resolved right now at the
// current Work/Pro Duties slider position — feeds the bar's preview overlay
// so a shortfall visibly shows how much of today's lives it would cost.
// Chances due back today come back when the day resolves, so they're
// counted in too. On annual leave nothing can be lost — only regained.
function jobSecurityPreviewPct(hours, isPro) {
  const required = isPro ? proDutyHours() : requiredWorkHours("employed");
  const loss = onLeave() || hours >= required ? 0 : strikeAmount(hours, isPro);
  const kept = state.employment.strikes.filter((x) => state.day - x.day < BAL.strikeWindowDays);
  const used = kept.reduce((sum, x) => sum + (x.amount != null ? x.amount : 1), 0);
  // A pro's spare hours win chances back.
  const back = isPro && !onLeave() && !inCamp() && hours > required ? proSpareHours(hours - required).chances : 0;
  const previewLives = clamp(BAL.strikesToFire - used - loss + back, 0, BAL.strikesToFire);
  return clamp((previewLives / BAL.strikesToFire) * 100, 0, 100);
}
// Annual leave: all of preseason is paid time off from Work and Pro Duties.
// A job search carries on as normal.
function onLeave(st = state.employment.status, s = state) {
  return st !== "unemployed" && s.seasonPhase === "preseason";
}
// Days of leave left, today included — until the season starts.
function leaveDaysLeft() {
  return BAL.preseasonDays - state.phaseDay;
}
// What Pro Duties take, in a sentence.
function proDutiesText() {
  return eduOn() ? `${BAL.proDutyHoursMax - BAL.proStudyQs} to ${BAL.proDutyHoursMax}h a day of Pro Duties` : `${BAL.proDutyHoursRequired}h a day of Pro Duties`;
}
// …and why it varies (Knowledge mode on), to follow it.
function proDutiesWhy() {
  return eduOn() ? " (an hour less for each 🆕 New Features question you get right that week)" : "";
}
// A pro week: from the day after a match (or each 7 days off-season) —
// the 🆕 New Features study belongs to it.
function proWeekKey(s = state) {
  if (s.seasonPhase === "regular") return `${s.year}·r·${s.roundIndex}`;
  if (s.seasonPhase === "playoffs") return `${s.year}·p·${s.playoff ? s.playoff.stage : ""}`;
  return `${s.year}·${s.seasonPhase[0]}·${Math.floor((s.phaseDay || 0) / BAL.roundIntervalDays)}`;
}
// This week's study, once done: { key, right }.
function proWeekStudy() {
  const w = state.proWeek;
  return w && w.key === proWeekKey() ? w : null;
}
// Pro Duties hours a day this week: 7h less one a day per right answer
// (until it's been taken, the full 7h); Knowledge mode off: 5h.
function proDutyHours() {
  if (!eduOn()) return BAL.proDutyHoursRequired;
  const w = proWeekStudy();
  return BAL.proDutyHoursMax - (w ? w.right : 0);
}
// 🆕 The week's study is due: pro, working (not on leave, retired or at
// camp), Knowledge mode on, and not taken yet this week.
function proStudyDue() {
  return state.employment.status === "pro" && eduOn() && !state.retired && !onLeave() && !inCamp() && !proWeekStudy();
}
function requiredWorkHours(st = state.employment.status) {
  return st === "pro" ? proDutyHours() : st === "employed" ? (playoffSponsored() ? BAL.playoffWorkHours : BAL.workHoursRequired) : BAL.jobSearchMinHours;
}
function workMaxHours(st = state.employment.status, s = state) {
  if (onLeave(st, s)) return 0;
  if (st === "pro") return 12; // 5 required + headroom to push a technique
  if (st === "unemployed") return 16; // no requirement, just a generous daily ceiling
  return BAL.workHoursRequired + BAL.overtimeMaxHours; // Employed: overtime past the requirement
}
// Employed only: each hour past the requirement pays half the job's hourly
// rate — $4 at the starting $70/day, rising with raises.
function overtimeRate(emp = state.employment) {
  return Math.round(emp.workPay / BAL.workHoursRequired / 2);
}
function overtimePay(workH, emp = state.employment) {
  if (emp.status !== "employed") return 0;
  return Math.max(0, workH - BAL.workHoursRequired) * overtimeRate(emp);
}
function techniqueStatusText() {
  const q = state.employment.techniqueQueue;
  if (!q.length) {
    if (!techniqueLeftToLearn()) return "all mastered";
    return `📘 next in ${Math.max(1, Math.ceil(BAL.techniqueIntervalDays - state.employment.techniqueDayCounter))}d`;
  }
  const cur = q[0];
  // 📘 not the name, so the row fits on one line (the name's in Career).
  const behind = q.length > 1 ? ` (+${q.length - 1})` : "";
  return `📘 ${fmt(cur.hoursDone)}/${cur.hoursNeeded}h${behind}`;
}

/* ---------------------------------------------------------------------- */
/* Opponent name generation                                               */
/* ---------------------------------------------------------------------- */
// Hand-picked rival tags: Excel functions, features and puns paired with
// esports-style words. No word appears in more than one name, so a league
// table never reads as twenty variations on "Pivot". Each career draws 199
// of these at random (see generateRivalRoster).
const RIVAL_NAMES = [
  "TrimReaper", "CtrlFreak", "ShiftHappens", "RoundRobin", "CellShock", "RangeRover", "AbsoluteUnit",
  "PasteSpecialist", "FormatPainter", "EscapeArtist", "DivByZero", "InfiniteLoop", "NameBoxNebula",
  "TurnTheTables", "FormulaOne", "SumOfAllFears", "DAYDreamer", "HourGlass", "MinuteMan", "SecondSight",
  "TRUEGrit", "FALSEProphet", "DROPKick", "SmallFry", "BlankCanvas", "Excelsior", "TooltipSorcerer",
  "PVPredator", "NPERNoScope", "DDBDoubleTap", "REPTRepeater", "GridlockGorilla", "TracePrecedents",
  "VLOOKUPVandal", "XLOOKUPXenon", "HLOOKUPHawk", "SUMIFSensei", "COUNTIFCountess", "IFERRORImp",
  "LAMBDALynx", "FILTERFalcon", "SORTBYSamurai", "UNIQUEUnicorn", "SEQUENCESerpent", "TEXTJOINTitan",
  "CONCATCobra", "PROPERPaladin", "LEFTLeopard", "MIDMonk", "LENLlama", "RANDBandit", "OFFSETOutlaw",
  "IndirectIbis", "CHOOSEChimera", "SwitchSwift", "MAXIFSMaverick", "MINIFSMinotaur", "IFSIfrit",
  "XORXerxes", "NOTNecromancer", "ANDAndroid", "ISNUMBERNarwhal", "ISEVENIbex", "ADDRESSAdmiral",
  "INDEXAvalanche", "FINDFirefly", "SEARCHSentinel", "EXACTEnigma", "VALUEVanguard", "CLEANTempest",
  "SUBSTITUTESquid", "CODECobalt", "UNICHARUmbra", "NPVNomad", "IRRInferno", "PMTPanther", "XIRRXenomorph",
  "MIRRMirage", "FVFireball", "RATERampage", "SLNSlingshot", "MedianMantis", "ModeMongoose", "STDEVStallion",
  "PRODUCTSultan", "RANKRaven", "LARGELegend", "FrequencyFox", "QuantumQuartile", "PercentilePirate",
  "CORRELCougar", "LINESTRaccoon", "ForecastFerret", "TrendlineTiger", "OutlierOcelot", "VarianceVulcan",
  "TodayTyrant", "EOMonthEagle", "WorkdayWarlock", "DATEDIFDruid", "WeekdayWarrior", "YEARFRACYak",
  "WEEKNUMMoth", "EDATEEcho", "TRANSPOSETroll", "MMULTMammoth", "BYCOLBerserker", "MAPMagpie",
  "REDUCERaider", "SCANScavenger", "LETMaestro", "TAKETrickshot", "VSTACKViking", "HSTACKHurricane",
  "TOCOLToucan", "EXPANDElk", "PivotPoltergeist", "MacroMauler", "SlicerSpartan", "PowerQueryPilot",
  "FlashFillFinch", "AutoFitAce", "SparklineSprite", "GridlineGhost", "RibbonRogue", "SheetStorm",
  "WorkbookWizard", "TabTamer", "ColumnCrusher", "RowRider", "HeaderHunter", "FooterFiend", "FreezePaneYeti",
  "ChartChampion", "GanttGoblin", "WaterfallWarden", "HistogramHydra", "ScatterShark", "HeatmapHornet",
  "DashboardDuke", "TemplateTemplar", "HyperlinkHero", "GoalSeekGoose", "SolverSage", "ScenarioScout",
  "SpillSpecter", "ArrayArchitect", "VolatileViper", "CircularOrbit", "RelativeRonin", "ConditionalCrane",
  "GradientGryphon", "MergeMercenary", "WrapWraith", "BorderBison", "BoldBadger", "ItalicIguana",
  "CalibriCaptain", "ArialArcher", "UndoUndertaker", "RedoRaptor", "AltAvenger", "F4Fury", "F9Phoenix",
  "EnterEnforcer", "ClipboardKraken", "CursorCorsair", "CrosshairHeron", "AmpersandAsp", "NANinja",
  "DebugDemon", "ImmediateBear", "ModuleMarauder", "VariantVoyager", "WatchWindowWasp", "EvaluateEnvoy",
  "AuditAssassin", "ProtectedPython", "PadlockPuma", "PasswordPuffin", "HiddenHyena", "GroupGuru",
  "OutlineOtter", "SubtotalSphinx", "ConsolidateCrow", "ValidationVole", "PicklistDingo", "CheckboxCheetah",
  "ConnectionQueen", "RefreshRhino", "DAXDragon", "DelimiterDynamo", "CSVCyclone", "XLSXExile",
  "StatusBarSherpa", "ZoomZealot", "PageBreakPanda", "PrintAreaPelican", "LandscapeLion", "DataDaemon",
  "A1Alpha", "R1C1Rebel", "XFDFrontier", "BandedTrooper", "TimelineTerrapin", "IconSetImpala",
  "ColorScaleCoyote", "TopTenTurtle", "StructuredStork", "CalcChainCaracal", "BackstageMoose",
  "IterationIris", "CubeCrusader",
];
function shuffledRivalNames() {
  const names = RIVAL_NAMES.slice();
  for (let i = names.length - 1; i > 0; i--) {
    const j = randInt(0, i);
    [names[i], names[j]] = [names[j], names[i]];
  }
  return names;
}

/* ---------------------------------------------------------------------- */
/* Persistent league roster                                               */
/* ---------------------------------------------------------------------- */
// 199 persistent rivals distributed across the 5 leagues (40 per league),
// leaving exactly one slot in League 5 for the player to occupy. Every
// rival keeps its identity and rating for the life of the career, drifting
// via real simulated results and moving between tiers via promotion and
// relegation — same as the player.
function generateRivalRoster(playerTier) {
  const names = shuffledRivalNames();
  const rivals = [];
  let id = 0;
  // Whichever tier the player occupies gets one rival fewer, leaving the
  // player's slot open; every other tier is full.
  const countsByTier = { 1: BAL.leagueSize, 2: BAL.leagueSize, 3: BAL.leagueSize, 4: BAL.leagueSize, 5: BAL.leagueSize };
  countsByTier[playerTier] = BAL.leagueSize - 1;
  for (let tier = 1; tier <= 5; tier++) {
    const [lo, hi] = LEAGUE_RATING_BANDS[tier];
    for (let i = 0; i < countsByTier[tier]; i++) {
      const name = names[id % names.length];
      rivals.push(ensureRivalProfile({ id: id++, name, rating: randInt(lo, hi), league: tier, wins: 0, draws: 0, losses: 0, promotions: 0, relegations: 0 }));
    }
  }
  return rivals;
}

// Standard circle-method round-robin: N members (even), N-1 rounds, every
// member paired with every other exactly once, once per round. Members mix
// numeric rival ids and the "player" sentinel for whichever tier they're in.
// An odd N gets a "bye" member: whoever's paired with it sits that round out.
function generateRoundRobinSchedule(memberIds) {
  if (memberIds.length % 2) memberIds = [...memberIds, "bye"];
  const n = memberIds.length;
  const rounds = [];
  const fixed = memberIds[0];
  const rotating = memberIds.slice(1);
  for (let r = 0; r < n - 1; r++) {
    const ring = [fixed, ...rotating];
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      pairs.push([ring[i], ring[n - 1 - i]]);
    }
    rounds.push(pairs);
    rotating.unshift(rotating.pop());
  }
  return rounds;
}

// Builds a fresh round-robin schedule and a zeroed points table for every
// league tier at once (not just the player's) — this is what makes every
// league's standings live and visible from round 1, rather than only
// computable in one bulk pass once a season ends. Also derives the
// player's own 39-fixture schedule from their tier's round-robin so the
// rest of the game (getNextMatchInfo, processDayEnd, etc.) is unaffected.
function buildSeasonLeagueData(rivals, leagueTier) {
  const roundRobins = {};
  const points = {};
  for (const tier of leagueTiers(leagueTier)) {
    const memberIds = rivals.filter((r) => r.league === tier).map((r) => r.id);
    if (tier === leagueTier) memberIds.push("player");
    let rr = generateRoundRobinSchedule(memberIds);
    // The top tier plays its round robin several times over (by game length).
    if (tier === TOP_TIER) rr = Array.from({ length: BAL.topRoundRobins || 1 }, () => rr).flat();
    roundRobins[tier] = rr;
    points[tier] = {};
    memberIds.forEach((id) => {
      points[tier][id] = 0;
    });
  }
  const schedule = roundRobins[leagueTier].map((round) => {
    const pair = round.find((p) => p.includes("player"));
    const rivalId = pair[0] === "player" ? pair[1] : pair[0];
    if (rivalId === "bye") return { bye: true, rivalId: null, name: "🛌 Bye week", rating: null, played: false, win: null };
    const rival = rivals.find((r) => r.id === rivalId);
    return { rivalId, name: rival.name, rating: rival.rating, played: false, win: null };
  });
  return { roundRobins, points, schedule };
}

function findRival(id) {
  return state.rivals.find((r) => r.id === id);
}

/* ---------------------------------------------------------------------- */
/* State                                                                  */
/* ---------------------------------------------------------------------- */
// A day job's top rate: its start plus every raise it gets.
function workPayCap() {
  return BAL.workPayMin + BAL.payRaisePerYear * BAL.payRaiseMaxYears;
}
// Losing the sponsor: the next day job pays your pro rate, up to a day
// job's top rate (pay never drops further than the job allows).
function keepProPayForWork(emp) {
  emp.workPay = Math.max(emp.workPay, Math.min(emp.proPay, workPayCap()));
}
function freshState() {
  const leagueTier = 5;
  const rivals = generateRivalRoster(leagueTier);
  const leagueData = buildSeasonLeagueData(rivals, leagueTier);
  return {
    saveVersion: SAVE_VERSION,
    gameLength: BAL.gameLength, // "short" | "half" | "full" — see applyGameLength
    day: 1, // total career days played — flavor/log only
    playerName: null,
    year: 1,
    seasonPhase: "preseason", // preseason | regular | playoffs | offseason
    phaseDay: 0, // days elapsed in the current phase
    roundIndex: 0, // next regular-season fixture index (0-38)
    proHintShown: false, // 🏆 the "Pro in sight" card has been shown
    proWeek: null, // 🆕 this pro week's study: { key, right }
    proStudy: null, // 🆕 the study in progress: { key, qs, i, picks, started }
    bye: null, // 🛌 this bye week's choice: { year, round, choice }
    leagueTier, // 1 (top) - 5 (bottom); new careers start at the bottom
    peakLeagueTier: leagueTier, // numerically lowest (best) tier ever reached
    rivals, // 199 persistent named rivals, spanning all 5 leagues
    matchHistory: { mine: [], league: {} }, // see recordLeagueResult / recordMyMatch
    // hired: { [upgradeKey]: level } for this week only. auto: support staff
    // to rehire at the same level when a week ends. missed: names that
    // auto-rehire couldn't afford today (for the event screen).
    staff: { hired: {}, auto: {}, missed: [], paused: {} }, // paused: auto-rehire staff waiting out a training camp
    // Energy items: used[key] = true once bought this week; crash is what
    // lands on the next day resolved.
    items: { used: {}, crash: { rest: 0, composure: 0 } },
    equipment: { owned: {} }, // lasts until the year it was bought ends
    carbHours: 0, // extra hours today, banked by yesterday's extra Food
    phaseStart: null, // snapshot taken when each phase begins (phaseSnapshot) — for the phase splash
    specialisations: null, // the 3 ⭐ skills that can reach the full league cap — chosen after naming the player
    support: { good: 50 }, // 👪 this match week's Support bar: % good (the rest bad)
    pendingSplash: null, // phase splashes not yet dismissed (a list: a season can end and a new year start on one day)
    tutorialSeen: false,
    // 🔁 From earlier careers (a new career that kept 📘 Knowledge):
    // the invitationals you'd already met there.
    carried: { events: [], careers: 0 },
    topReveal: false, // just arrived somewhere new — the next year's splash explains it
    topSince: null, // the first year played there
    python: null, // its preseason exhibition — see initEvent
    mobile: null, // the Mobile Invitational — see initEvent
    pqInv: null, // the Triangle Series invitationals — see initEvent
    vbaInv: null,
    robotInv: null,
    lamInv: null,
    events: null, // { year, choice, options, must, chosen } — this year's preseason invitational (decidePreseasonEvent)
    gameComplete: null, // { year } once everything's been won
    // 🏖️ Retirement (after the finish): { since, block, done } while retired —
    // a year of RETIRED_BLOCKS invitationals; pending changes take effect as
    // the next year starts.
    retired: null,
    retirePending: false,
    rejoinPending: false,
    trophies: { sweeps: [], unbeaten: [] }, // 3–0 exhibitions, unbeaten regular seasons at the top (not needed to finish)
    finishReveal: false,
    camp: null, // { year, joined, price, days } — this off-season's all-inclusive training camp (joinCamp)
    // 📘 Knowledge mode: on/off and its set ("esports" / "completionist"),
    // each function's record (seen, mastered), the Knowledge check in
    // progress and the last one finished (for its match). On for new games.
    edu: { on: true, set: "esports", share: 0.2, fns: {}, gen: {}, favs: {}, current: null, quiz: null, asked: 0, correct: 0, genAsked: 0, genCorrect: 0 },
    staffUnlockNoted: null, // best league whose Staff unlocks the new year's screen has announced
    completion: { best: {}, feats: {} }, // see completionGoals
    leagueStandings: { 1: null, 2: null, 3: null, 4: null, 5: null }, // last fully completed season per tier
    leagueRoundRobins: leagueData.roundRobins, // this season's full fixture list per tier, all 5 at once
    leaguePoints: leagueData.points, // this season's live running points per tier, updated every round
    schedule: leagueData.schedule,
    seasonResults: [], // { opponent, win } per completed regular-season round
    lastStandings: null,
    lastPlayerPosition: null,
    lastStandingsTier: null, // which league lastStandings was for (may differ from leagueTier after a promotion/relegation)
    offseasonDays: 0,
    offseasonReason: null, // "missed" | "eliminated" (both training camp) | "playoffs" (champion's break) — set when entering offseason
    playoff: null, // { stage, currentRound, eliminated, champion, playerSeed, tier }
    playoffChampions: null, // { [tier]: { name, rivalId, isPlayer } } — last completed knockout per tier
    seasonMovementApplied: false, // promotion/relegation already run for the season just finished
    cash: 100,
    rank: 480,
    peakRank: 480,
    wins: 0,
    draws: 0,
    losses: 0,
    yearCashFlow: { workPay: 0, matchCash: 0, expenses: 0 }, // resets every year; summarized at year-end
    stats: {
      skills: Object.fromEntries(SKILL_KEYS.map((k) => [k, 8])),
      xp: Object.fromEntries(SKILL_KEYS.map((k) => [k, 0])), // experience per skill, 0–100 — see awardMatchXp
      phys: 65,
      rest: 100, // higher = better; drains when sleep < idealSleep
      composure: 92, // higher = better; drains when relax < relaxComposureThreshold
      nutrition: 75, // higher = better; drains below 1h/day, and governs the daily hours budget
    },
    allocation: {
      skills: Object.fromEntries(SKILL_KEYS.map((k) => [k, 0])),
      exercise: 1,
      sleep: 7,
      relax: BAL.relaxComposureThreshold,
      nutrition: 1,
      work: 0, // a new career starts in preseason, on annual leave
      support: 0, // 👪 hours with family & friends (weeks with a match)
      pycourse: 0, // a later preseason's course
      mobcourse: 0, // the Mobile Invitational's course
      pqcourse: 0, // …and the Triangle Series ones'
      vbacourse: 0,
      robotcourse: 0,
      lamcourse: 0,
    },
    employment: {
      status: "employed", // "employed" | "unemployed" | "pro"
      strikes: [], // [{day}] — each expires strikeWindowDays after it's earned
      jobSearchHours: 0, // Unemployed: cumulative progress toward jobSearchHoursNeeded
      jobSearchHoursNeeded: null, // Unemployed: this search's target, rolled from jobSearchHoursRange when the job is lost
      techniqueQueue: [], // Pro: [{name, hoursNeeded, hoursDone}], FIFO — only the front is "in progress"
      techniqueDayCounter: 0, // days elapsed toward the next technique; only ticks while Pro
      fridge: null, // 🥤 a pro's energy drinks (0–BAL.fridgeSize; null = full, for a save from before the fridge)
      techniquesMastered: [], // names mastered so far — kept for good, even if pro status lapses
      workPay: BAL.workPayMin, // current Employed daily pay — rises each year (to workPayCap), never drops
      proPay: BAL.proPayMin, // current Pro daily pay — rises each year, never drops
    },
    activeSkills: rollActiveSkills(), // 1-3 skills trainable this round; rerolled weekly
    skillCycleDay: 0, // days elapsed in the current 7-day skill-focus cycle
    injury: { active: false, daysLeft: 0 },
    burnout: { active: false, daysLeft: 0 },
    upgrades: Object.fromEntries(Object.keys(UPGRADES).map((k) => [k, 0])),
    logEntries: [],
  };
}

function storageAvailable() {
  try {
    const testKey = "__cellgrind_test__";
    localStorage.setItem(testKey, "1");
    localStorage.removeItem(testKey);
    return true;
  } catch (e) {
    return false;
  }
}

const STORAGE_OK = storageAvailable();
let lastLoadedFromSave = false;
let loadFailed = false; // the saved career couldn't be read (kept under SAVE_BACKUP_KEY)
let needsGamePick = false; // no game on this device yet — ask which length first
applyGameLength("full");
let state = loadState();

// Turns parsed save JSON into a full state. Throws if it isn't a usable save.
// A save can come from anywhere (a pasted code, a report's attachment), and
// some of its strings are shown as HTML: keep only the tags the game itself
// stores, with no attributes but class, and keep names to plain text.
// (Plain functions, not consts: a save is loaded before the rest of this
// file has run.)
function safeHtml(html) {
  if (typeof html !== "string" || !html.includes("<")) return html;
  const SAFE_TAGS = ["B", "I", "EM", "STRONG", "SPAN", "BR", "CODE", "SMALL", "U", "SUB", "SUP"];
  const t = document.createElement("template");
  t.innerHTML = html;
  const clean = (node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 1) {
        clean(n);
        if (!SAFE_TAGS.includes(n.tagName)) n.replaceWith(...n.childNodes);
        else [...n.attributes].forEach((a) => a.name !== "class" && n.removeAttribute(a.name));
      } else if (n.nodeType !== 3) n.remove();
    });
  };
  clean(t.content);
  return t.innerHTML;
}
function plainName(s) {
  return typeof s === "string" ? s.replace(/[<>&"'`]/g, "") : s;
}
function sanitizeSave(s) {
  (s.logEntries || []).forEach((e) => e && (e.html = safeHtml(e.html), (e.cls = typeof e.cls === "string" ? e.cls.replace(/[^\w -]/g, "") : "")));
  (s.rivals || []).forEach((r) => r && (r.name = plainName(r.name)));
  const deep = (v) => (typeof v === "string" ? safeHtml(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v);
  if (s.pendingSplash) s.pendingSplash = deep(s.pendingSplash);
  const h = s.matchHistory;
  if (h && Array.isArray(h.mine)) h.mine = h.mine.map((m) => (m && typeof m === "object" ? deep(m) : m));
}
function migrateSave(parsed) {
  const usable =
    parsed && typeof parsed === "object" &&
    Array.isArray(parsed.rivals) && parsed.rivals.length &&
    parsed.stats && parsed.stats.skills && parsed.leaguePoints && parsed.leagueRoundRobins && parsed.employment;
  if (!usable) throw new Error("Save is from an unsupported version");
  // Saves from before game lengths are Full games.
  applyGameLength(parsed.gameLength || "full");
  const fresh = freshState();
  const defaults = freshState(); // a separate copy, so nothing ends up shared
  // Only keys the game still uses — anything retired is dropped.
  Object.keys(fresh).forEach((k) => {
    if (parsed[k] !== undefined) fresh[k] = parsed[k];
  });
  const hadEdu = !!parsed.edu;
  SAVE_DEFAULT_PATHS.forEach((path) => {
    const keys = path.split(".");
    const last = keys.pop();
    const from = keys.reduce((o, k) => o[k], defaults);
    const target = keys.reduce((o, k) => o[k], fresh);
    const v = target[last];
    target[last] = v && typeof v === "object" && !Array.isArray(v) ? { ...from[last], ...v } : from[last];
  });
  // v6: annual leave moved from camp's last week into a 21-day preseason —
  // a save on leave mid-camp goes back to Work for the rest of it.
  if ((parsed.saveVersion || 0) < 6 && fresh.seasonPhase === "offseason" && fresh.employment.status !== "unemployed" && !fresh.allocation.work) {
    fresh.allocation.work = requiredWorkHours(fresh.employment.status);
    fresh.logEntries.push({ html: `🏖️ Annual leave has moved: it's now the whole ${BAL.preseasonDays}-day preseason, which starts the day after the Final. Work is back in your plan for the rest of camp.`, cls: "event-season" });
  }
  // Knowledge mode is on for new games only: saves from before it stay off.
  if (!hadEdu) fresh.edu.on = false;
  fresh.rivals.forEach(ensureRivalProfile); // v7: rivals' skill profiles
  fresh.rivals.forEach((r) => {
    if (r.top && TOP_RENAMED[r.name]) r.name = TOP_RENAMED[r.name];
  });
  // Renamed specialists: everywhere the old name was written down too.
  Object.entries(EV_RENAMED).forEach(([from, to]) => {
    const r = fresh.rivals.find((x) => x.ev && x.name === from);
    if (!r) return;
    r.name = to;
    const swap = (v) => JSON.parse(JSON.stringify(v).split(from).join(to));
    if (fresh.matchHistory) fresh.matchHistory = swap(fresh.matchHistory);
    if (Array.isArray(fresh.logEntries)) fresh.logEntries = swap(fresh.logEntries);
  });
  if (fresh.leagueTier === TOP_TIER && fresh.topSince == null) fresh.topSince = fresh.year;
  // Before the invitationals had a choice: Python's preseason as it was.
  if (!fresh.events) {
    const py = pyUnlocked(fresh);
    fresh.events = { year: fresh.year, choice: py ? "py" : null, options: py ? ["py"] : [], must: py, revealMob: false };
  }
  // v5.5.5 and earlier dropped the Triangle Series' records on load: an
  // event whose players exist has been offered, so it's been revealed.
  TRI_IDS.forEach((id) => {
    if (!evRivals(id, fresh).length) return;
    initEvent(id, fresh);
    fresh[EVENTS[id].stateKey].revealed = true;
  });
  if (fresh.events.choice) initEvent(fresh.events.choice, fresh);
  EVENT_IDS.forEach((id) => fresh[EVENTS[id].stateKey] && initEvent(id, fresh));
  // Staff unlocks for the best league so far were announced already.
  if (fresh.staffUnlockNoted == null) fresh.staffUnlockNoted = fresh.peakLeagueTier;
  // Completion goals already met before it was tracked.
  const feats = fresh.completion.feats;
  if (fresh.leagueTier === TOP_TIER) feats.l1Table = feats.l1Champ = true;
  if (fresh.gameComplete) feats.topTable = feats.topChamp = true;
  // Pro now starts at $150 — never below that, nor below the work rate.
  fresh.employment.proPay = Math.max(fresh.employment.proPay || 0, BAL.proPayMin);
  fresh.saveVersion = SAVE_VERSION;
  // Slider maxes can drop between versions — never load a plan past them.
  const a = fresh.allocation;
  a.exercise = clamp(a.exercise || 0, 0, BAL.gymMaxHours);
  a.work = clamp(a.work || 0, 0, workMaxHours(fresh.employment.status, fresh));
  eduGroupCarryOver(fresh);
  eduGenCarryOver(fresh);
  eduNewRemovals(fresh);
  if (fresh.matchHistory && Array.isArray(fresh.matchHistory.mine)) compactOldMatches(fresh.matchHistory, fresh.year);
  sanitizeSave(fresh);
  // An injury from before injury.reduced was kept already had the hired
  // Recovery Program taken off when it was rolled: record that, so it's
  // never taken off twice.
  const inj = fresh.injury, rec = fresh.staff && fresh.staff.hired && fresh.staff.hired.recovery;
  if (inj && inj.active && inj.reduced == null) inj.reduced = rec ? UPGRADES.recovery.levels[rec - 1].injuryDaysReduce : 0;
  return fresh;
}
// ⚡ Power Query is asked in groups now: a group whose functions were all
// mastered one at a time counts as mastered.
function eduGroupCarryOver(s) {
  if (typeof EDU_PQ_GROUPS === "undefined" || !s.edu || !s.edu.fns) return;
  const fns = s.edu.fns, done = (k) => fns[k] && fns[k].mastered;
  EDU_PQ_GROUPS.forEach(([name, , , , , members]) => {
    if (!done(`pq:${name}`) && members.every(([fn]) => done(`pq:${fn}`))) fns[`pq:${name}`] = { seen: 1, right: 1, mastered: true, last: 0 };
  });
}

// The game played last: the remembered slot, else a Full save from before
// slots existed, else none (a brand-new player picks a length).
function activeGameLength() {
  try {
    const a = localStorage.getItem(ACTIVE_GAME_KEY);
    if (GAME_LENGTHS[a]) return a;
    return localStorage.getItem(SAVE_KEY) ? "full" : null;
  } catch (e) {
    return null;
  }
}

function loadState() {
  if (!STORAGE_OK) return freshState();
  let raw = null;
  try {
    const len = activeGameLength();
    if (!len) {
      needsGamePick = true;
      return freshState();
    }
    applyGameLength(len);
    raw = localStorage.getItem(slotKey(len));
    if (!raw) return freshState();
    const loaded = migrateSave(JSON.parse(raw));
    lastWritten = { key: slotKey(len), str: raw };
    lastLoadedFromSave = true;
    return loaded;
  } catch (e) {
    // Don't let the new career's first save wipe it: keep the unreadable
    // save under a backup key, and say so in the log.
    try {
      if (raw) localStorage.setItem(SAVE_BACKUP_KEY, raw);
    } catch (e2) {
      // storage full — nothing more we can do
    }
    loadFailed = true;
    return freshState();
  }
}

// Only the last 200 entries are ever shown; without a cap the saved log
// grows ~180KB a year and eventually fills localStorage.
const LOG_KEEP = 300;

function saveState() {
  if (!STORAGE_OK) return false;
  if (state.logEntries.length > LOG_KEEP) state.logEntries = state.logEntries.slice(-LOG_KEEP);
  try {
    const key = slotKey(state.gameLength), str = JSON.stringify(state);
    localStorage.setItem(key, str);
    localStorage.setItem(ACTIVE_GAME_KEY, state.gameLength);
    lastWritten = { key, str };
    return true;
  } catch (e) {
    return false;
  }
}

/* ---------------------------------------------------------------------- */
/* Helpers                                                                */
/* ---------------------------------------------------------------------- */
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function effectiveHours(h, cfg = BAL) {
  const soft = cfg.softFatigueCap;
  const hard = cfg.hardFatigueCap;
  const base = Math.min(h, soft);
  const mid = Math.max(0, Math.min(h, hard) - soft) * cfg.fatigueMultSoft;
  const over = Math.max(0, h - hard) * cfg.fatigueMultHard;
  return base + mid + over;
}

function physSynergy(phys) {
  return 0.5 + 0.5 * (phys / 100);
}

function skillDiminish(excel) {
  // A steep, accelerating falloff (not linear) so the last stretch to 100
  // takes meaningfully longer than the climb to ~80 — mastery should be a
  // long tail, not a wall you hit in a couple of months.
  return clamp(1 - 0.85 * Math.pow(excel / 100, 1.5), 0.12, 1.0);
}

function physDiminish(phys) {
  return clamp(1 - 0.75 * Math.pow(phys / 100, 1.3), 0.18, 1.0);
}

function randInt(lo, hi) {
  return Math.floor(lo + Math.random() * (hi - lo + 1));
}

function fmt(n) {
  return Math.round(n).toString();
}

// A match chance as a whole percent. Luck means nothing's ever certain, so
// it shows 1–99%, never 0% or 100% (99.6% would otherwise round up to 100).
function oddsPct(prob) {
  return clamp(Math.round(prob * 100), 1, 99);
}
// Short percentage for tight rows: one decimal under 10% ("2.5%"), whole
// numbers from 10% up ("13%"), so it never grows past 4 characters.
function fmtPct(fraction) {
  const pct = fraction * 100;
  return pct < 10 ? `${+pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}

// The top bar's cash: in full up to $9,999, then shortened so the chip
// stays narrow — 10.0k, 99.9k, 100k, 1.25M. Rounded down, so it never
// shows more than you have.
function fmtCashShort(n) {
  const a = Math.abs(n), sign = n < 0 ? "−" : "";
  const down = (x, d) => (Math.floor(x * 10 ** d) / 10 ** d).toFixed(d);
  if (a < 10000) return fmt(n);
  if (a < 100000) return `${sign}${down(a / 1000, 1)}k`;
  if (a < 1000000) return `${sign}${Math.floor(a / 1000)}k`;
  return `${sign}${down(a / 1000000, 2)}M`;
}
function fmtMoney(n) {
  return `${n < 0 ? "−" : ""}$${fmt(Math.abs(n))}`;
}

// The player's name is the only user-typed text that reaches innerHTML.
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function fmt1(n) {
  return (Math.round(n * 10) / 10).toFixed(1);
}

function fmtSigned(n, decimals = 1) {
  const r = Number(n.toFixed(decimals));
  return (r >= 0 ? "+" : "") + r;
}

/* ---------------------------------------------------------------------- */
/* Day resolution — stats only                                            */
/* ---------------------------------------------------------------------- */
// Pure, non-mutating: computes what a day WOULD do to every stat given a
// (allocation, stats) pair, with no randomness (injury is a separate roll,
// kept out of this function — see resolveDay()). Shared by the real
// end-of-day resolution and the live "tomorrow" preview on each slider, so
// the two can never drift apart.
function computeDayResult(allocation, stats, injuryActive, burnoutActive) {
  const a = inCamp() ? campAllocation(allocation) : allocation;
  const s = stats;
  const physioEff = upgradeEffect("physio");
  const sleepAppEff = upgradeEffect("sleepApp");
  const nutritionistEff = upgradeEffect("nutritionist");
  const meditationEff = upgradeEffect("meditation");
  const recoveryEff = upgradeEffect("recovery");

  const exerciseH = injuryActive ? 0 : a.exercise;
  const sleepH = a.sleep;
  const relaxH = a.relax;

  const focusMult = burnoutActive ? BAL.burnoutEffectivenessMult : 1;
  const gear = equipmentEffects();
  const physMult = physSynergy(s.phys);
  const restMult = restTrainingMultiplier(s.rest, a.sleep);

  // ---- The 7 case specialties ----
  let totalSkillH = 0;
  const trainable = trainableSkills();
  const skills = {};
  const skillWasAtCap = {};
  allSkillKeys().forEach((key) => {
    const isActive = trainable.includes(key);
    const hours = isActive ? a.skills[key] || 0 : 0;
    const cap = skillCap(key);
    skillWasAtCap[key] = s.skills[key] >= cap - 0.05;
    const coachEff = upgradeEffect(coachKey(key));
    const coachMult = coachEff ? 1 + coachEff.bonus : 1.0;
    totalSkillH += hours;

    // Above this week's ceiling (e.g. 57 with no coach, ceiling 50): an
    // hour or more holds it steady, less lets it rust — it's never cut down
    // to the ceiling just because the coach isn't on hand this week.
    // Python only exists in its preseason, and never rusts; the top tier's
    // skills are set aside (frozen) while it's on.
    const eventMult = isEventSkill(key) ? (PY_GAIN_MULT[BAL.gameLength] || 1) * (EVENT_BOOSTED.includes(key) ? MOB_GAIN_BOOST : 1) : 1;
    if (hours >= BAL.skillDecayThresholdHours) {
      const eff = effectiveHours(hours);
      const gain = eff * BAL.skillGainBase * focusMult * physMult * restMult * skillDiminish(s.skills[key]) * coachMult * (1 + gear.training) * eventMult;
      skills[key] = s.skills[key] >= cap ? s.skills[key] : Math.min(s.skills[key] + gain, cap);
    } else if (isEventSkill(key) || (isTopSkill(key) && swapEvent())) {
      skills[key] = s.skills[key];
    } else if (coachEff) {
      // A hired coach keeps the skill from rusting while they're on the
      // books — even in a week it isn't trained (or can't be).
      skills[key] = s.skills[key];
    } else {
      // Rust never takes a skill below its XP (one already at or under its
      // XP doesn't rust at all).
      const rust = Math.min(BAL.skillRustMax, s.skills[key] * BAL.skillRustRate);
      const floor = Math.min(s.skills[key], (s.xp && s.xp[key]) || 0);
      skills[key] = Math.max(0, floor, s.skills[key] - rust);
    }
  });

  // ---- Physical health ----
  const pCap = physCap();
  const physWasAtCap = s.phys >= pCap - 0.05;
  const physioMult = physioEff ? 1 + physioEff.exerciseBonus : 1.0;
  const exerciseGain = effectiveHours(exerciseH) * BAL.exerciseGainBase * physioMult * restMult * physDiminish(s.phys);
  const restShortfall = Math.max(0, BAL.restDragThreshold - s.rest);
  const physDecayFromRest = restShortfall * BAL.restDragHealth;
  const detrainMult = recoveryEff ? recoveryEff.detrainMult : 1.0;
  const detrain = exerciseH < gymMin() ? BAL.detrainDecay * detrainMult : 0;
  // Injured at camp: rehab instead of the Gym session holds Health.
  const recover = byeChoice() === "recover" ? BAL.byeRecoverMult : 1; // 🛌 a bye week spent recovering
  const campRehab = injuryActive && inCamp();
  const physDelta0 = campRehab ? 0 : exerciseGain - physDecayFromRest;
  const physDelta = physDelta0 > 0 ? physDelta0 * recover : physDelta0;
  // Same rule as skills: gains stop at the ceiling, but Health already above
  // it (physio not hired this week) only goes down if the day's net is down.
  // Under the Gym minimum it rusts after the ceiling, so a boosted short
  // session can't hold Health at its cap (a pro's 1h at ×3 training, say).
  const physCapped = physDelta > 0 ? Math.min(s.phys + physDelta, Math.max(pCap, s.phys)) : s.phys + physDelta;
  const phys = Math.max(0, physCapped - (campRehab ? 0 : detrain));

  // ---- Nutrition: governs tomorrow's total hours budget (dailyHoursCap),
  // not training effectiveness — decays below the 1h threshold same as
  // every other trainable stat, grows with diminishing returns otherwise.
  const nutritionH = a.nutrition || 0;
  const nutritionGainMult = nutritionistEff ? nutritionistEff.nutritionGainMult : 1.0;
  const nutritionDecayMult = nutritionistEff ? nutritionistEff.nutritionDecayMult : 1.0;
  let nutrition;
  if (nutritionH >= BAL.skillDecayThresholdHours) {
    const gain = effectiveHours(nutritionH) * BAL.nutritionGainBase * skillDiminish(s.nutrition) * nutritionGainMult;
    nutrition = clamp(s.nutrition + gain, 0, 100);
  } else {
    nutrition = clamp(s.nutrition - BAL.nutritionDecayFlat * nutritionDecayMult, 0, 100);
  }

  // ---- Rest (renamed/inverted Sleep Debt: higher = better) ----
  const sleepAppMult = sleepAppEff ? sleepAppEff.sleepDebtMult : 1.0;
  // The Sleep App also tops Rest up after a full night (7h+).
  // (A pro with a 🥤 drink needs only 4h.)
  const needSleep = inCamp() ? BAL.idealSleep : sleepMin();
  const sleepAppBonus = sleepAppEff && sleepH >= needSleep ? sleepAppEff.restBonus || 0 : 0;
  const restDelta =
    sleepH < needSleep ? -((needSleep - sleepH) * 1.3 * sleepAppMult * gear.sleepDebtMult) : Math.min(sleepH - needSleep, 3) * 1.4 + sleepAppBonus;
  // An energy item's crash lands on the day after it's used.
  const crash = (state.items && state.items.crash) || { rest: 0, composure: 0 };
  const rest = clamp(s.rest + (restDelta > 0 ? restDelta * recover : restDelta) - crash.rest, 0, 100);

  // ---- Calm (renamed/inverted Stress: higher = better) ----
  // Relax alone keeps it level at 3h; training doesn't touch it. Sleep adds
  // a bonus and low Rest wears it down.
  const meditationMult = meditationEff ? meditationEff.reliefMult : 1.0;
  const relaxGap = relaxH - relaxMin();
  const relaxDelta = relaxGap >= 0 ? Math.min(relaxGap, 3) * BAL.relaxComposureRelief * meditationMult : (relaxGap * BAL.relaxComposureRelief) / meditationMult;
  const sleepBonus = sleepComposureBonus(sleepH);
  const composurePenaltyFromRest = restShortfall * BAL.restDragComposure;
  const composureDelta = relaxDelta + sleepBonus + gear.calmPerDay - composurePenaltyFromRest;
  const composure = clamp(applyCalmChange(s.composure, composureDelta > 0 ? composureDelta * recover : composureDelta) - crash.composure, 0, BAL.calmBankCap);

  return {
    skills,
    phys,
    rest,
    composure,
    nutrition,
    exerciseH,
    sleepH,
    relaxH,
    totalSkillH,
    focusMult,
    physMult,
    restDelta,
    composureDelta,
    relaxDelta,
    sleepBonus,
    composurePenaltyFromRest,
    crash,
    physDecayFromRest,
    skillWasAtCap,
    physWasAtCap,
    pCap,
  };
}

// Non-mutating projection of what tomorrow's stats would be if today
// resolved exactly as currently planned — drives the "tomorrow" preview
// overlay on each stat bar. Injury is stochastic and deliberately not
// previewed (see computeDayResult).
function previewTomorrow() {
  return computeDayResult(state.allocation, state.stats, state.injury.active, state.burnout.active);
}

function resolveDay() {
  const a = state.allocation;
  const s = state.stats;
  // 👪 Support: today's hours turn some of the bar good (the floor is
  // applied when the match is rolled, so it can't go past the lowest one).
  if (supportActive() && a.support > 0) {
    if (!state.support) state.support = { good: 50 };
    // (A pro's lower start is taken off when it's read, so the hours can make it up.)
    state.support.good = Math.min(100 - BAL.supportFloors.regular - supportProOffset(), state.support.good + a.support * BAL.supportPerHour);
  }
  const recoveryEff = upgradeEffect("recovery");
  const events = [];
  // An injury picked up today starts counting down tomorrow — otherwise a
  // "3 day" injury only locks the Gym for 2, and a 1-day one for none.
  const wasInjured = state.injury.active;

  const result = computeDayResult(a, s, state.injury.active, state.burnout.active);
  const trainable = trainableSkills();

  // ---- The 7 case specialties ----
  allSkillKeys().forEach((key) => {
    const meta = skillMeta(key);
    const isActive = trainable.includes(key);
    const hours = isActive ? a.skills[key] || 0 : 0;
    const cap = skillCap(key);
    const before = s.skills[key];
    s.skills[key] = result.skills[key];
    const delta = result.skills[key] - before;

    if (hours >= BAL.skillDecayThresholdHours) {
      let note = "";
      if (result.skillWasAtCap[key] && cap < 100) note = ` (capped at ${cap})`;
      else if (result.focusMult < 1) note = " (burnout hurt your training)";
      else if (result.physMult < 0.75) note = " (low Health capped your gains)";
      events.push({ type: delta > 0.5 ? "good" : "neutral", text: `${meta.icon} ${meta.name} (${hours}h): ${fmtSigned(delta)} skill${note}` });
    } else if (delta < 0 && isActive) {
      events.push({ type: "bad", text: `${meta.icon} No ${meta.name} training: skill rusted slightly (${fmtSigned(delta, Math.abs(delta) < 0.1 ? 2 : 1)})` });
    } else if (isActive && staffLevel(coachKey(key))) {
      events.push({ type: "neutral", text: `${meta.icon} No ${meta.name} training: your coach kept it steady` });
    } else if (isActive && before > 0 && delta === 0) {
      events.push({ type: "neutral", text: `${meta.icon} No ${meta.name} training: your experience held it (XP ${fmt(skillXp(key))})` });
    }
  });

  // ---- An invitational's course: hours go to the current part, in order ----
  const cev = courseEvent();
  if (cev && (a[EVENTS[cev].courseAct] || 0) > 0) {
    const E = EVENTS[cev], es = evState(cev);
    let left = a[E.courseAct];
    while (left > 0 && evCurrent(cev) != null) {
      const i = evCurrent(cev);
      const need = evCourseHours(cev, i);
      const used = Math.min(left, need - es.course[i]);
      es.course[i] += used;
      left -= used;
      if (es.course[i] >= need) {
        es.mastered.push(E.course[i].name);
        events.push({ type: "good", text: `${E.course[i].icon} Mastered ${E.course[i].name}! ${E.course[i].desc} in the ${E.name}.` });
      }
    }
    const i = evCurrent(cev);
    if (i != null) events.push({ type: "neutral", text: `📚 ${E.skill.name} course: ${E.course[i].name} ${fmt(es.course[i])}/${evCourseHours(cev, i)}h` });
    else events.push({ type: "neutral", text: `📚 ${E.skill.name} course done — its ${a[E.courseAct]}h are free to plan again.` });
    freeFinishedCourse();
  }

  // ---- Physical health ----
  const physBefore = s.phys;
  s.phys = result.phys;
  const physDelta = result.phys - physBefore;
  if (result.exerciseH > 0) {
    let note = result.physWasAtCap && result.pCap < 100 ? ` (capped at ${result.pCap} — hire a Sports Physio for a higher ceiling)` : "";
    events.push({ type: physDelta > 0 ? "good" : "neutral", text: `🏃 Gym (${result.exerciseH}h): Health ${fmtSigned(physDelta)}${note}` });
  }
  if (result.physDecayFromRest > 1) {
    events.push({ type: "bad", text: `🌙 Poor Rest is wearing down your body (Health ${fmtSigned(-result.physDecayFromRest)})` });
  }

  // ---- Injury roll (only if not already injured) ----
  // (The camp's sessions are supervised: no injuries there.)
  if (!state.injury.active && result.exerciseH > 0 && !inCamp()) {
    if (Math.random() < injuryChance(result.exerciseH)) {
      const loss = randInt(BAL.injuryPhysLoss[0], BAL.injuryPhysLoss[1]);
      const daysReduce = recoveryEff ? recoveryEff.injuryDaysReduce : 0;
      const days = Math.max(1, randInt(BAL.injuryDaysRange[0], BAL.injuryDaysRange[1]) - daysReduce);
      // Just the loss — never also pulled down to the ceiling. Health held
      // above it (a physio's gone) drops by the loss and decays from there.
      s.phys = Math.max(0, s.phys - loss);
      state.injury = { active: true, daysLeft: days, loss, reduced: daysReduce };
      // The Gym slider locks while injured — free its hours rather than
      // leaving them stuck in the day's budget doing nothing.
      state.allocation.exercise = 0;
      events.push({ type: "bad", text: `🤕 Gym injury! -${loss} Health. Gym locked for ${days} ${days === 1 ? "day" : "days"}.` });
    }
  }

  // ---- Nutrition ----
  const nutritionBefore = s.nutrition;
  const carbEarned = inCamp() ? 0 : carbHoursFrom(a.nutrition, nutritionBefore);
  s.nutrition = result.nutrition;
  // At camp, camp's hours (not your plan's).
  const nutritionH = (inCamp() ? campAllocation(a) : a).nutrition || 0;
  if (nutritionH >= BAL.skillDecayThresholdHours) {
    events.push({ type: result.nutrition - nutritionBefore > 0.5 ? "good" : "neutral", text: `🥗 Food (${nutritionH}h): Nutrition ${fmtSigned(result.nutrition - nutritionBefore)}` });
  } else {
    events.push({ type: "bad", text: `🥗 Skipped Food: Nutrition fell to ${fmt(s.nutrition)} — tomorrow's hours may shrink` });
  }
  // Today's carb-loaded hours are used up; tonight's extra Food banks
  // tomorrow's.
  state.carbHours = carbEarned;
  if (state.carbHours > 0) events.push({ type: "good", text: `🍝 Carb-loaded: +${state.carbHours}h tomorrow` });

  // ---- Rest ----
  s.rest = result.rest;
  if (result.sleepH < 6) {
    events.push({ type: "bad", text: `🌙 Only slept ${result.sleepH}h: Rest dropping fast (${fmtSigned(result.restDelta)})` });
  } else if (result.sleepH >= sleepMin()) {
    events.push({ type: "good", text: `🌙 Slept ${result.sleepH}h: well rested (Rest ${fmtSigned(result.restDelta)})` });
  }

  // ---- Calm (stored as stats.composure) ----
  const calmBefore = s.composure;
  s.composure = result.composure;
  const calmChange = s.composure - calmBefore;
  const bankNote = calmBank() >= 0.5 ? ` (${fmt(calmBank())} 😎 Chill)` : "";
  // Coloured by which way Calm actually moved — Sleep and low Rest move it
  // too, so short Relax can still end up, and enough Relax down.
  const calmType = calmChange > 0.05 ? "good" : calmChange < -0.05 ? "bad" : "neutral";
  if (result.relaxH < relaxMin()) {
    events.push({ type: calmType, text: `🔥 Under ${relaxMin()}h Relax: Calm ${fmtSigned(calmChange)} (now ${fmt(s.composure)})` });
  } else {
    events.push({ type: calmType, text: `🎮 Relaxed ${result.relaxH}h: Calm ${fmtSigned(calmChange)}${bankNote}` });
  }
  if (result.crash.rest || result.crash.composure) {
    const parts = [result.crash.rest ? `Rest −${result.crash.rest}` : "", result.crash.composure ? `Calm −${result.crash.composure}` : ""].filter(Boolean);
    events.push({ type: "bad", text: `☕ Caffeine crash: ${parts.join(", ")}` });
    state.items.crash = { rest: 0, composure: 0 };
  }

  // ---- Burnout state transitions ----
  if (!state.burnout.active && s.composure <= BAL.burnoutComposureThreshold) {
    state.burnout = { active: true, daysLeft: 1 };
    events.push({ type: "bad", text: `⚠️ BURNOUT! Calm ran out. Skill training is far less effective until it recovers — Relax more.` });
  } else if (state.burnout.active && s.composure >= BAL.burnoutRecoverThreshold) {
    state.burnout = { active: false, daysLeft: 0 };
    events.push({ type: "good", text: `✅ Recovered from burnout. You're focused again.` });
  }

  // ---- Injury countdown ----
  if (wasInjured && state.injury.active) {
    state.injury.daysLeft -= 1;
    if (state.injury.daysLeft <= 0) {
      state.injury = { active: false, daysLeft: 0 };
      events.push({ type: "good", text: `✅ Injury healed. The Gym is open again.` });
    }
  }

  return events;
}

// This job search's hour target, rolled when the job was lost.
function jobSearchTarget(emp = state.employment) {
  return emp.jobSearchHoursNeeded || 30;
}

// Resolves one day of Work / Job Search / Pro Duties. Kept separate from
// resolveDay() since it mutates state.employment (a whole status machine,
// not a decaying stat) and generates its own log events.
function resolveEmploymentDay() {
  const emp = state.employment;
  const workH = state.allocation.work || 0;
  const events = [];

  // At camp: the fee covered living costs, and work is on hold.
  if (inCamp()) {
    if (emp.status === "pro") {
      state.cash += emp.proPay;
      state.yearCashFlow.workPay += emp.proPay;
      events.push({ type: "neutral", text: `🏕️ Camp counts as Pro Duties: +$${emp.proPay} pay` });
    } else if (emp.status === "employed") {
      events.push({ type: "neutral", text: "🏕️ On unpaid leave for camp" });
    } else {
      events.push({ type: "neutral", text: `🏕️ Job search paused for camp (${fmt(emp.jobSearchHours)}/${jobSearchTarget()}h)` });
    }
    return events;
  }

  // Cost of living — charged every day no matter what, employed or not, so
  // losing your job actually drains cash instead of just stalling income.
  state.cash -= BAL.dailyExpenses;
  state.yearCashFlow.expenses += BAL.dailyExpenses;

  emp.strikes = emp.strikes.filter((s) => state.day - s.day < BAL.strikeWindowDays);

  if (emp.status === "unemployed") {
    emp.jobSearchHours += workH;
    if (emp.jobSearchHours >= jobSearchTarget()) {
      emp.status = "employed";
      emp.endedBy = null;
      emp.jobSearchHours = 0;
      emp.jobSearchHoursNeeded = null;
      // Job Search allows up to 16h but Work caps at its 9h requirement, so
      // reset to exactly that rather than leaving extra hours stranded.
      state.allocation.work = requiredWorkHours();
      events.push({
        type: "good",
        text: onLeave() ? `💼 Found a new job! You start when the season does — on paid leave until then.` : `💼 Found a new job! Work resumes at ${requiredWorkHours()}h/day${playoffSponsored() ? " — 🎁 your new employer sponsors your playoff run (6h, full pay)" : ""}.`,
      });
    } else if (workH > 0) {
      events.push({ type: "neutral", text: `🔍 Job search: ${fmt(emp.jobSearchHours)}/${jobSearchTarget()}h` });
    }
  } else if (onLeave()) {
    // Paid as normal; no hours, so no overtime, chances or technique work,
    // and the clock to the next technique waits too.
    const pay = emp.status === "pro" ? emp.proPay : emp.workPay;
    state.cash += pay;
    state.yearCashFlow.workPay += pay;
    events.push({ type: "neutral", text: `🏖️ Annual leave: +$${pay} pay` });
  } else {
    const isPro = emp.status === "pro";
    const required = isPro ? proDutyHours() : requiredWorkHours("employed");
    // 🥤 A drink for a night under 7h; any hour past what Pro Duties need
    // restocks the fridge.
    if (isPro) {
      const before = emp.fridge == null ? BAL.fridgeSize : emp.fridge;
      emp.fridge = before;
      if (before > 0 && (state.allocation.sleep || 0) < BAL.idealSleep) emp.fridge = before - 1;
      if (workH >= required + 1) {
        if (emp.fridge <= 2) events.push({ type: "good", text: `🥤 An hour past your Pro Duties: the sponsor restocked your fridge (${BAL.fridgeSize} energy drinks).` });
        emp.fridge = BAL.fridgeSize;
      } else if (before > 0 && emp.fridge === 0) {
        events.push({ type: "bad", text: `🥤 That was your last energy drink. To restock all ${BAL.fridgeSize}: put ${required + 1}h on Pro Duties for a day (an hour past the ${required}h required). Until then Rest needs ${BAL.idealSleep}h of sleep.` });
      }
    }

    // Pay is tied to still HAVING the job, not to hitting the exact hour
    // target every single day — falling short costs a chance (below), not
    // income. Only actually losing the job/Pro role costs you pay.
    const pay = isPro ? emp.proPay : emp.workPay;
    state.cash += pay;
    state.yearCashFlow.workPay += pay;

    if (workH >= required) {
      const ot = overtimePay(workH, emp);
      if (ot > 0) {
        state.cash += ot;
        state.yearCashFlow.workPay += ot;
        events.push({ type: "good", text: `💼 Overtime ${workH - BAL.workHoursRequired}h: +$${ot}` });
      }
      if (isPro) {
        // Spare hours: techniques (left over after mastering one carry on
        // into the next), then chances back, then the next technique sooner.
        const r = proSpareHours(workH - required, true, emp);
        r.mastered.forEach((name) => {
          emp.techniqueQueue = emp.techniqueQueue.filter((t) => t.name !== name);
          emp.techniquesMastered = emp.techniquesMastered || [];
          if (!emp.techniquesMastered.includes(name)) emp.techniquesMastered.push(name);
          events.push({
            type: "good",
            text: `📘 Mastered ${name}!${emp.techniqueQueue.length ? " Next up: " + emp.techniqueQueue[0].name + "." : " You're fully caught up."}`,
          });
        });
        if (r.chances > 0) events.push({ type: "good", text: `💪 Extra Pro Duties won back ${fmt1(r.chances)} ${r.chances === 1 ? "chance" : "chances"} (${fmt1(livesRemaining())}/${fmt1(BAL.strikesToFire)} left).` });
      }
    } else {
      const amount = strikeAmount(workH, isPro);
      emp.strikes.push({ day: state.day, amount });
      const label = isPro ? "Pro Duties" : "Work";
      const total = employmentStrikeCount();
      const lives = livesRemaining();
      events.push({ type: "bad", text: `💼 Missed your ${label} hours — lost ${fmt1(amount)} ${amount === 1 ? "chance" : "chances"} (${fmt1(lives)}/${fmt1(BAL.strikesToFire)} left).` });
      if (total >= BAL.strikesToFire) {
        emp.status = "unemployed";
        emp.endedBy = "chances";
        emp.strikes = [];
        emp.jobSearchHours = 0;
        emp.jobSearchHoursNeeded = randInt(BAL.jobSearchHoursRange[0], BAL.jobSearchHoursRange[1]);
        // Pay never drops: the next job pays at least what this one did.
        if (isPro) keepProPayForWork(emp);
        events.push({
          type: "bad",
          text: isPro
            ? `🔥 Out of chances — dropped by your sponsor after too many missed Pro Duties. Time to find a new job — this search will take ${emp.jobSearchHoursNeeded}h.`
            : `🔥 Out of chances — fired after too many missed shifts. Time to find a new job — this search will take ${emp.jobSearchHoursNeeded}h.`,
        });
      }
    }

    if (isPro && emp.status === "pro") {
      emp.techniqueDayCounter += 1;
      if (emp.techniqueDayCounter >= BAL.techniqueIntervalDays) {
        emp.techniqueDayCounter = 0;
        const name = pickTechniqueName();
        if (name) {
          const hoursNeeded = randInt(BAL.techniqueMinHours, BAL.techniqueMaxHours);
          emp.techniqueQueue.push({ name, hoursNeeded, hoursDone: 0 });
          events.push({ type: "neutral", text: TOP_TECHNIQUE_NAMES.includes(name) ? `✨ New signature move to master: ${name} (${hoursNeeded}h) — ${TOP_TECHNIQUES.find((t) => t.name === name).desc} once mastered.` : `📘 New technique to master: ${name} (${hoursNeeded}h).` });
        }
      }
    }
  }

  if (emp.status === "employed" && checkGoProEligible()) {
    emp.status = "pro";
    emp.proPay = Math.max(emp.proPay, BAL.proPayMin, emp.workPay);
    emp.strikes = [];
    emp.techniqueDayCounter = 0;
    emp.fridge = BAL.fridgeSize;
    state.allocation.work = proDutyHours();
    events.push({
      type: "good",
      text: `🏆 You've gone PRO! Sponsorship replaces your day job — Pro Duties are just ${proDutiesText()}${proDutiesWhy()}, but you'll need to keep up with new techniques.`,
    });
  }

  state.allocation.work = Math.min(state.allocation.work || 0, workMaxHours());
  state.allocation.support = Math.min(state.allocation.support || 0, supportMaxHours());
  return events;
}

/* ---------------------------------------------------------------------- */
/* Match simulation                                                       */
/* ---------------------------------------------------------------------- */
// The week's focus skills (or any given list), averaged — what the
// focus-skill edge compares. Performance uses all 7 (allSkillAverage).
function activeSkillAverage(keys = state.activeSkills) {
  const active = keys;
  if (!active.length) return 0;
  const sum = active.reduce((acc, k) => acc + (state.stats.skills[k] || 0), 0);
  return sum / active.length;
}
// The focus-skill edge's average: plain for the seven; at the top,
// Single-Cell Solutions counts double and signature moves add their bonus.
function weightedFocus(keys, valueOf, moves) {
  if (!keys.length) return 0;
  let sum = 0, w = 0;
  keys.forEach((k) => {
    const wk = TOP_EDGE_WEIGHT[k] || 1;
    sum += wk * (valueOf(k) + movesEdge(moves, k));
    w += wk;
  });
  return sum / w;
}
function focusAverage(keys = state.activeSkills) {
  return weightedFocus(keys, (k) => state.stats.skills[k] || 0, playerTopMoves());
}

// Single source of truth for what a match performance score is made of, so
// the result modal can show the breakdown instead of just the final number
// (skill isn't the whole story — Physical Health, Calm and Rest all
// weigh in too).
const PERF_WEIGHTS = { skill: 0.55, phys: 0.25, composure: 0.15, rest: 0.05 };

// Performance counts all 7 skills, every match; the week's focus skills
// matter through the focus-skill edge instead. (keys is kept for callers.)
function performanceBreakdown(keys = state.activeSkills) {
  keys = SKILL_KEYS;
  const s = state.stats;
  // Low Calm hits you hardest where it matters most: match day. This
  // stacks on top of (doesn't replace) Calm's own weighted contribution
  // below, same as before.
  const composureMult = composureMatchMultiplier(s.composure);
  keys = playSkillKeys();
  const skillAvg = activeSkillAverage(keys);
  const skillComponent = skillAvg * composureMult;
  const W = perfWeights();
  const weighted = {
    skill: skillComponent * W.skill,
    phys: s.phys * W.phys,
    composure: Math.min(100, s.composure) * W.composure,
    rest: s.rest * W.rest,
  };
  // 📘 Education mode: this match's quiz (a guess until it's taken).
  const quizAcc = W.quiz ? eduMatchAcc() : null;
  const neutral = W.quiz ? eduNeutral(skillComponent, s.phys, Math.min(100, s.composure), s.rest) : null;
  const quiz = W.quiz ? eduValue(quizAcc, neutral) : null;
  if (W.quiz) weighted.quiz = quiz * W.quiz;
  // …and its general question (right, wrong, or not taken: a guess).
  const genRight = W.gen ? eduMatchGen() : null;
  const gen = W.gen ? eduGenValue(genRight, neutral) : null;
  if (W.gen) weighted.gen = gen * W.gen;
  // Raw inputs, snapshotted for the match result table.
  const raw = {
    skills: keys.map((k) => ({ key: k, value: s.skills[k] })),
    skillAvg,
    skillComponent,
    phys: s.phys,
    composure: Math.min(100, s.composure),
    rest: s.rest,
    quiz,
    quizAcc,
    gen,
    genRight,
  };
  let score = clamp(weighted.skill + weighted.phys + weighted.composure + weighted.rest + (weighted.quiz || 0) + (weighted.gen || 0), 0, 100);
  // Pros who fall behind on current technique compete at a real disadvantage
  // — every not-yet-mastered entry in the queue costs match performance,
  // not training. Capped so a long backlog can't go negative.
  let techniquePenaltyMult = 1;
  if (state.employment.status === "pro" && penaltyQueueLength() > 0) {
    const penalty = Math.min(1, penaltyQueueLength() * BAL.techniquePenaltyPerUnmastered);
    techniquePenaltyMult = 1 - penalty;
    score *= techniquePenaltyMult;
  }
  // Signature moves (top tier) can add a little on top.
  const movesBonus = inTop() ? movesPerf(playerTopMoves()) : 0;
  score = clamp(score + movesBonus, 0, 100);
  return { weighted, raw, weights: W, composureMult, techniquePenaltyMult, movesBonus, score };
}

function performanceScore(keys) {
  return performanceBreakdown(keys).score;
}

// ---- Rivals' skills ----
// Every rival has 3 fixed specialisations and small personal ups and downs
// per skill (±4). Their levels are anchored to their league and follow
// their rating within it — so they rise and fall with results — under the
// same caps as yours (their league's cap for a specialisation,
// otherSkillCapGap lower for the rest).
function ensureRivalProfile(r) {
  if (r.top || rivalEvent(r)) return r; // top-tier and invitational players have their own fixed profile
  if (Array.isArray(r.specs) && r.specs.length === BAL.specialisationCount && r.skillOffsets) return r;
  const pool = SKILL_KEYS.slice();
  r.specs = [];
  for (let i = 0; i < BAL.specialisationCount; i++) r.specs.push(pool.splice(randInt(0, pool.length - 1), 1)[0]);
  r.skillOffsets = Object.fromEntries(SKILL_KEYS.map((k) => [k, randInt(-4, 4)]));
  return r;
}
function rivalSkill(r, key) {
  const ev = rivalEvent(r);
  if (ev) return key === EVENTS[ev].skill.key ? rivalEventProfile(r)[key] : 100;
  if (r.top) return isTopSkill(key) ? r.top.skills[key] : 100;
  if (isEventSkill(key)) return 0;
  if (isTopSkill(key)) return 0;
  ensureRivalProfile(r);
  const spec = r.specs.includes(key);
  const top = LEAGUE_SKILL_CAP[r.league] || LEAGUE_SKILL_CAP[5];
  const cap = spec ? top : top - BAL.otherSkillCapGap;
  // A mid-table rival's ⭐ skills sit rivalBelowCap under the league cap,
  // spread by where their rating sits in the league's starting band.
  const base = top - BAL.rivalBelowCap + (r.rating - leagueRatingMid(r.league)) * BAL.rivalSkillSpread;
  return clamp(base + (spec ? 0 : -10) + (r.skillOffsets[key] || 0), 1, cap);
}
function leagueRatingMid(tier) {
  const [lo, hi] = LEAGUE_RATING_BANDS[tier] || LEAGUE_RATING_BANDS[5];
  return (lo + hi) / 2;
}
function rivalFocusAverage(r, keys = state.activeSkills) {
  return weightedFocus(keys, (k) => rivalSkill(r, k), rivalTopMoves(r));
}
// A rival's match-day performance: all their skills (the seven, or at the
// top its three) plus a steady rivalCondition for Health / Calm / Rest, on
// your weights.
function rivalPerformance(r) {
  const p = rivalPerfParts(r);
  return clamp(p.W.skill * p.avg + (p.W.phys + p.W.composure + p.W.rest) * p.condition + p.quiz + p.gen + movesPerf(rivalTopMoves(r)), 0, 100);
}
// Its parts: skill average, condition, and (📘 Knowledge mode) their quiz
// and general question, at their league's rate of right answers.
function rivalPerfParts(r) {
  const ev = rivalEvent(r);
  const keys = ev ? [EVENTS[ev].skill.key] : r.top ? TOP_SKILL_KEYS : SKILL_KEYS;
  const avg = keys.reduce((a, k) => a + rivalSkill(r, k), 0) / keys.length;
  const condition = ev ? rivalEventProfile(r).condition : BAL.rivalCondition;
  const W = perfWeights();
  const acc = eduRivalAcc(r);
  const neutral = eduNeutral(avg, condition);
  const quiz = W.quiz ? W.quiz * eduValue(acc, neutral) : 0;
  const gen = W.gen ? W.gen * eduGenExpected(acc, neutral) : 0;
  return { W, avg, condition, acc, quiz, gen };
}
// Head to Head's Knowledge lines: each side's knowledge score and the rest
// (skill and condition), both out of 100, and the share each has.
function knowledgeSplit(breakdown, rival, edu) {
  const W = breakdown.weights;
  if (!W.quiz || !rival) return null;
  const kw = W.quiz + W.gen, sw = W.skill + W.phys + W.composure + W.rest;
  const b = breakdown.weighted, p = rivalPerfParts(rival);
  const r1 = (x) => Math.round(x * 10) / 10;
  const genRight = breakdown.raw.genRight;
  return {
    share: Math.round(kw * 100),
    you: r1((b.quiz + b.gen) / kw),
    youRest: r1((b.skill + b.phys + b.composure + b.rest) / sw),
    youRight: edu ? edu.right + (genRight ? 1 : 0) : null,
    youTotal: edu ? edu.total + (genRight != null ? 1 : 0) : null,
    opp: r1((p.quiz + p.gen) / kw),
    oppRest: r1((p.W.skill * p.avg + (p.W.phys + p.W.composure + p.W.rest) * p.condition) / sw),
    oppAcc: Math.round(p.acc * 100),
  };
}
// The week's focus keys for a rival-vs-rival match: the top tier's three
// for its players; the seven for everyone else (the week's own focus,
// unless you're at the top, when theirs is the whole seven).
function npcFocusKeys(r) {
  if (r && r.top) return state.activeSkills.filter(isTopSkill).length ? state.activeSkills.filter(isTopSkill) : TOP_SKILL_KEYS;
  const keys = state.activeSkills.filter((k) => !isTopSkill(k));
  return keys.length ? keys : SKILL_KEYS;
}

// Match day: performance × perfWeight + the focus-skill edge + luck.
// Rating isn't in it — it moves with results (on rating-vs-rating maths) as
// a record of how you've done.
function matchWeights() {
  return { perf: BAL.perfWeight, edge: BAL.skillEdgeWeight, luck: BAL.matchLuckScale };
}
// One side's match-day rating before the edge and luck.
function matchBase(perf) {
  return perf * BAL.perfWeight;
}
// Finish time, in seconds: finishLimit minutes, less a minute per
// xpPerMinute XP, less the day's form (0–finishFormSpread minutes).
// bonusSec: seconds off from Speed & Shortcuts and signature moves (top tier).
function finishTime(xp, bonusSec = 0) {
  const minutes = BAL.finishLimit - xp / BAL.xpPerMinute - bonusSec / 60 - Math.random() * BAL.finishFormSpread;
  return Math.round(clamp(minutes, 0, BAL.finishLimit) * 60);
}
// The average finish for this much XP (the middle of the day's form).
function expectedFinish(xp, bonusSec = 0) {
  return Math.round(clamp(BAL.finishLimit - xp / BAL.xpPerMinute - bonusSec / 60 - BAL.finishFormSpread / 2, 0, BAL.finishLimit) * 60);
}
// Seconds off your finish: Speed & Shortcuts (up to 2 minutes at 100) and
// signature moves — only at the top.
function playerFinishBonus() {
  const ev = exhibitionEvent || swapEvent();
  if (ev) return movesSeconds(evMoves(ev));
  if (!inTop()) return 0;
  return ((state.stats.skills.speed || 0) / 100) * TOP_SPEED_MAX_SECONDS + movesSeconds(playerTopMoves());
}
function rivalFinishBonus(r) {
  if (!r || !r.top) return 0;
  return (r.top.skills.speed / 100) * TOP_SPEED_MAX_SECONDS + movesSeconds(rivalTopMoves(r));
}
// "24:18".
function fmtClock(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
// Chance of the faster finish with this XP lead (yours − theirs): the two
// form draws differ by a triangular spread of ± finishFormSpread minutes.
function fasterChance(xpLead, secLead = 0) {
  const L = xpLead / BAL.xpPerMinute + secLead / 60, S = BAL.finishFormSpread;
  if (L >= S) return 1;
  if (L <= -S) return 0;
  return L >= 0 ? 1 - (S - L) ** 2 / (2 * S * S) : (S + L) ** 2 / (2 * S * S);
}
// Win / loss odds for a match-day gap (yours − theirs) before luck. The
// luck difference is logistic, so each part is a closed form: clear of the
// dead-heat band the higher total wins; inside it, the faster finish.
function outcomeOdds(gap, { xpLead = 0, secLead = 0 } = {}) {
  const s = matchWeights().luck / Math.LN10, b = BAL.deadHeatBand;
  const sig = (x) => 1 / (1 + Math.exp(-x));
  const clearWin = sig((gap - b) / s), clearLoss = 1 - sig((gap + b) / s);
  const deadHeat = Math.max(0, 1 - clearWin - clearLoss);
  const p = fasterChance(xpLead, secLead);
  return { win: clearWin + deadHeat * p, loss: clearLoss + deadHeat * (1 - p), deadHeat };
}
// The outcome of a final gap after luck: "W" or "L". Inside the dead-heat
// band the faster finish wins (an exact tie in seconds: the higher total).
// golf: +1 if only you have Formula Golf, −1 if only they do — it settles
// a dead heat that's level to the second.
function decideOutcome(diff, yourTime, oppTime, golf = 0) {
  if (Math.abs(diff) >= BAL.deadHeatBand) return diff >= 0 ? "W" : "L";
  if (yourTime === oppTime) return golf ? (golf > 0 ? "W" : "L") : diff >= 0 ? "W" : "L";
  return yourTime < oppTime ? "W" : "L";
}
// Average XP across these skills (the week's focus).
function focusXpAverage(keys = state.activeSkills) {
  const xp = state.stats.xp || {};
  return keys.length ? keys.reduce((a, k) => a + (xp[k] || 0), 0) / keys.length : 0;
}
// A rival's experience — the same in every skill: their league's, a little
// higher or lower with their rating.
function rivalXp(r) {
  if (rivalEvent(r)) return rivalEventProfile(r).xp;
  if (r.top) return r.top.xp;
  const base = BAL.rivalXpByTier[r.league] != null ? BAL.rivalXpByTier[r.league] : 0;
  if (base <= 0) return 0; // nobody earns experience in League 5
  return clamp(base + (r.rating - leagueRatingMid(r.league)) * BAL.rivalXpSpread, 0, BAL.xpMax);
}
// Your matches are knockout games during the playoffs.
function playerKnockout() {
  return state.seasonPhase === "playoffs";
}
// Rating (Elo) maths: the chance the rating gap alone gives you.
function ratingExpectation(rating, oppRating) {
  return 1 / (1 + Math.pow(10, (oppRating - rating) / BAL.luckScale));
}

// Everything a match against this opponent comes down to, before luck:
// both match-day ratings (performance, + the focus-skill edge for
// whoever has the better focus skills) and your win chance. keys: the
// skills tested (this week's focus; all 7 for a week not yet revealed).
function matchup(entry, keys = state.activeSkills) {
  const rival = entry && entry.rivalId != null ? findRival(entry.rivalId) : null;
  const oppRating = rival ? rival.rating : entry && entry.rating != null ? entry.rating : Number(entry) || 0;
  const yourPerf = performanceScore(keys);
  const yourBase = matchBase(yourPerf);
  const youFocus = focusAverage(keys) + byeScoutEdge();
  const oppFocus = rival ? rivalFocusAverage(rival, keys) : null;
  const oppPerf = rival ? rivalPerformance(rival, keys) : 70;
  const oppBase = matchBase(oppPerf);
  const edge = oppFocus == null ? 0 : (youFocus - oppFocus) * matchWeights().edge;
  const yourEdge = Math.max(0, edge), oppEdge = Math.max(0, -edge);
  const yourMatch = yourBase + yourEdge, oppMatch = oppBase + oppEdge;
  const knockout = playerKnockout();
  const youXp = focusXpAverage(keys), oppXp = rival ? rivalXp(rival) : 0;
  const youBonus = playerFinishBonus(), oppBonus = rivalFinishBonus(rival);
  const oddsAt = (gap) => outcomeOdds(gap, { xpLead: youXp - oppXp, secLead: youBonus - oppBonus });
  // 👪 Support: the chance blends a good day (+effect) and a bad day (−effect).
  const supportP = supportActive() ? supportGood() / 100 : null;
  let winProb, deadHeatProb;
  if (supportP == null) {
    const odds = oddsAt(yourMatch - oppMatch);
    winProb = odds.win;
    deadHeatProb = odds.deadHeat;
  } else {
    const E = BAL.supportEffect, g = oddsAt(yourMatch - oppMatch + E), b = oddsAt(yourMatch - oppMatch - E);
    winProb = supportP * g.win + (1 - supportP) * b.win;
    deadHeatProb = supportP * g.deadHeat + (1 - supportP) * b.deadHeat;
  }
  const golf = (movesGolf(playerTopMoves()) ? 1 : 0) - (movesGolf(rivalTopMoves(rival)) ? 1 : 0);
  return { rival, oppRating, yourPerf, oppPerf, youFocus, oppFocus, yourEdge, oppEdge, yourMatch, oppMatch, winProb, deadHeatProb, youXp, oppXp, youBonus, oppBonus, golf, knockout, supportP };
}

// Resolves one real match for the player against a specific opponent rating.
// Used for both regular-season fixtures and playoff matches.
// Perfect performance (100) gives a strong but no longer overwhelming form
// bonus — enough to matter, not enough to guarantee a win against a tough
// opponent. Shared by the real match resolution and any "what are my
// chances" preview, so the two can never drift apart.
function winProbabilityAgainst(opponent, keys) {
  return matchup(opponent, keys).winProb;
}

// Fixtures and bracket slots copy a rival's rating when they're built, but
// the rival keeps playing (and moving) after that — always read it live so
// the odds, the topbar and the league table all agree.
function liveOpponentRating(entry) {
  const rival = entry && entry.rivalId != null ? findRival(entry.rivalId) : null;
  return rival ? rival.rating : entry.rating;
}

// The player's opponent is a real rival too: their rating and lifetime
// record move with this result, same as any rival-vs-rival match.
// outcome: yours — "W", "D" or "L" (a boolean is a win/loss).
function recordRivalResultVsPlayer(rivalId, outcome, playerRating) {
  const rival = findRival(rivalId);
  if (!rival) return;
  const o = outcome === true ? "W" : outcome === false ? "L" : outcome;
  const change = eloChange(rival.rating, playerRating, o === "W" ? 0 : o === "D" ? 0.5 : 1);
  rival.rating = clamp(rival.rating + change, BAL.ratingMin, BAL.ratingMax);
  if (o === "W") rival.losses += 1;
  else if (o === "D") rival.draws = (rival.draws || 0) + 1;
  else rival.wins += 1;
}

// Experience earned by one match: each of the week's focus skills gains
// xpGainFor (⭐ specialisations most), but only while you play in League
// xpFromTier or higher. Returns what moved, for the result screen.
// All 7 skills' experience added up — for the progress tables.
function xpTotal(s = state, keys = playSkillKeys()) {
  return keys.reduce((sum, k) => sum + ((s.stats.xp && s.stats.xp[k]) || 0), 0);
}
function xpEarnsHere(tier = state.leagueTier) {
  return tier <= BAL.xpFromTier;
}
// One focus match's XP for a skill: a ⭐ specialisation earns xpSpecMult
// times the base; any other of the seven earns nothing — except the base in
// a playoff. Skills with no specialisations (the top tier's, the
// invitationals') earn the base, as they always have.
function xpGainFor(key, knockout) {
  const ko = knockout ? BAL.xpPlayoffMult : 1;
  if (isEventSkill(key)) return BAL.xpEventPerGame;
  if (!SKILL_KEYS.includes(key)) return BAL.xpPerMatch * ko;
  if (isSpecialisation(key)) return BAL.xpPerMatch * BAL.xpSpecMult * ko;
  return knockout ? BAL.xpPerMatch : 0;
}
function awardMatchXp(knockout) {
  if (!xpEarnsHere()) return { earned: false, skills: [] };
  const xp = state.stats.xp;
  const skills = state.activeSkills.map((key) => {
    const before = xp[key] || 0;
    xp[key] = Math.min(BAL.xpMax, before + xpGainFor(key, knockout));
    return { key, before, after: xp[key], notSpec: SKILL_KEYS.includes(key) && !isSpecialisation(key) };
  });
  return { earned: true, skills };
}

// exhibition: nothing but the result and XP — no rating, prize or record.
function resolveMatch(opponent, { exhibition = false } = {}) {
  const managerEff = upgradeEffect("manager");
  const rankLossMult = managerEff ? managerEff.rankLossMult : 1.0;
  const rankBefore = state.rank;

  const breakdown = performanceBreakdown();
  const perf = breakdown.score;
  const mu = matchup(opponent);
  // 📘 This match's quiz is now spent.
  const eduQuiz = eduOn() && state.edu.quiz && !state.edu.quiz.used ? state.edu.quiz : null;
  if (eduQuiz) eduQuiz.used = true;
  const opponentRating = mu.oppRating;
  const matchRating = mu.yourMatch;
  const opponentMatchRating = mu.oppMatch;
  const winProb = mu.winProb;
  // Each side has its own luck on the day, and the higher match-day rating
  // wins. The two draws are Gumbel-distributed, whose difference is exactly
  // the logistic curve behind winProb — so the odds (and upsets) are the
  // same as a single "roll under your win chance", just told as two scores.
  const yourLuck = matchLuckDraw();
  const oppLuck = matchLuckDraw();
  // 👪 Support: rolled against this week's bar — good adds, bad takes away.
  const support = mu.supportP == null ? null : (() => {
    const good = Math.random() < mu.supportP;
    return { good, pct: Math.round(mu.supportP * 100), delta: good ? BAL.supportEffect : -BAL.supportEffect };
  })();
  // A league or playoff match ends the week: the bar starts again at 50/50.
  // (An invitational's bar carries through its games.)
  if (support && !exhibition) state.support = { good: 50 };
  else if (support && state.support) state.support.tickets = false;
  const yourFinal = matchRating + yourLuck + (support ? support.delta : 0);
  const oppFinal = opponentMatchRating + oppLuck;
  // Both finish times (your XP is what you had going in).
  const yourTime = finishTime(mu.youXp, mu.youBonus), oppTime = finishTime(mu.oppXp, mu.oppBonus);
  const outcome = decideOutcome(yourFinal - oppFinal, yourTime, oppTime, mu.golf);
  const win = outcome === "W", draw = false;
  // A dead heat on match-day rating, settled by the faster finish.
  const decidedOnTime = Math.abs(yourFinal - oppFinal) < BAL.deadHeatBand && (yourTime !== oppTime || !!mu.golf);
  const oppPerf = Math.round(mu.oppPerf * 10) / 10;
  const K = BAL.ratingK;
  const actual = win ? 1 : 0;
  // Rating moves on the rating gap alone (not the match odds), so it stays
  // a record of results.
  const ratingProb = ratingExpectation(rankBefore, opponentRating);
  let ratingChange = exhibition ? 0 : Math.round(K * (actual - ratingProb));
  if (ratingChange < 0) ratingChange = Math.round(ratingChange * rankLossMult);
  state.rank = clamp(state.rank + ratingChange, BAL.ratingMin, BAL.ratingMax);
  state.peakRank = Math.max(state.peakRank, state.rank);

  const cashBefore = state.cash;
  const recordBefore = seasonRecord();
  const prizeFormula = { base: BAL.prizeWinBase, div: BAL.prizeRatingDiv, loss: BAL.prizeLoss };
  // The same prize is on offer every match: the winner takes it all.
  const fullPrize = prizeFormula.base + state.rank / prizeFormula.div;
  const cashReward = exhibition ? 0 : Math.round(win ? fullPrize : prizeFormula.loss);
  state.cash += cashReward;
  state.yearCashFlow.matchCash += cashReward;
  if (!exhibition) {
    if (win) state.wins += 1;
    else state.losses += 1;
  }
  const xp = awardMatchXp(mu.knockout);

  // Display figures for the result screen — cosmetic only; the result was
  // settled above by the real luck draws. Each side's shown luck is its real
  // draw at a fifth of the size (LUCK_SHOWN), so luck reads as the small
  // nudge it usually is. Only when that isn't enough to explain the result
  // (an upset) is it topped up, split between the sides, to just past what
  // the performances and edge left — a few points' margin. Columns add up
  // exactly and the winner always has the higher total. Rating is shown for
  // context but isn't part of the sum.
  const w = matchWeights();
  const yourRatingShown = Math.round(rankBefore);
  const yourPerfShown = Math.round(matchBase(perf));
  const oppRatingShown = Math.round(opponentRating);
  const oppPerfShown = Math.round(matchBase(mu.oppPerf));
  const yourEdgeShown = Math.round(mu.yourEdge);
  const oppEdgeShown = Math.round(mu.oppEdge);
  const supportShown = support ? support.delta : 0;
  const baseGap = yourPerfShown + yourEdgeShown + supportShown - (oppPerfShown + oppEdgeShown);
  let yourLuckShown = Math.round(yourLuck * LUCK_SHOWN);
  let oppLuckShown = Math.round(oppLuck * LUCK_SHOWN);
  const shownGap = baseGap + yourLuckShown - oppLuckShown; // your total − theirs
  // A dead heat (settled on time) shows level totals. When luck carried the
  // winner past the dead-heat band, the margin shown is how far past it they
  // got, on the same fifth scale as the luck (61–67 → by 1, 110 → by 10) —
  // so the luck shown is never more than a fifth of the real draw, beyond
  // what an upset needs. Otherwise the winner is simply ahead.
  const band = BAL.deadHeatBand;
  const sgn = win ? 1 : -1;
  let target = null;
  if (decidedOnTime) target = 0;
  else if (sgn * (yourLuck - oppLuck) > 0) target = sgn * Math.max(1, Math.round((Math.abs(yourFinal - oppFinal) - band) * LUCK_SHOWN), sgn * baseGap);
  const wantOk = target != null ? shownGap === target : win ? shownGap >= 1 : shownGap <= -1;
  if (!wantOk) {
    if (target == null) target = sgn * randInt(1, 12);
    const fix = target - shownGap; // your luck − theirs must rise by this
    const yourPart = Math.round(fix * (0.3 + Math.random() * 0.4));
    yourLuckShown += yourPart;
    oppLuckShown -= fix - yourPart;
  }
  const yourFinalShown = yourPerfShown + yourEdgeShown + yourLuckShown + supportShown;
  const oppFinalShown = oppPerfShown + oppEdgeShown + oppLuckShown;

  return {
    // The real draws, for a three-way final (removed before it's stored).
    raw: { yourFinal, oppFinal, yourTime, oppTime },
    edu: eduQuiz ? { fn: eduQuiz.fn ? eduQuiz.fn.replace(/^[a-z]+:/, "") : "📱 phone", right: eduQuiz.right, total: eduQuiz.total } : null,
    knowledge: knowledgeSplit(breakdown, mu.rival, eduQuiz),
    support,
    win,
    draw, // always false now — older results may hold a draw
    decidedOnTime, // a dead heat settled by the faster finish
    // Finish times (seconds) and the XP behind them: yours across the
    // week's focus skills, theirs by league.
    finish: { you: yourTime, opp: oppTime, youXp: Math.round(mu.youXp * 10) / 10, oppXp: Math.round(mu.oppXp * 10) / 10, youBonus: Math.round(mu.youBonus), oppBonus: Math.round(mu.oppBonus) },
    deadHeatBand: band,
    realMargin: Math.round(Math.abs(yourFinal - oppFinal)), // before the display's scaling
    perf,
    breakdown,
    matchRating: Math.round(matchRating),
    opponentRating: oppRatingShown,
    opponentMatchRating: Math.round(opponentMatchRating),
    // Focus skills each side brought (the week's), for the result screen.
    focus: {
      scout: byeScoutEdge() || 0,
      keys: state.activeSkills.slice(),
      you: Math.round(mu.youFocus * 10) / 10,
      opp: mu.oppFocus == null ? null : Math.round(mu.oppFocus * 10) / 10,
      // Each focus skill, both sides (⭐ = a specialisation).
      skills: state.activeSkills.map((k) => ({
        key: k,
        you: Math.round(state.stats.skills[k]),
        youSpec: isSpecialisation(k),
        // What course parts (or moves) add on top, so the lines add up.
        youMoves: Math.round(movesEdge(playerTopMoves(), k) * 10) / 10,
        course: !!(exhibitionEvent || swapEvent()),
        opp: mu.rival ? Math.round(rivalSkill(mu.rival, k)) : null,
        oppMoves: mu.rival ? Math.round(movesEdge(rivalTopMoves(mu.rival), k) * 10) / 10 : 0,
        oppSpec: mu.rival && mu.rival.specs ? mu.rival.specs.includes(k) : false,
      })),
    },
    winProb: oddsPct(winProb),
    deadHeatProb: Math.round(mu.deadHeatProb * 100),
    model: "skills", // older results (no model) were rating + performance
    perfWeight: w.perf, // what each point of performance was worth
    luckScale: w.luck,
    edgeWeight: w.edge,
    ratingProb: oddsPct(ratingProb), // the chance rating changes were worked out on
    ratingChange,
    ratingChangeRaw: Math.round(K * (actual - ratingProb)),
    rankLossMult,
    rankBefore,
    rankAfterMatch: state.rank,
    prizeFormula,
    cashReward,
    cashBefore,
    recordBefore,
    recordScope: "season",
    sides: {
      you: { rating: yourRatingShown, perfScore: perf, perfAdj: yourPerfShown, edge: yourEdgeShown, luck: yourLuckShown, final: yourFinalShown },
      opp: { rating: oppRatingShown, perfScore: oppPerf, perfAdj: oppPerfShown, edge: oppEdgeShown, luck: oppLuckShown, final: oppFinalShown },
    },
    // From the displayed totals so the verdict always matches them; rounding
    // can make a sub-1 margin look like a tie, which reads as "less than 1".
    margin: Math.abs(yourFinalShown - oppFinalShown),
    xp, // experience this match earned the focus skills
    exhibition,
  };
}

// One side's luck on match day: a Gumbel draw with scale luckScale / ln 10,
// centred on zero. The difference of two such draws is logistic, so
// P(you out-score them) is exactly the win chance. Usually within about
// ±110; now and then a side has an inspired day of +300 or more.
const EULER_GAMMA = 0.5772156649;
// The result screen shows each side's luck at this fraction of its real draw.
const LUCK_SHOWN = 0.2;
function matchLuckDraw() {
  const u = clamp(Math.random(), 1e-9, 1 - 1e-9);
  return (matchWeights().luck / Math.LN10) * (-Math.log(-Math.log(u)) - EULER_GAMMA);
}

// Cheap win/lose roll from ratings alone — only a fallback for a bracket
// slot without a rival record.
function simulateNpcMatch(ratingA, ratingB, scale = BAL.luckScale) {
  const winProbA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / scale));
  return Math.random() < winProbA;
}

// aScore: 1 win, 0.5 draw, 0 loss (true / false accepted).
function eloChange(ratingA, ratingB, aScore, K = BAL.ratingK) {
  const winProbA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / BAL.luckScale));
  const a = aScore === true ? 1 : aScore === false ? 0 : aScore;
  return Math.round(K * (a - winProbA));
}

// ---- Match history ----
// mine: every match you play. This season's and last season's keep the full
//   result object (so the result screen can be reopened); older ones shrink
//   to a one-line row (compactMatch) so the save doesn't grow for ever.
// league: compact results for every match in all 5 leagues —
//   league[year][tier][roundKey] = [[winnerId, loserId, winnerRating,
//   loserRating(, 1 if a draw)], …], roundKey "1".."39" or a playoff stage;
//   you are id -1. For a draw the order of the two ids means nothing.
//   Only this season and last are kept.
const HISTORY_PLAYER_ID = -1;
// Every round key a season can have, in order: its rounds, then its
// playoff stages.
function historyRoundKeys() {
  return Array.from({ length: BAL.seasonRounds }, (_, i) => String(i + 1)).concat(playoffStages());
}
const BRACKET_STAGE_BY_SIZE = { 16: "r16", 8: "qf", 4: "sf", 2: "f" };

function ensureHistory() {
  if (!state.matchHistory) state.matchHistory = { mine: [], league: {} };
  return state.matchHistory;
}

function recordLeagueResult(tier, roundKey, winnerId, loserId, winnerRating, loserRating, draw = false) {
  if (!tier || !roundKey) return;
  const h = ensureHistory();
  const year = state.year;
  Object.keys(h.league).forEach((y) => {
    if (Number(y) < year - 1) delete h.league[y];
  });
  const byTier = (h.league[year] = h.league[year] || {});
  const rounds = (byTier[tier] = byTier[tier] || {});
  const entry = [winnerId, loserId, Math.round(winnerRating), Math.round(loserRating)];
  if (draw) entry.push(1);
  (rounds[roundKey] = rounds[roundKey] || []).push(entry);
}

// This year's record — regular season and playoffs — from your match
// history (every match you play is recorded, with its year).
function seasonRecord() {
  const mine = (state.matchHistory && state.matchHistory.mine) || [];
  const thisYear = mine.filter((m) => m.year === state.year && !m.exhibition);
  const wins = thisYear.filter((m) => m.win).length;
  const draws = thisYear.filter((m) => m.draw).length;
  return { wins, draws, losses: thisYear.length - wins - draws };
}

// "W–L" for a record — "W–D–L" when it holds draws (from before v4.76).
function wdl(w, d, l) {
  return d ? `${w}–${d}–${l}` : `${w}–${l}`;
}

function recordMyMatch(result) {
  const copy = JSON.parse(JSON.stringify(result));
  copy.year = state.year;
  const h = ensureHistory();
  h.mine.push(copy);
  compactOldMatches(h);
}
// What Match History's list and the season record need of an old match.
function compactMatch(m) {
  const COMPACT_MATCH_KEYS = ["year", "win", "draw", "exhibition", "tier", "roundLabel", "opponentName", "opponentRivalId", "opponentRating", "rankBefore", "ratingAfter"];
  const out = { legacy: true };
  COMPACT_MATCH_KEYS.forEach((k) => m[k] !== undefined && (out[k] = m[k]));
  return out;
}
function compactOldMatches(h = ensureHistory(), year = state.year) {
  const keepFrom = year - BAL.fullResultSeasons + 1;
  h.mine = h.mine.map((m) => (!m.legacy && m.year < keepFrom ? compactMatch(m) : m));
}

// Resolves one rival-vs-rival match and updates both rivals' persistent
// ratings and lifetime records — this is what makes the other 199 rivals a
// real, evolving world rather than static names.
// Returns A's outcome: "W" or "L".
function resolveNpcMatch(rivalA, rivalB) {
  // Same match-day maths as yours: performance, + the focus-skill
  // edge for whoever has the better focus skills this week.
  const keys = npcFocusKeys(rivalA);
  const focusLead = rivalFocusAverage(rivalA, keys) - rivalFocusAverage(rivalB, keys);
  const edge = focusLead * matchWeights().edge;
  const mA = matchBase(rivalPerformance(rivalA)) + Math.max(0, edge);
  const mB = matchBase(rivalPerformance(rivalB)) + Math.max(0, -edge);
  const u = clamp(Math.random(), 1e-9, 1 - 1e-9);
  const luckDiff = (matchWeights().luck / Math.LN10) * Math.log(u / (1 - u)); // logistic, like yours
  const golf = (movesGolf(rivalTopMoves(rivalA)) ? 1 : 0) - (movesGolf(rivalTopMoves(rivalB)) ? 1 : 0);
  const out = decideOutcome(mA - mB + luckDiff, finishTime(rivalXp(rivalA), rivalFinishBonus(rivalA)), finishTime(rivalXp(rivalB), rivalFinishBonus(rivalB)), golf);
  const change = eloChange(rivalA.rating, rivalB.rating, out === "W" ? 1 : 0);
  rivalA.rating = clamp(rivalA.rating + change, BAL.ratingMin, BAL.ratingMax);
  rivalB.rating = clamp(rivalB.rating - change, BAL.ratingMin, BAL.ratingMax);
  if (out === "W") {
    rivalA.wins += 1;
    rivalB.losses += 1;
  } else {
    rivalB.wins += 1;
    rivalA.losses += 1;
  }
  return out;
}

// Resolves every NPC-vs-NPC pair in this tier's round-robin round (the
// player's own pairing, if this is their tier, is resolved separately via
// resolveMatch()) and tallies points — called every week for all 5 tiers in
// lockstep, so every league's table is live all season, never just a single
// bulk computation sprung at season's end.
function resolveLeagueRoundForTier(tier, roundIndex) {
  const round = state.leagueRoundRobins[tier] && state.leagueRoundRobins[tier][roundIndex];
  if (!round) return;
  round.forEach(([a, b]) => {
    if (a === "player" || b === "player") return;
    const rivalA = findRival(a);
    const rivalB = findRival(b);
    if (!rivalA || !rivalB) return;
    const ra = rivalA.rating, rb = rivalB.rating;
    const out = resolveNpcMatch(rivalA, rivalB);
    const pts = state.leaguePoints[tier];
    const aWon = out === "W";
    const winnerId = aWon ? a : b;
    recordLeagueResult(tier, String(roundIndex + 1), aWon ? a : b, aWon ? b : a, aWon ? ra : rb, aWon ? rb : ra);
    pts[winnerId] = (pts[winnerId] || 0) + BAL.winPoints;
  });
}

// Reads a tier's current standings straight from the live points table —
// valid at any time, whether mid-season (a true "right now" snapshot) or
// after round 39 (the final result), since points only reset when a new
// season's round-robin is built.
function buildStandingsFromPoints(tier) {
  const points = state.leaguePoints[tier] || {};
  const rec = leagueRecords(tier);
  const recOf = (id) => rec.get(id) || { w: 0, d: 0, l: 0, form: [] };
  const standings = state.rivals
    .filter((r) => r.league === tier)
    .map((r) => ({ name: r.name, rating: r.rating, points: points[r.id] || 0, isPlayer: false, rivalId: r.id, rec: recOf(r.id) }));
  if (tier === state.leagueTier) {
    standings.push({ name: escapeHtml(state.playerName || "You"), rating: state.rank, points: points.player || 0, isPlayer: true, rivalId: null, rec: recOf(HISTORY_PLAYER_ID) });
  }
  return sortStandingsWithHeadToHead(standings, tier);
}

// This season's regular-season record per id in a tier, from the stored
// results: wins, draws, losses and the last 5 as "W" / "D" / "L" (oldest
// first).
function leagueRecords(tier) {
  const h = state.matchHistory && state.matchHistory.league && state.matchHistory.league[state.year];
  const rounds = (h && h[tier]) || {};
  const out = new Map();
  const get = (id) => { if (!out.has(id)) out.set(id, { w: 0, d: 0, l: 0, form: [] }); return out.get(id); };
  const keys = Object.keys(rounds).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b);
  keys.forEach((k) => rounds[k].forEach(([w, l, , , d]) => {
    const a = get(w), b = get(l);
    if (d) { a.d++; b.d++; a.form.push("D"); b.form.push("D"); }
    else { a.w++; b.l++; a.form.push("W"); b.form.push("L"); }
  }));
  out.forEach((r) => (r.form = r.form.slice(-5)));
  return out;
}

// Points first. Players level on points are ranked by a mini-table of
// their games against each other this season (head-to-head: a win 1, a draw
// ½), and only then by current rating — so beating someone you're tied with
// always puts you above them, and a tied rival's rating swing can't drop you
// after a win.
function sortStandingsWithHeadToHead(standings, tier) {
  const h = state.matchHistory && state.matchHistory.league && state.matchHistory.league[state.year];
  const rounds = (h && h[tier]) || {};
  const score = new Map(); // "a>b" → a's head-to-head score against b
  const add = (k, v) => score.set(k, (score.get(k) || 0) + v);
  Object.keys(rounds).forEach((key) => {
    if (!/^\d+$/.test(key)) return; // playoff stages don't count
    rounds[key].forEach(([w, l, , , d]) => {
      if (d) { add(`${w}>${l}`, 0.5); add(`${l}>${w}`, 0.5); } else add(`${w}>${l}`, 1);
    });
  });
  const idOf = (e) => (e.isPlayer ? HISTORY_PLAYER_ID : e.rivalId);
  const byPoints = {};
  standings.forEach((e) => (byPoints[e.points] = byPoints[e.points] || []).push(e));
  const h2h = new Map();
  Object.values(byPoints).forEach((group) => {
    group.forEach((e) => {
      const me = idOf(e);
      h2h.set(e, group.filter((o) => o !== e).reduce((sum, o) => sum + (score.get(`${me}>${idOf(o)}`) || 0), 0));
    });
  });
  // A fixed last resort (id) so an exact tie always sorts the same way —
  // the table rebuilt from history (tablePositionsBefore) relies on it.
  return standings.sort((a, b) => b.points - a.points || h2h.get(b) - h2h.get(a) || b.rating - a.rating || idOf(a) - idOf(b));
}

// The player's table position for the topbar's Leagues button: live during
// the regular season (once a round has been played), the final regular-
// season position through the playoffs and offseason, and nothing in
// preseason when no table exists yet.
function playerTablePosition() {
  if (state.seasonPhase === "regular") {
    if (state.roundIndex === 0) return null;
    const standings = buildStandingsFromPoints(state.leagueTier);
    return { pos: standings.findIndex((r) => r.isPlayer) + 1, size: standings.length, tier: state.leagueTier, final: false };
  }
  if ((state.seasonPhase === "playoffs" || state.seasonPhase === "offseason") && state.lastPlayerPosition && state.lastStandingsTier) {
    return { pos: state.lastPlayerPosition, size: (state.lastStandings && state.lastStandings.length) || BAL.leagueSize, tier: state.lastStandingsTier, final: true };
  }
  return null;
}

function isSameEntry(entry, champ) {
  return !!champ && (champ.isPlayer ? !!entry.isPlayer : entry.rivalId === champ.rivalId);
}

// Each tier promotes its playoff champion plus the top
// BAL.promotionTablePlaces of the table other than that champion, and
// relegates the bottom BAL.relegationCount — all 5 tiers simultaneously so
// each stays at exactly 40 members. Returns the player's own resulting tier.
function applyPromotionRelegation(allStandings, champions) {
  const promoted = {};
  const relegated = {};
  const stayed = {};

  for (let tier = 1; tier <= BAL.leagueCount; tier++) {
    const standings = allStandings[tier];
    const champ = champions[tier];
    const relCount = tier < BAL.leagueCount ? BAL.relegationCount : 0;
    promoted[tier] =
      tier > 1
        ? standings.filter((e) => isSameEntry(e, champ)).concat(standings.filter((e) => !isSameEntry(e, champ)).slice(0, BAL.promotionTablePlaces))
        : [];
    relegated[tier] = relCount > 0 ? standings.slice(standings.length - relCount) : [];
    const movedIds = new Set([...promoted[tier], ...relegated[tier]].map((e) => e.rivalId));
    stayed[tier] = standings.filter((e) => !movedIds.has(e.rivalId));
  }

  // The top tier has no promotion or relegation.
  let playerNewTier = state.leagueTier;
  if (state.leagueTier === TOP_TIER) playerNewTier = TOP_TIER;
  else if (promoted[state.leagueTier].some((e) => e.isPlayer)) playerNewTier = state.leagueTier - 1;
  else if (relegated[state.leagueTier].some((e) => e.isPlayer)) playerNewTier = state.leagueTier + 1;

  for (let tier = 1; tier <= BAL.leagueCount; tier++) {
    stayed[tier].forEach((e) => {
      if (e.rivalId != null) findRival(e.rivalId).league = tier;
    });
    if (tier > 1) {
      promoted[tier].forEach((e) => {
        if (e.rivalId != null) {
          const r = findRival(e.rivalId);
          r.league = tier - 1;
          r.promotions += 1;
        }
      });
    }
    if (tier < BAL.leagueCount) {
      relegated[tier].forEach((e) => {
        if (e.rivalId != null) {
          const r = findRival(e.rivalId);
          r.league = tier + 1;
          r.relegations += 1;
        }
      });
    }
  }

  return playerNewTier;
}

// Called once the player's 39th regular-season match resolves. Every
// league's points have already accumulated live, round by round, all
// season — this snapshots the final tally. Promotion/relegation waits for
// the playoffs (see finalizeSeasonMovement), since the champion goes up too.
function processLeagueSeasonEnd() {
  const allStandings = {};
  for (const tier of leagueTiers()) {
    allStandings[tier] = buildStandingsFromPoints(tier);
    state.leagueStandings[tier] = allStandings[tier];
  }
  state.playoffChampions = null;
  state.seasonMovementApplied = false;

  const playerStandings = allStandings[state.leagueTier];
  const playerPosition = playerStandings.findIndex((s) => s.isPlayer) + 1;
  const qualified = playerPosition <= playoffSizeFor(state.leagueTier);
  return { standings: playerStandings, playerPosition, qualified };
}

// Standard seeding pairs so top seeds are spread across the draw (1 and 2
// can only meet in the Final, etc), for each playoff size.
const SEED_PAIRS = {
  16: [[1, 16], [8, 9], [5, 12], [4, 13], [6, 11], [3, 14], [7, 10], [2, 15]],
  8: [[1, 8], [4, 5], [3, 6], [2, 7]],
  4: [[1, 4], [2, 3]],
};

function seedBracket(standings, size = BAL.playoffSize) {
  const top = standings.slice(0, size);
  const round = [];
  SEED_PAIRS[size].forEach(([a, b]) => {
    round.push(top[a - 1], top[b - 1]);
  });
  return round;
}

function buildPlayoffBracket(standings, tier) {
  const playerSeed = standings.slice(0, playoffSizeFor(tier)).findIndex((t) => t.isPlayer) + 1;
  return { stage: playoffStages(tier)[0], currentRound: seedBracket(standings, playoffSizeFor(tier)), eliminated: false, champion: false, playerSeed, tier };
}

// Plays an all-rival knockout from the given round (teams in bracket order)
// down to one champion. Never called with the player still in it.
function finishNpcBracket(teams, tier) {
  let round = teams;
  while (round.length > 1) {
    const next = [];
    const stage = BRACKET_STAGE_BY_SIZE[round.length];
    for (let i = 0; i < round.length; i += 2) {
      const a = round[i];
      const b = round[i + 1];
      const ra = findRival(a.rivalId);
      const rb = findRival(b.rivalId);
      const ratingA = ra ? ra.rating : a.rating, ratingB = rb ? rb.rating : b.rating;
      const aWins = ra && rb ? resolveNpcMatch(ra, rb) === "W" : simulateNpcMatch(a.rating, b.rating);
      if (tier != null && stage) {
        const w = aWins ? a : b, l = aWins ? b : a;
        recordLeagueResult(tier, stage, w.isPlayer ? HISTORY_PLAYER_ID : w.rivalId, l.isPlayer ? HISTORY_PLAYER_ID : l.rivalId, aWins ? ratingA : ratingB, aWins ? ratingB : ratingA);
      }
      next.push(aWins ? a : b);
    }
    round = next;
  }
  return round[0];
}

// Runs once the player's season is fully over (straight after round 39 if
// they missed the playoffs, otherwise once they're eliminated or win the
// Final). Every other tier's knockout is simulated here so each has a
// champion, then promotion/relegation is applied across all 5 tiers.
// Returns log text describing the player's own league outcome.
function finalizeSeasonMovement(playerTierChampion) {
  const playedTier = state.lastStandingsTier;
  const champions = {};
  for (const tier of leagueTiers(playedTier)) {
    const standings = state.leagueStandings[tier];
    if (!standings) continue;
    const champ = tier === playedTier && playerTierChampion ? playerTierChampion : finishNpcBracket(seedBracket(standings, playoffSizeFor(tier)), tier);
    champions[tier] = { name: champ.name, rivalId: champ.rivalId, isPlayer: !!champ.isPlayer };
  }
  state.playoffChampions = champions;
  noteTableTop();
  if (champions[playedTier] && champions[playedTier].isPlayer) {
    if (playedTier === 1) state.completion.feats.l1Champ = true;
    if (playedTier === TOP_TIER) state.completion.feats.topChamp = true;
  }

  // Promotion/relegation runs once per season, never twice.
  if (state.seasonMovementApplied) return "";
  state.seasonMovementApplied = true;

  let newTier = applyPromotionRelegation(state.leagueStandings, champions);
  // Everything at once, in one season: top of the League 1 table, its
  // playoff champion, all seven skills and their XP at 100, and every
  // technique mastered — an invitation upstairs.
  const invited = playedTier === 1 && topEntryMet(champions[1]);
  // The finish line (any years, not all in one): top of the table and
  // champion at the top, and the Python and Lambda invitationals won.
  checkGameComplete();
  if (invited) newTier = enterTop();
  state.leagueTier = newTier;
  state.peakLeagueTier = Math.min(state.peakLeagueTier, newTier);

  const champ = champions[playedTier];
  const champText = champ && !champ.isPlayer ? ` ${champ.name} won the ${lg(playedTier)} playoffs.` : "";
  const moveText = invited ? " ✉️ An invitation has arrived." : newTier < playedTier ? ` ⬆️ Promoted to ${lg(newTier)}!` : newTier > playedTier ? ` ⬇️ Relegated to ${lg(newTier)}.` : "";
  return champText + moveText;
}

// One game of the exhibition (all PY_GAMES are always played; the series —
// and the signature move — are decided at a majority). Python stands in for
// the focus skills; there's nothing at stake but the series.
// The invitational's player, set to play at your level (PocketLacaze plays
// to your league).
function prepEventRival(id) {
  if (EVENTS[id].tri) return prepTriRivals(id)[0];
  const rival = evRival(id);
  if (id === "mob") {
    const t = MOB_BY_TIER[mobTierFor()];
    rival.mob = { ...t };
    rival.rating = t.rating;
  }
  return rival;
}
// The next game of this preseason's invitational, for the top bar: null if
// there isn't one (none chosen, or the series is over).
function nextEventGame() {
  const id = isPreseason() ? preseasonEvent() : null;
  if (!id) return null;
  initEvent(id);
  if (EVENTS[id].ko) return koNextGame(id);
  if (EVENTS[id].tri) return triNextGame(id);
  const es = evState(id);
  const sr = es.series && es.series.year === state.year ? es.series : { you: 0, opp: 0 };
  const n = sr.you + sr.opp + 1;
  if (n > PY_GAMES) return null;
  const rival = prepEventRival(id);
  const winPct = withExhibition(id, () => oddsPct(winProbabilityAgainst({ rivalId: rival.id, name: rival.name })));
  // Game n is played as the day ends on preseason day (preseasonDays − PY_GAMES + n).
  return { id, n, rival, winPct, series: sr, daysUntil: BAL.preseasonDays - PY_GAMES + n - state.phaseDay };
}
// One game of an invitational (all PY_GAMES are always played; the series
// is decided at a majority). Python: the first win brings a signature move.
// Mobile: each series win pays a prize. A 3–0 is a clean sweep — a trophy.
function playEventGame(id) {
  const E = EVENTS[id];
  initEvent(id);
  if (E.ko) return koPlayDay(id);
  if (E.tri) return triPlayDay(id);
  const es = evState(id);
  if (!es.series || es.series.year !== state.year) es.series = { year: state.year, you: 0, opp: 0 };
  const sr = es.series;
  const need = Math.ceil(PY_GAMES / 2);
  if (sr.you + sr.opp >= PY_GAMES) return null;
  const decidedBefore = sr.you >= need || sr.opp >= need;
  const rival = prepEventRival(id);
  const res = withExhibition(id, () => resolveMatch({ rivalId: rival.id, name: rival.name }, { exhibition: true }));
  const before = { you: sr.you, opp: sr.opp };
  if (res.win) sr.you += 1;
  else sr.opp += 1;
  const n = sr.you + sr.opp;
  res.opponentName = rival.name;
  res.opponentRivalId = rival.id;
  res.eventId = id;
  res.roundLabel = `${E.icon} ${E.name} · Game ${n}`;
  res.series = { before, after: { you: sr.you, opp: sr.opp }, need };
  let event = `${E.icon} ${E.name}, game ${n}: ${res.win ? "won" : "lost"} — ${sr.you}–${sr.opp}.`;
  if (decidedBefore) {
    res.series.decided = sr.you >= need ? "won" : "lost";
  } else if (sr.you >= need) {
    const first = !es.wonYears.length;
    es.wonYears.push(state.year);
    res.series.won = true;
    event += ` 🏆 You've won the ${E.name}!`;
    if (id === "py") checkGameComplete();
    if (id === "py" && first) {
      const emp = state.employment;
      emp.techniquesMastered = emp.techniquesMastered || [];
      if (!emp.techniquesMastered.includes("Python in Excel")) emp.techniquesMastered.push("Python in Excel");
      res.series.move = true;
      event += " ✨ New signature move: Python in Excel (+2 on every focus skill in the edge, finish 30s sooner).";
    }
    if (id === "mob") {
      const prize = MOB_BY_TIER[mobTierFor()].prize;
      state.cash += prize;
      state.yearCashFlow.matchCash += prize;
      res.series.prize = prize;
      event += ` 💰 +$${fmt(prize)} prize — and a trophy.`;
    }
  } else if (sr.opp >= need) {
    res.series.lost = true;
    event += ` ${rival.name} keeps the ${E.name}.`;
  }
  res.series.last = n === PY_GAMES;
  // A trophy: a 3–0 is a clean sweep.
  if (n === PY_GAMES && sr.you === PY_GAMES) {
    const list = id === "py" ? state.trophies.sweeps : es.sweeps;
    if (!list.includes(state.year)) list.push(state.year);
    res.series.sweep = true;
    event += " 🧹 Clean sweep — a new trophy!";
  }
  return { result: res, event, splash: state.finishReveal ? gameCompleteSplash() : null };
}
// ---- The Triangle Series ----
// The specialists play to your league (the top tier: their best) — one
// league easier in your first series below the top, since your skill
// starts from nothing.
function triTier(id) {
  if (inTop()) return TOP_TIER;
  const tier = TRI_BY_TIER[state.leagueTier] ? state.leagueTier : 4;
  const es = id && evState(id);
  return es && es.firstYear === state.year ? Math.min(4, tier + 1) : tier;
}
function prepTriRivals(id) {
  const t = TRI_BY_TIER[triTier(id)], key = EVENTS[id].skill.key;
  return evRivals(id).map((r) => {
    const sp = triSpread(id, r.slot || 0);
    r.evp = { [key]: t.skill + sp, xp: t.xp, condition: t.condition };
    r.rating = t.rating + Math.round((sp / TRI_SPREAD) * 40);
    return r;
  });
}
// This year's series: { year, you: [beat A?, beat B?], ab: winner of A vs B
// (rival id), final: { kind, ... } once played }.
function triSeries(id) {
  const es = evState(id);
  if (!es.series || es.series.year !== state.year || !es.series.tri) es.series = { year: state.year, tri: true, you: [], ab: null, final: null };
  return es.series;
}
// Which game the series has reached (1–3) by the preseason day it's played on.
function triGameDay() {
  return state.phaseDay - (BAL.preseasonDays - PY_GAMES);
}
// The final, once the group games are done: "duel" (you vs one of them),
// "three" (all 1–1) or "out" (you lost both — the other two meet).
function triFinal(id, sr = triSeries(id)) {
  const [A, B] = evRivals(id);
  if (sr.you.length < 2 || sr.ab == null) return null;
  const wins = sr.you.filter(Boolean).length;
  const abWinner = sr.ab === A.id ? A : B, abLoser = abWinner === A ? B : A;
  if (wins === 2) return { kind: "duel", opp: abWinner };
  if (wins === 0) return { kind: "out", a: abWinner, b: abLoser };
  // 1–1: if the one who beat you also won their game, they're 2–0.
  const beatYou = sr.you[0] ? B : A;
  return abWinner === beatYou ? { kind: "duel", opp: beatYou } : { kind: "three" };
}
// One specialist against the other, off-screen: same odds as any match.
function triSim(a, b) {
  const gap = matchBase(rivalPerformance(a)) - matchBase(rivalPerformance(b));
  const p = outcomeOdds(gap, { xpLead: rivalXp(a) - rivalXp(b) }).win;
  return Math.random() < p ? a : b;
}
// Each player's record in the group games: [{ name, w, l, you? }].
function triTable(id, sr = triSeries(id)) {
  const [A, B] = evRivals(id);
  const rec = { you: { name: "You", w: 0, l: 0, you: true }, [A.id]: { name: A.name, w: 0, l: 0 }, [B.id]: { name: B.name, w: 0, l: 0 } };
  sr.you.forEach((won, i) => {
    const opp = rec[i ? B.id : A.id];
    if (won) { rec.you.w++; opp.l++; } else { rec.you.l++; opp.w++; }
  });
  if (sr.ab != null) {
    rec[sr.ab].w++;
    rec[sr.ab === A.id ? B.id : A.id].l++;
  }
  return [rec.you, rec[A.id], rec[B.id]];
}
function triNextGame(id) {
  const sr = triSeries(id);
  const [A, B] = prepTriRivals(id);
  const n = sr.you.length + 1;
  if (n > PY_GAMES || sr.final) return null;
  let rival = n === 1 ? A : B, kind = "group", rivals = null;
  if (n === 3) {
    const f = triFinal(id, sr);
    if (!f || f.kind === "out") return null;
    kind = f.kind === "three" ? "three" : "final";
    if (f.kind === "duel") rival = f.opp;
    else rivals = [A, B];
  }
  const p = (r) => winProbabilityAgainst({ rivalId: r.id, name: r.name });
  const winPct = withExhibition(id, () => oddsPct(rivals ? p(A) * p(B) : p(rival)));
  const name = rivals ? `${A.name} & ${B.name}` : rival.name;
  // A series that's behind plays its next game as today ends.
  return { id, n, rival, rivals, name, kind, winPct, series: { you: sr.you.filter(Boolean).length, opp: sr.you.filter((w) => !w).length }, daysUntil: Math.max(1, BAL.preseasonDays - PY_GAMES + n - state.phaseDay) };
}
// The day's part of the series (called as each of the last PY_GAMES
// preseason days ends): game 1 you vs A, game 2 you vs B (and A vs B),
// game 3 the final — or, if you're out, the final you watch.
function triPlayDay(id) {
  const E = EVENTS[id], es = evState(id);
  const sr = triSeries(id);
  const day = triGameDay();
  if (day < 1 || day > PY_GAMES || sr.final) return null;
  const [A, B] = prepTriRivals(id);
  es.played = true;
  // Which game is next goes by what's been played (one a day), so a series
  // that lost a day somehow still carries on rather than skipping ahead.
  const n = sr.you.length < 2 ? sr.you.length + 1 : 3;
  const t = TRI_BY_TIER[triTier(id)];
  const play = (opp) => withExhibition(id, () => resolveMatch({ rivalId: opp.id, name: opp.name }, { exhibition: true }));
  if (n <= 2) {
    const opp = n === 1 ? A : B;
    const res = play(opp);
    sr.you.push(res.win);
    let event = `${E.icon} ${E.name}, game ${n}: ${res.win ? "beat" : "lost to"} ${opp.name}.`;
    if (n === 2) {
      sr.ab = triSim(A, B).id;
      const w = sr.ab === A.id ? A : B, l = w === A ? B : A;
      event += ` ${w.name} beat ${l.name}.`;
      const f = triFinal(id, sr);
      event += f.kind === "out" ? ` You're out — ${f.a.name} meets ${f.b.name} in the final.` : f.kind === "three" ? " Everyone's 1–1: a three-way final tomorrow!" : ` The final tomorrow: you vs ${f.opp.name}.`;
    }
    Object.assign(res, { opponentName: opp.name, opponentRivalId: opp.id, eventId: id, roundLabel: `${E.icon} ${E.name} · Game ${n}` });
    res.tri = { stage: "group", day: n, table: triTable(id, sr), next: n === 2 ? triFinalLabel(id, sr) : null };
    return { result: res, event };
  }
  // The final.
  const f = triFinal(id, sr);
  if (f.kind === "out") {
    const winner = triSim(f.a, f.b), loser = winner === f.a ? f.b : f.a;
    sr.final = { kind: "out", winner: winner.id };
    const event = `${E.icon} ${E.name} final: ${winner.name} beat ${loser.name}. You watched this one.`;
    const splash = {
      icon: E.icon, title: `${E.name}: the final`, sub: `Year ${state.year} · you were out after the group games`, fromName: "Series",
      how: [["🏆 Final", `${winner.name} beat ${loser.name}`], ...triTable(id, sr).map((r) => [r.you ? "🙋 You" : `🆚 ${r.name}`, `${r.w}–${r.l} in the group`])],
      next: [], notes: [`Two defeats in the group means no final. Next time: win one and you're in it.`],
    };
    return { result: null, event, splash };
  }
  let res, three = null;
  if (f.kind === "duel") {
    res = play(f.opp);
    Object.assign(res, { opponentName: f.opp.name, opponentRivalId: f.opp.id });
  } else {
    // Three-way: you play both at once; the highest score on the day wins.
    // Shown against the stronger of the two.
    const [muA, muB] = withExhibition(id, () => [matchup({ rivalId: A.id, name: A.name }), matchup({ rivalId: B.id, name: B.name })]);
    const main = muA.oppMatch >= muB.oppMatch ? A : B, other = main === A ? B : A;
    const muO = main === A ? muB : muA;
    res = play(main);
    const raw = res.raw;
    const oFinal = muO.oppMatch + matchLuckDraw(), oTime = finishTime(muO.oppXp, muO.oppBonus);
    const beatOther = decideOutcome(raw.yourFinal - oFinal, raw.yourTime, oTime) === "W";
    const won = res.win && beatOther;
    let winner;
    if (won) winner = null;
    else if (res.win) winner = other;
    else if (beatOther) winner = main;
    else winner = decideOutcome(raw.oppFinal - oFinal, raw.oppTime, oTime) === "W" ? main : other;
    res.win = won;
    res.margin = null;
    res.winProb = oddsPct(muA.winProb * muB.winProb);
    // Places on the day: the winner first, then the higher of the other two.
    const finals = [["You", raw.yourFinal], [main.name, raw.oppFinal], [other.name, oFinal]];
    const first = won ? "You" : winner.name;
    const rest = finals.filter(([n]) => n !== first).sort((a, b) => b[1] - a[1]).map(([n]) => n);
    three = { other: other.name, winner: winner ? winner.name : null, places: [first, ...rest] };
    // Head to head shows you against the stronger of the two.
    Object.assign(res, { opponentName: `${A.name} & ${B.name}`, h2hName: main.name, opponentRivalId: main.id });
  }
  delete res.raw;
  const won = res.win;
  sr.final = { kind: f.kind, won };
  Object.assign(res, { eventId: id, roundLabel: `${E.icon} ${E.name} · ${f.kind === "three" ? "Three-way final" : "Final"}` });
  res.tri = { stage: f.kind === "three" ? "three" : "final", table: triTable(id, sr), three };
  let event = `${E.icon} ${E.name} ${f.kind === "three" ? "three-way final" : "final"}: ${won ? "won" : `lost${three && three.winner ? ` — ${three.winner} took it` : ""}`}.`;
  if (won) {
    es.wonYears.push(state.year);
    state.cash += t.prize;
    state.yearCashFlow.matchCash += t.prize;
    res.tri.won = true;
    res.tri.prize = t.prize;
    event += ` 🏆 You've won the ${E.name}! 💰 +$${fmt(t.prize)}.`;
    if (sr.you.every(Boolean)) {
      if (!es.sweeps.includes(state.year)) es.sweeps.push(state.year);
      res.tri.sweep = true;
      event += " 🧹 Clean sweep — every game won!";
    }
    if (f.kind === "three") {
      es.lastStanding = es.lastStanding || [];
      if (!es.lastStanding.includes(state.year)) es.lastStanding.push(state.year);
      res.tri.lastStanding = true;
      event += " 🔺 Last One Standing — a trophy of its own!";
    }
    checkGameComplete();
  }
  return { result: res, event, splash: state.finishReveal && won ? gameCompleteSplash() : null };
}
// After the group games: what the final is.
function triFinalLabel(id, sr) {
  const f = triFinal(id, sr);
  return !f ? null : f.kind === "out" ? `You're out — ${f.a.name} vs ${f.b.name} in the final` : f.kind === "three" ? "Three-way final: everyone's 1–1" : `Final: you vs ${f.opp.name}`;
}

// ---- The knockout (the Lambda Invitational) ----
// Four players seeded by rating, you included: 1 v 4 and 2 v 3 in the
// semi-finals on the preseason's second-last day, then the final (the
// winners) and the third-place match (the losers) on the last. The day
// before (the first of the PY_GAMES days) is free.
// This year's: { year, ko, seeds: ["you" | rival id] best first, semi:
// { won, opp, other: { w, l } }, final/third: { w, l }, place, done }.
function koSeries(id) {
  const es = evState(id);
  if (!es.series || es.series.year !== state.year || !es.series.ko) {
    const field = [{ id: "you", rating: state.rank }, ...prepTriRivals(id).map((r) => ({ id: r.id, rating: r.rating }))];
    field.sort((a, b) => b.rating - a.rating || (a.id === "you" ? -1 : b.id === "you" ? 1 : 0));
    es.series = { year: state.year, ko: true, seeds: field.map((x) => x.id), semi: null, final: null, third: null, place: null, done: false };
  }
  return es.series;
}
function koRival(x) {
  return state.rivals.find((r) => r.id === x);
}
function koName(x) {
  return x === "you" ? "You" : (koRival(x) || { name: "?" }).name;
}
// The semi-finals: [yours, the other], each [higher seed, lower seed].
function koSemis(sr) {
  const s = sr.seeds, a = [s[0], s[3]], b = [s[1], s[2]];
  return a.includes("you") ? [a, b] : [b, a];
}
// Who you play next, and in which game ("semi", "final" or "third").
function koNext(sr) {
  if (sr.done) return null;
  if (!sr.semi) return { kind: "semi", opp: koSemis(sr)[0].find((x) => x !== "you"), n: 2 };
  return sr.semi.won ? { kind: "final", opp: sr.semi.other.w, n: 3 } : { kind: "third", opp: sr.semi.other.l, n: 3 };
}
// "A, B and C" — a knockout's three specialists.
function koRivalNames(id) {
  const n = evRivals(id).map((r) => `<b>${escapeHtml(r.name)}</b>`);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : n.join("");
}
const KO_KIND_LABEL = { semi: "Semi-final", final: "Final", third: "Third-place match" };
function koNextGame(id) {
  const sr = koSeries(id);
  prepTriRivals(id);
  const nx = koNext(sr);
  if (!nx) return null;
  const rival = koRival(nx.opp);
  const winPct = withExhibition(id, () => oddsPct(winProbabilityAgainst({ rivalId: rival.id, name: rival.name })));
  return { id, n: nx.n, rival, rivals: null, name: rival.name, kind: nx.kind, winPct, series: { you: 0, opp: 0 }, daysUntil: Math.max(1, BAL.preseasonDays - PY_GAMES + nx.n - state.phaseDay) };
}
// The games so far, for the result screen: [{ label, a, b, w, you }].
function koGames(sr) {
  const seed = (x) => `${koName(x)} (${sr.seeds.indexOf(x) + 1})`;
  const out = [];
  if (sr.semi) {
    const [mine] = koSemis(sr);
    const mw = sr.semi.won ? "you" : sr.semi.opp;
    out.push({ label: "Semi-final", w: seed(mw), l: seed(mine.find((x) => x !== mw)), you: true });
    out.push({ label: "Semi-final", w: seed(sr.semi.other.w), l: seed(sr.semi.other.l), you: false });
  }
  if (sr.final) out.push({ label: "🏆 Final", w: seed(sr.final.w), l: seed(sr.final.l), you: sr.semi.won });
  if (sr.third) out.push({ label: "🥉 Third place", w: seed(sr.third.w), l: seed(sr.third.l), you: !sr.semi.won });
  return out;
}
function koPrize(id, place) {
  const t = TRI_BY_TIER[triTier(id)];
  return place <= KO_PRIZE_SHARE.length ? Math.round(t.prize * KO_PRIZE_SHARE[place - 1]) : 0;
}
const KO_PLACE = ["🥇 1st", "🥈 2nd", "🥉 3rd", "4th"];
// The day's part of the knockout (called as each of the last PY_GAMES
// preseason days ends; the first of them is free).
function koPlayDay(id) {
  const E = EVENTS[id], es = evState(id);
  const day = triGameDay();
  if (day < 2 || day > PY_GAMES) return null;
  const sr = koSeries(id);
  const nx = koNext(sr);
  if (!nx) return null;
  prepTriRivals(id);
  es.played = true;
  const opp = koRival(nx.opp);
  const res = withExhibition(id, () => resolveMatch({ rivalId: opp.id, name: opp.name }, { exhibition: true }));
  Object.assign(res, { opponentName: opp.name, opponentRivalId: opp.id, eventId: id, roundLabel: `${E.icon} ${E.name} · ${KO_KIND_LABEL[nx.kind]}` });
  if (nx.kind === "semi") {
    const [a, b] = koSemis(sr)[1].map(koRival);
    const w = triSim(a, b), l = w === a ? b : a;
    sr.semi = { won: res.win, opp: opp.id, other: { w: w.id, l: l.id } };
    const event = `${E.icon} ${E.name} semi-final: ${res.win ? "beat" : "lost to"} ${opp.name}. ${w.name} beat ${l.name}. ${res.win ? `The final tomorrow: you vs ${w.name}.` : `Tomorrow you play ${l.name} for third.`}`;
    res.ko = { stage: "semi", games: koGames(sr), next: res.win ? `The final tomorrow: you vs ${escapeHtml(w.name)}` : `Tomorrow: the third-place match vs ${escapeHtml(l.name)}` };
    return { result: res, event };
  }
  // The last day: your game, and the other one off-screen.
  const others = nx.kind === "final" ? [sr.semi.opp, sr.semi.other.l] : [sr.semi.other.w, sr.semi.opp];
  const [a, b] = others.map(koRival);
  const ow = triSim(a, b), ol = ow === a ? b : a;
  const mine = { w: res.win ? "you" : opp.id, l: res.win ? opp.id : "you" };
  const theirs = { w: ow.id, l: ol.id };
  if (nx.kind === "final") Object.assign(sr, { final: mine, third: theirs });
  else Object.assign(sr, { final: theirs, third: mine });
  const place = nx.kind === "final" ? (res.win ? 1 : 2) : res.win ? 3 : 4;
  sr.place = place;
  sr.done = true;
  es.places = es.places || [];
  es.places.push({ year: state.year, place });
  const prize = koPrize(id, place);
  if (prize) {
    state.cash += prize;
    state.yearCashFlow.matchCash += prize;
  }
  res.ko = { stage: nx.kind, games: koGames(sr), place, prize, won: place === 1 };
  const otherLine = nx.kind === "final" ? `${ow.name} beat ${ol.name} for third.` : `${ow.name} beat ${ol.name} in the final.`;
  let event = `${E.icon} ${E.name} ${nx.kind === "final" ? "final" : "third-place match"}: ${res.win ? "beat" : "lost to"} ${opp.name} — ${KO_PLACE[place - 1]}. ${otherLine}`;
  if (prize) event += ` 💰 +$${fmt(prize)}.`;
  if (place === 1) {
    es.wonYears.push(state.year);
    event += ` 🏆 You've won the ${E.name}!`;
    checkGameComplete();
  }
  return { result: res, event, splash: state.finishReveal && place === 1 ? gameCompleteSplash() : null };
}
// A knockout game's result: the games so far, then what's next or where you finished.
function koResultHtml(result) {
  const t = result.ko, E = EVENTS[result.eventId];
  const xpRows = (result.xp && result.xp.earned ? result.xp.skills : []).map((x) => `<tr><td>${skillMeta(x.key).icon} ${skillMeta(x.key).name} XP</td><td>${fmt(x.before)}</td><td>${fmt(x.after)}</td><td class="wk-up">+${fmt(x.after - x.before)}</td></tr>`).join("");
  const table = `<table class="perf-table result-table">
      <thead><tr><th>${E.icon} Round</th><th>Winner</th><th>Beat</th></tr></thead>
      <tbody>${t.games.map((g) => `<tr class="${g.you ? "standings-you" : ""}"><td>${g.label}</td><td>${escapeHtml(g.w)}</td><td>${escapeHtml(g.l)}</td></tr>`).join("")}</tbody>
    </table>`;
  let note;
  if (t.stage === "semi") note = `${t.next}.`;
  else if (t.won) note = `🏆 <b>You've won the ${E.name}!</b> 💰 <b>+$${fmt(t.prize)}</b> prize.`;
  else note = `You finish <b>${KO_PLACE[t.place - 1]}</b>${t.prize ? ` — 💰 <b>+$${fmt(t.prize)}</b>` : ""}.`;
  return `${table}${xpRows ? `<table class="perf-table result-table"><tbody>${xpRows}</tbody></table>` : ""}
    <div class="match-sub perf-note">An exhibition — no rating or record at stake. Seeds in brackets. ${note}</div>`;
}

// The finish line: top of the top tier's table, its champion, and both of
// its invitationals won — each at least once, in any years.
function gameCompleteMet() {
  const f = state.completion.feats;
  return !!(f.topTable && f.topChamp && evWon("py") && evWon("lam"));
}
function checkGameComplete() {
  if (state.gameComplete || !gameCompleteMet()) return;
  state.gameComplete = { year: state.year, day: state.day, rating: state.rank, peakRating: state.peakRank };
  state.finishReveal = true;
}
// ---- 🏖️ Retirement ----
// Once the game is complete you can retire from the league: from the next
// year, a year is RETIRED_BLOCKS invitationals back to back (one every
// preseason's length), on your work rate with no Work. You can come back to
// the top tier the same way.
const RETIRED_BLOCKS = 4;
// The splash as each block after the first starts: this block's choice.
function retiredBlockSplash() {
  const r = state.retired, evs = state.events;
  const next = [["🎟️ Invitational", `${r.block + 1} of ${RETIRED_BLOCKS} this year — ${BAL.preseasonDays} days to prepare`]];
  if ((r.done || []).length) next.push(["✅ Played this year", r.done.map((id) => `${EVENTS[id].icon} ${EVENTS[id].skill.name}`).join(", ")]);
  return {
    icon: "🎟️", title: `Invitational ${r.block + 1} of ${RETIRED_BLOCKS}`, sub: `Year ${state.year} · retired`, fromName: "Block",
    how: [], next, notes: [], choice: evs && evs.options.length > 1 ? evs.options.slice() : null,
  };
}
// What retiring pays a day: your work rate — a pro's carries their pro
// rate over (up to a day job's top), as it does when retiring.
function retiredPayRate() {
  const emp = state.employment;
  return emp.status === "pro" ? Math.max(emp.workPay, Math.min(emp.proPay || 0, workPayCap())) : emp.workPay;
}
// Career: retire, or come back (each from the next year).
function retirementSectionHtml() {
  if (!state.gameComplete) return "";
  const r = state.retired;
  let body;
  if (r) {
    body = state.rejoinPending
      ? `<p class="modal-sub">🏛️ Back to the ${TOP_LEAGUE_NAME} when Year ${state.year + 1} starts.</p><button class="link-btn" data-retire="undo">Stay retired</button>`
      : `<p class="modal-sub">Retired since Year ${r.since}: ${RETIRED_BLOCKS} invitationals a year, no league matches, paid your work rate.</p><button class="ghost-btn" data-retire="rejoin">🏛️ Return to the ${TOP_LEAGUE_NAME} next year</button>`;
  } else {
    body = state.retirePending
      ? `<p class="modal-sub">🏖️ Retiring when Year ${state.year + 1} starts — the invitationals carry on.</p><button class="link-btn" data-retire="undo">Keep playing the league</button>`
      : `<p class="modal-sub">You've finished the game. Retire from the league and keep playing <b>just the invitationals</b> — ${RETIRED_BLOCKS} a year.</p><button class="ghost-btn" data-retire="ask">🏖️ Retire from the league (invitationals carry on)</button>`;
  }
  return `<div class="modal-section"><h3>🏖️ Retirement</h3>${body}</div>`;
}
function openRetireInfo() {
  openModal(`
    ${stickyHeadHtml("🏖️ Retire from the league?")}
    <p class="modal-sub">You stop playing ${TOP_LEAGUE_NAME} seasons — <b>but not the invitationals</b>. From Year ${state.year + 1}:</p>
    <ul class="howto-list">
      <li>🎟️ A year is <b>${RETIRED_BLOCKS} invitationals</b>, one every ${BAL.preseasonDays} days. Before each, you pick which (each at most once a year) — or none.</li>
      <li>🏖️ No Work or Pro Duties: you're paid your <b>work rate</b> ($${fmt(retiredPayRate())}/day) every day. No sponsorship.</li>
      ${eduOn() ? `<li>📘 A <b>practice Knowledge check</b> each day (skip it if you like) — from Excel and every invitational you've played, to master the lot.</li>` : ""}
      <li>🏛️ Change your mind any year: return to the ${TOP_LEAGUE_NAME} from Career, from the next year.</li>
    </ul>
    <button class="primary-btn" id="retireYes">Retire when Year ${state.year + 1} starts</button>
    <button class="ghost-btn" id="retireNo">Not now</button>`, { ownClose: true });
  $("retireYes").addEventListener("click", () => {
    state.retirePending = true;
    saveState();
    closeModal();
    openCareer();
  });
  $("retireNo").addEventListener("click", () => {
    closeModal();
    openCareer();
  });
}
// 🔁 A new career in this game's slot, keeping 📘 Knowledge.
function confirmNewCareer() {
  const g = gameLengthInfo(state.gameLength);
  if (confirm(`Start a new ${g.name} career? Everything resets except 📘 Knowledge: the questions and functions you've mastered (they won't come up until you've mastered the rest), your favourites, and the invitationals you've met.`)) startNewGame(g.key, { keepKnowledge: true });
}
function newCareerSectionHtml() {
  if (!state.gameComplete) return "";
  return `<div class="modal-section"><h3>🔁 New career</h3><p class="modal-sub">Start again from League 5 with your <b>📘 Knowledge</b> kept: what you've mastered stays mastered, so the checks ask what you haven't got right yet. Favourites and the invitationals you've met carry over too.</p><button class="ghost-btn" id="newCareerBtn">🔁 New career, keep my Knowledge</button></div>`;
}
function wireRetirement() {
  if ($("newCareerBtn")) $("newCareerBtn").addEventListener("click", () => confirmNewCareer());
  document.querySelectorAll("[data-retire]").forEach((b) =>
    b.addEventListener("click", () => {
      const v = b.dataset.retire;
      if (v === "ask") return openRetireInfo();
      if (v === "rejoin") state.rejoinPending = true;
      if (v === "undo") state.retirePending = state.rejoinPending = false;
      saveState();
      closeModal();
      openCareer();
    })
  );
}

// The finish's screen rows (shown with whatever completed it).
function gameCompleteRows() {
  const t = state.trophies, how = [], notes = [];
  how.push(["👑 " + TOP_LEAGUE_NAME, "top of the table and playoff champion"]);
  how.push([`🐍 ${PY_EVENT_NAME}`, `won (Year ${state.python.wonYears[0]})`]);
  how.push([`🧩 ${EVENTS.lam.name}`, `won (Year ${evState("lam").wonYears[0]})`]);
  how.push(["📅 Years played", String(state.year)]);
  how.push(["🏆 Best rating", fmt(state.peakRank)]);
  how.push(["📋 All-time record", wdl(state.wins, state.draws, state.losses)]);
  notes.push(`Everything there is to win. <b>You've finished CELLOG.</b> Your career carries on — keep playing as long as you like.`);
  const left = [];
  if (!t.sweeps.length) left.push(`a 🧹 <b>clean sweep</b> of the ${PY_EVENT_NAME} (3–0)`);
  if (!t.unbeaten.length) left.push(`a 🛡️ <b>${TOP_LEAGUE_NAME} regular season without a single defeat</b>`);
  if (left.length) notes.push(`Still to collect: ${left.join(", and ")}.`);
  if (eduOn()) notes.push(`🔁 Want another run at what you haven't mastered? Career → <b>New career</b> starts again and keeps your 📘 Knowledge.`);
  return { how, notes };
}
function gameCompleteSplash() {
  state.finishReveal = false;
  const { how, notes } = gameCompleteRows();
  return { icon: "🌟", title: "Game complete!", sub: `Year ${state.year}`, fromName: "Career", how, next: [], notes };
}

// Completion: first in the League 1 or top table, as soon as it's final.
function noteTableTop() {
  const top = state.lastStandings && state.lastStandings[0] && state.lastStandings[0].isPlayer;
  if (top && state.lastStandingsTier === 1) state.completion.feats.l1Table = true;
  if (top && state.lastStandingsTier === TOP_TIER) state.completion.feats.topTable = true;
}

function topEntryMet(l1Champ) {
  const s = state.stats;
  const tableTop = state.lastStandingsTier === 1 && state.lastStandings && state.lastStandings[0] && state.lastStandings[0].isPlayer;
  const maxed = SKILL_KEYS.every((k) => s.skills[k] >= 99.95 && (s.xp[k] || 0) >= BAL.xpMax);
  return !!(l1Champ && l1Champ.isPlayer && tableTop && maxed && techniquesMasteredCount() >= EXCEL_TECHNIQUES.length);
}
// The top tier's nine, created the first time anyone gets there.
// Returns the names of any who've just joined a top tier that already
// existed (a newer world champion, say).
function ensureTopRivals() {
  const had = state.rivals.some((r) => r.top);
  const names = new Set(state.rivals.filter((r) => r.top).map((r) => r.name));
  let id = Math.max(...state.rivals.map((r) => r.id)) + 1;
  const joined = [];
  TOP_RIVALS.forEach((t, i) => {
    if (names.has(t.name)) return;
    if (had) joined.push(t.name);
    const order = TOP_TECHNIQUE_NAMES.slice(i % TOP_TECHNIQUE_NAMES.length).concat(TOP_TECHNIQUE_NAMES.slice(0, i % TOP_TECHNIQUE_NAMES.length));
    state.rivals.push({
      id: id++, name: t.name, rating: t.rating, league: TOP_TIER, wins: 0, draws: 0, losses: 0, promotions: 0, relegations: 0,
      top: { skills: { ...t.skills }, xp: t.xp, moves: order.slice(0, t.moves) },
    });
  });
  return joined;
}
// Moves you up: the nine appear, a new face takes your League 1 place, and
// the top tier's three skills start for you. Returns the new tier.
function enterTop() {
  ensureTopRivals();
  const used = new Set(state.rivals.map((r) => r.name));
  const name = RIVAL_NAMES.find((n) => !used.has(n)) || `Rookie${state.year}`;
  const [lo, hi] = LEAGUE_RATING_BANDS[1];
  state.rivals.push(ensureRivalProfile({ id: Math.max(...state.rivals.map((r) => r.id)) + 1, name, rating: randInt(lo, hi), league: 1, wins: 0, draws: 0, losses: 0, promotions: 0, relegations: 0 }));
  TOP_SKILL_KEYS.forEach((k) => {
    if (state.stats.skills[k] == null) state.stats.skills[k] = TOP_SKILL_START;
    if (state.stats.xp[k] == null) state.stats.xp[k] = 0;
  });
  state.topReveal = true; // the next year's splash says where you are
  state.topSince = state.year + 1;
  return TOP_TIER;
}

const PLAYOFF_ROUND_NAMES = { r16: "Round of 16", qf: "Quarterfinal", sf: "Semifinal", f: "Final" };
const PLAYOFF_NEXT_STAGE = { r16: "qf", qf: "sf", sf: "f" };

// Knocked out in `stage`: camp covers the playoff rounds still to come, up
// to the Final's day. R16 exit → 21 days, QF → 14, SF → 7, Final → none.
function eliminatedCampDays(stage) {
  const roundsLeft = playerStages().length - 1 - Math.max(0, playerStages().indexOf(stage));
  return roundsLeft * BAL.roundIntervalDays;
}

// Training camp = the season ended without a title, by missing the
// playoffs or by being knocked out of them.
function isTrainingCamp(s = state) {
  return s.offseasonReason === "missed" || s.offseasonReason === "eliminated";
}

// ---- The all-inclusive training camp (the off-season, if you pay) ----
// Paid up front for the days left (it stands in for the day's living costs).
// Camp activities take CAMP.activityHours a day; the rest is all yours for
// skills. Gym, Sleep, Relax and Food are run for you — each as if you'd put
// an hour more than its minimum in — at every bonus's best: every support role at
// the best level your league allows and every coach you've unlocked. Training gets the
// usual boost from its 8h of sleep (×2.33 with Rest full). An injury swaps
// the Gym session for rehab, which holds Health. Work is on hold: unpaid leave (a pro's sponsor counts it as Pro Duties and keeps
// paying); a job search waits. No hiring staff until it's over (camp has its own).
const CAMP = {
  dayCost: 60,
  activityHours: 10,
  allocation: { exercise: 2, sleep: 8, relax: 4, nutrition: 2, work: 0 }, // each an hour over its minimum
};
// Camp's training boost: the usual one for its 8h of sleep, with Rest full.
function campTrainingText() {
  return `×${restTrainingMultiplier(100, CAMP.allocation.sleep, BAL.idealSleep).toFixed(1)}`;
}
// Days of off-season left, today included.
function offseasonDaysLeft(s = state) {
  return Math.max(0, (s.offseasonDays || 0) - (s.phaseDay || 0));
}
// You're at camp now.
function inCamp(s) {
  s = s || liveState();
  return !!s && s.seasonPhase === "offseason" && !!s.camp && s.camp.year === s.year && !!s.camp.joined && offseasonDaysLeft(s) > 0;
}
// The camp's on offer: an off-season with days left that you haven't joined.
function campOffered(s = state) {
  return s.seasonPhase === "offseason" && isTrainingCamp(s) && offseasonDaysLeft(s) > 0 && !inCamp(s);
}
function campPrice(s = state) {
  return CAMP.dayCost * offseasonDaysLeft(s);
}
function joinCamp() {
  if (!campOffered()) return false;
  const price = campPrice();
  if (state.cash < price) return false;
  state.cash -= price;
  state.yearCashFlow.expenses += price;
  state.camp = { year: state.year, joined: true, price, days: offseasonDaysLeft() };
  state.carbHours = 0;
  logEvent(`🏕️ Joined the training camp for ${state.camp.days} days (−$${fmt(price)}). ${CAMP.activityHours}h a day of camp life; ${24 - CAMP.activityHours}h for skills.`, "event-good");
  return true;
}
// What the camp is, point by point (the season-end screen and the offer).
function campFeaturePoints() {
  const d = offseasonDaysLeft(), price = campPrice(), emp = state.employment.status;
  const work = emp === "pro" ? "Your sponsor counts it as Pro Duties: you keep your pay." : emp === "employed" ? "You take <b>unpaid leave</b> from work for it." : "Your job search waits until it's over.";
  return [
    ["🏕️", `<b>All-inclusive training camp</b> to the Final: <b>${d} days</b> for <b>$${fmt(price)}</b>, paid up front ($${CAMP.dayCost} a day — it covers living costs while you're there).`],
    ["🗓️", `Camp life takes ${CAMP.activityHours}h a day — meals, sleep, downtime and a coached fitness session, all run for you (as if you'd planned 🌙 ${CAMP.allocation.sleep}h, 🎮 ${campPlan().relax}h, 🥗 ${CAMP.allocation.nutrition}h, 🏃 ${campPlan().exercise}h, no injuries). The other <b>${24 - CAMP.activityHours}h are all for skills</b>.`],
    ["⚡", `Every support role at the best level your league allows, a coach on every skill at the best level you've unlocked (unlock more in 🧑‍🏫 Staff any time), and the training boost of 8h sleep: <b>${campTrainingText()}</b> once Rest is full.`],
    ["💼", `${work} No hiring staff while you're there — camp's own cover everything.`],
  ];
}
// Its buttons: go (if you can pay), or the off-season at home.
function campChoiceHtml() {
  const price = campPrice(), short = price - state.cash;
  return `<div class="event-choice">
      <button class="${short > 0 ? "ghost-btn" : "primary-btn"}" data-camp-choice="join" ${short > 0 ? "disabled" : ""}>🏕️ Go to camp · pay $${fmt(price)}</button>
      ${short > 0 ? `<p class="modal-sub">You need $${fmt(short)} more. The price drops each day — you can join later from the top bar.</p>` : ""}
      <button class="${short > 0 ? "primary-btn" : "ghost-btn"}" data-camp-choice="home">🏠 ${short > 0 ? "OK — off-season at home" : "Off-season at home"}</button>
    </div>`;
}
function wireCampChoice(after) {
  document.querySelectorAll("[data-camp-choice]").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.dataset.campChoice === "join") joinCamp();
      closeModal();
      renderAll();
      if (after) after();
    })
  );
}
// From the top bar, any day of the off-season.
function openCampOffer() {
  if (!campOffered()) return;
  const points = campFeaturePoints();
  openModal(`<div class="splash"><div class="splash-icon">🏕️</div><div class="splash-title">Training camp</div><div class="splash-sub">${offseasonDaysLeft()} days left · cost $${fmt(campPrice())}</div>
    <div class="splash-feature">${points.map(([i, t]) => `<div class="feature-point"><span class="feature-icon">${i}</span><span>${t}</span></div>`).join("")}</div>
    ${campChoiceHtml()}</div>`);
  wireCampChoice();
}
// The plan's first row at camp, in place of Work.
function campCardHtml() {
  return `<div class="callout camp-card">🏕️ <b>Training camp</b> · ${offseasonDaysLeft()} day${offseasonDaysLeft() === 1 ? "" : "s"} left<br><span class="modal-sub">Camp runs 🌙 Sleep, 🎮 Relax, 🥗 Food and 🏃 Gym for you, with every support role at the best level your league allows, your unlocked coaches on every skill, and sleep's training boost (<b>${campTrainingText()}</b> with Rest full). Camp takes up ${CAMP.activityHours}h of your day, so the other ${24 - CAMP.activityHours}h are all yours to train skills.</span>${state.injury.active ? `<br><span class="modal-sub">🤕 Injured: rehab instead of the fitness session for ${state.injury.daysLeft} more ${state.injury.daysLeft === 1 ? "day" : "days"} — it holds Health.</span>` : ""}</div>`;
}
// The plan at camp: its own Gym, Sleep, Relax and Food; no Work.
// Camp's plan: an hour over each minimum — a pro's higher ones included.
function campPlan() {
  const c = CAMP.allocation;
  return { ...c, exercise: Math.max(c.exercise, gymMin() + 1), relax: Math.max(c.relax, relaxMin() + 1) };
}
function campAllocation(a) {
  return { ...a, ...campPlan() };
}

function resolvePlayoffRound() {
  const p = state.playoff;
  const roundName = PLAYOFF_ROUND_NAMES[p.stage];
  const currentTeams = p.currentRound;
  const winners = [];
  let matchResult = null;
  let summary = "";

  for (let i = 0; i < currentTeams.length; i += 2) {
    const teamA = currentTeams[i];
    const teamB = currentTeams[i + 1];
    if (teamA.isPlayer || teamB.isPlayer) {
      const player = teamA.isPlayer ? teamA : teamB;
      const opp = teamA.isPlayer ? teamB : teamA;
      matchResult = resolveMatch(opp);
      matchResult.opponentName = opp.name;
      matchResult.opponentRivalId = opp.rivalId;
      matchResult.roundLabel = roundName;
      // Playoffs have no live table: show where each finished the regular season.
      const finalTable = state.lastStandings || [];
      const youFinal = finalTable.findIndex((t) => t.isPlayer) + 1;
      const oppFinal = finalTable.findIndex((t) => !t.isPlayer && t.rivalId === opp.rivalId) + 1;
      if (youFinal > 0 && oppFinal > 0) matchResult.h2hTable = { you: youFinal, opp: oppFinal, label: "📊 Final table" };
      const win = matchResult.win;
      matchResult.tier = p.tier;
      recordLeagueResult(p.tier, p.stage, win ? HISTORY_PLAYER_ID : opp.rivalId, win ? opp.rivalId : HISTORY_PLAYER_ID, win ? matchResult.rankBefore : matchResult.opponentRating, win ? matchResult.opponentRating : matchResult.rankBefore);
      recordRivalResultVsPlayer(opp.rivalId, win, matchResult.rankBefore);
      winners.push(win ? player : opp);
      summary = win ? `🏆 ${roundName} WIN vs ${opp.name}!` : `💔 Eliminated in the ${roundName} by ${opp.name}.`;
      if (!win) p.eliminated = true;
    } else {
      // Uses the persistent-rating-updating resolver so playoff results
      // also feed back into the rivals' ongoing world, same as the regular
      // season's round-robin does.
      const rivalA = findRival(teamA.rivalId);
      const rivalB = findRival(teamB.rivalId);
      const ratingA = rivalA ? rivalA.rating : teamA.rating, ratingB = rivalB ? rivalB.rating : teamB.rating;
      const aWins = rivalA && rivalB ? resolveNpcMatch(rivalA, rivalB) === "W" : simulateNpcMatch(teamA.rating, teamB.rating);
      recordLeagueResult(p.tier, p.stage, (aWins ? teamA : teamB).rivalId, (aWins ? teamB : teamA).rivalId, aWins ? ratingA : ratingB, aWins ? ratingB : ratingA);
      winners.push(aWins ? teamA : teamB);
    }
  }

  let seasonOver = false;
  let champion = null;
  if (p.eliminated) {
    seasonOver = true;
    // The bracket still needs a champion (they're promoted) — play out the
    // remaining rounds without the player.
    champion = finishNpcBracket(winners, p.tier);
  } else if (p.stage === "f") {
    p.champion = true;
    seasonOver = true;
    champion = winners[0];
    const bonus = { cash: BAL.championCash, rating: BAL.championRating };
    summary = `👑 CHAMPION! You won the Year ${state.year} ${lg(p.tier)} Final! +$${bonus.cash} and +${bonus.rating} rating.`;
    state.cash += bonus.cash;
    state.yearCashFlow.matchCash += bonus.cash;
    state.rank = Math.min(BAL.ratingMax, state.rank + bonus.rating);
    state.peakRank = Math.max(state.peakRank, state.rank);
    matchResult.championBonus = bonus;
  } else {
    p.stage = PLAYOFF_NEXT_STAGE[p.stage];
    p.currentRound = winners;
  }

  return { matchResult, summary, seasonOver, champion };
}

// The year ends: money summary, raises, worn-out equipment, then Year N+1
// begins with a fresh schedule and its preseason.
function startNewYear() {
  const flow = state.yearCashFlow;
  const income = flow.workPay + flow.matchCash;
  const yearSummary = {
    year: state.year,
    workPay: flow.workPay,
    matchCash: flow.matchCash,
    income,
    expenses: flow.expenses,
    net: income - flow.expenses,
    cashNow: state.cash,
  };
  state.yearCashFlow = { workPay: 0, matchCash: 0, expenses: 0 };

  // 🏖️ Retiring (or coming back) as the year turns. Retired, you're paid
  // your work rate — whatever you were (pro, employed or job-hunting).
  const emp = state.employment;
  let retireNote = "";
  if (state.retirePending && state.gameComplete && !state.retired) {
    state.retired = { since: state.year + 1, block: 0, done: [] };
    if (emp.status === "pro") keepProPayForWork(emp);
    emp.status = "employed";
    emp.strikes = [];
    retireNote = ` 🏖️ You've retired from the ${TOP_LEAGUE_NAME}: ${RETIRED_BLOCKS} invitationals a year from now on.`;
  } else if (state.rejoinPending && state.retired) {
    state.retired = null;
    retireNote = ` 🏛️ Back in the ${TOP_LEAGUE_NAME} — a full season again.`;
  }
  state.retirePending = state.rejoinPending = false;
  if (state.retired) state.retired = { ...state.retired, block: 0, done: [] };

  // Pro sponsorship runs to the end of the year, whatever skills do in the
  // meantime; it's renewed only if every skill is still at the bar now.
  // If not, you're back to finding a job.
  if (emp.status === "pro") {
    if (!meetsProSkillBar()) {
      emp.status = "unemployed";
      emp.strikes = [];
      emp.jobSearchHours = 0;
      emp.jobSearchHoursNeeded = randInt(BAL.jobSearchHoursRange[0], BAL.jobSearchHoursRange[1]);
      emp.endedBy = "renewal";
      keepProPayForWork(emp);
      yearSummary.proEnded = { avg: skillAverage(), bar: proAverageBar(), searchHours: emp.jobSearchHoursNeeded };
    } else {
      yearSummary.proRenewed = true;
    }
  }

  // Annual raise: +$10 in whichever role is held now — a day job's up to
  // workPayCap(), a pro's with no limit. The other role's rate waits.
  if (emp.status === "employed") {
    emp.workPay = Math.max(emp.workPay, Math.min(emp.workPay + BAL.payRaisePerYear, workPayCap()));
    yearSummary.newPayRate = emp.workPay;
  } else if (emp.status === "pro") {
    emp.proPay += BAL.payRaisePerYear;
    yearSummary.newPayRate = emp.proPay;
  }

  state.phaseDay = 0;
  const worn = ownedEquipment();
  state.equipment.owned = {};
  if (worn.length) yearSummary.equipmentExpired = worn.map((e) => `${e.icon} ${e.name}`);
  state.year += 1;
  state.seasonPhase = "preseason";
  state.roundIndex = 0;
  state.seasonResults = [];
  if (inTop()) {
    const joined = ensureTopRivals();
    if (joined.length) state.topJoined = joined;
  }
  const newLeagueData = buildSeasonLeagueData(state.rivals, state.leagueTier);
  state.schedule = newLeagueData.schedule;
  state.leagueRoundRobins = newLeagueData.roundRobins;
  state.leaguePoints = newLeagueData.points;
  state.playoff = null;
  let phaseEvent = state.retired
    ? `🎉 Year ${state.year} begins — retired: ${RETIRED_BLOCKS} invitationals, one every ${BAL.preseasonDays} days.${retireNote}`
    : `🎉 Year ${state.year} begins! A fresh ${roundsFor(state.leagueTier)}-round season has been scheduled — good luck.${retireNote}`;
  if (yearSummary.proEnded) phaseEvent += ` 📉 Sponsorship not renewed — your skill average was ${yearSummary.proEnded.avg}, under the ${yearSummary.proEnded.bar} needed. Time to find a job: ${yearSummary.proEnded.searchHours}h of Job Search.`;
  else if (yearSummary.proRenewed) phaseEvent += ` 🏆 Sponsorship renewed for Year ${state.year}.`;
  if (worn.length) phaseEvent += ` Last year's equipment has worn out (${worn.map((e) => e.name).join(", ")}).`;
  decidePreseasonEvent();
  return { yearSummary, phaseEvent };
}

/* ---------------------------------------------------------------------- */
/* Season/day phase engine                                                */
/* ---------------------------------------------------------------------- */
// Advances the season state machine by one day. Call after resolveDay().
// Returns { matchResult, phaseEvent, yearSummary, newYearNow } — any may be
// null. newYearNow: the season ended on the Final's day, so the caller
// starts the new year (startNewYear) straight after.
function processDayEnd() {
  state.phaseDay += 1;
  let matchResult = null;
  let phaseEvent = null;
  let yearSummary = null;
  let newYearNow = false;
  let eventSplash = null;

  if (state.seasonPhase === "preseason") {
    // This year's invitational (if any): a game on each of the preseason's
    // last PY_GAMES days.
    if (preseasonEvent() && state.phaseDay > BAL.preseasonDays - PY_GAMES) {
      const game = playEventGame(preseasonEvent());
      if (game) {
        matchResult = game.result;
        phaseEvent = game.event;
        eventSplash = game.splash || null;
      }
    }
    if (state.phaseDay >= BAL.preseasonDays && state.retired) {
      // Retired: the next invitational's block, or (after the last) a new year.
      const r = state.retired;
      if (state.events && state.events.choice && !(r.done || []).includes(state.events.choice)) r.done = [...(r.done || []), state.events.choice];
      EVENT_IDS.forEach((id) => (state.allocation[EVENTS[id].courseAct] = 0));
      if (r.block >= RETIRED_BLOCKS - 1) {
        newYearNow = true;
        return { matchResult, phaseEvent, yearSummary, newYearNow, eventSplash };
      }
      r.block += 1;
      state.phaseDay = 0;
      decidePreseasonEvent();
      eventSplash = [].concat(eventSplash || [], retiredBlockSplash());
      phaseEvent = `${phaseEvent ? phaseEvent + " " : ""}🎟️ Invitational ${r.block + 1} of ${RETIRED_BLOCKS} — ${BAL.preseasonDays} days to prepare.`;
      return { matchResult, phaseEvent, yearSummary, newYearNow, eventSplash };
    }
    if (state.phaseDay >= BAL.preseasonDays) {
      state.seasonPhase = "regular";
      state.phaseDay = 0;
      // 🥤 The sponsor restocks a pro's fridge for the new season.
      if (state.employment.status === "pro") state.employment.fridge = BAL.fridgeSize;
      state.roundIndex = 0;
      state.skillCycleDay = 0;
      state.activeSkills = rollActiveSkills();
      allSkillKeys().forEach((k) => {
        state.allocation.skills[k] = 0;
      });
      EVENT_IDS.forEach((id) => (state.allocation[EVENTS[id].courseAct] = 0));
      const focus = state.activeSkills.map((k) => `${skillMeta(k).icon} ${skillMeta(k).name}`).join(", ");
      phaseEvent = `${phaseEvent ? phaseEvent + " " : ""}🏁 Preseason over — the ${roundsFor(state.leagueTier)}-round regular season begins. This week's focus: ${focus}.`;
    }
    return { matchResult, phaseEvent, yearSummary, newYearNow, eventSplash };
  }

  if (state.seasonPhase === "regular") {
    if (state.phaseDay >= BAL.roundIntervalDays) {
      state.phaseDay = 0;
      const fixture = state.schedule[state.roundIndex];
      if (fixture && fixture.bye) {
        fixture.played = true;
        for (const tier of leagueTiers()) resolveLeagueRoundForTier(tier, state.roundIndex);
        phaseEvent = `🛌 Bye week over — round ${state.roundIndex + 1} played without you.`;
        state.roundIndex += 1;
      } else {
      // Table position before this round's results land, for the match
      // summary's "moved from X to Y" — rank/rating alone don't tell you
      // where you actually sit in the table.
      const standingsBefore = buildStandingsFromPoints(state.leagueTier);
      const positionBefore = standingsBefore.findIndex((r) => r.isPlayer) + 1;
      matchResult = resolveMatch(fixture);
      matchResult.opponentName = fixture.name;
      matchResult.opponentRivalId = fixture.rivalId;
      matchResult.roundLabel = `Round ${state.roundIndex + 1}/${roundsFor(state.leagueTier)}`;
      matchResult.tier = state.leagueTier;
      const youFirst = matchResult.win || matchResult.draw;
      recordLeagueResult(state.leagueTier, String(state.roundIndex + 1), youFirst ? HISTORY_PLAYER_ID : fixture.rivalId, youFirst ? fixture.rivalId : HISTORY_PLAYER_ID, youFirst ? matchResult.rankBefore : matchResult.opponentRating, youFirst ? matchResult.opponentRating : matchResult.rankBefore, !!matchResult.draw);
      const win = matchResult.win, draw = !!matchResult.draw;
      recordRivalResultVsPlayer(fixture.rivalId, win ? "W" : draw ? "D" : "L", matchResult.rankBefore);
      fixture.played = true;
      fixture.win = win;
      fixture.draw = draw;
      state.seasonResults.push({ opponent: fixture.name, win, draw });
      // Credit the player's own match too — the rival earns their points
      // from it like any other pairing, so the table reflects every result.
      const pointsTier = state.leaguePoints[state.leagueTier];
      if (win) pointsTier.player = (pointsTier.player || 0) + BAL.winPoints;
      else if (draw) {
        pointsTier.player = (pointsTier.player || 0) + BAL.drawPoints;
        pointsTier[fixture.rivalId] = (pointsTier[fixture.rivalId] || 0) + BAL.drawPoints;
      } else pointsTier[fixture.rivalId] = (pointsTier[fixture.rivalId] || 0) + BAL.winPoints;
      for (const tier of leagueTiers()) {
        resolveLeagueRoundForTier(tier, state.roundIndex);
      }
      const standingsAfter = buildStandingsFromPoints(state.leagueTier);
      matchResult.positionBefore = positionBefore;
      matchResult.positionAfter = standingsAfter.findIndex((r) => r.isPlayer) + 1;
      // Both sides' table places going into the match, for Head to Head.
      const oppPos = standingsBefore.findIndex((r) => r.rivalId === fixture.rivalId) + 1;
      if (oppPos > 0) matchResult.h2hTable = { you: positionBefore, opp: oppPos, label: "📊 Table" };
      matchResult.leagueSize = standingsAfter.length;
      state.roundIndex += 1;
      }

      if (state.roundIndex >= roundsFor(state.leagueTier)) {
        const playedTier = state.leagueTier;
        // A shorter top-tier season: every other league plays out its
        // remaining rounds now, so all tables finish together.
        for (let r = state.roundIndex; r < BAL.seasonRounds; r++) {
          for (const tier of leagueTiers()) if (tier !== playedTier) resolveLeagueRoundForTier(tier, r);
        }
        // A trophy: every regular-season match won at the top.
        if (playedTier === TOP_TIER && state.seasonResults.length === state.schedule.filter((f) => !f.bye).length && state.seasonResults.every((r) => r.win)) {
          state.trophies = state.trophies || { sweeps: [], unbeaten: [] };
          if (!state.trophies.unbeaten.includes(state.year)) state.trophies.unbeaten.push(state.year);
        }
        const result = processLeagueSeasonEnd();
        state.lastStandings = result.standings;
        state.lastPlayerPosition = result.playerPosition;
        state.lastStandingsTier = playedTier;
        noteTableTop();
        const pos = result.playerPosition;
        const size = result.standings.length;
        if (result.qualified) {
          state.seasonPhase = "playoffs";
          state.playoff = buildPlayoffBracket(result.standings, playedTier);
          const stakes =
            playedTier > 1 && pos <= BAL.promotionTablePlaces
              ? ` Top ${BAL.promotionTablePlaces} — promotion secured!`
              : playedTier > 1
              ? " Win the playoffs to earn promotion."
              : "";
          phaseEvent = `🏆 Regular season complete! Finished #${pos} of ${size} in ${lg(playedTier)} — through to the playoffs as seed ${state.playoff.playerSeed}.${stakes}`;
        } else {
          state.seasonPhase = "offseason";
          state.offseasonDays = campDays();
          state.offseasonReason = "missed";
          clearSkillHours();
          const outcome = finalizeSeasonMovement(null);
          phaseEvent = `📋 Regular season complete. Finished #${pos} of ${size} in ${lg(playedTier)} — missed the top ${playoffSizeFor(playedTier)} playoff cutoff.${outcome} ${state.offseasonDays}-day off-season starts now — at home, or at the all-inclusive 🏕️ training camp. Skill hours are back to 0h for your new plan.`;
        }
      }
    }
    return { matchResult, phaseEvent, yearSummary, newYearNow };
  }

  if (state.seasonPhase === "playoffs") {
    if (state.phaseDay >= BAL.roundIntervalDays) {
      state.phaseDay = 0;
      const result = resolvePlayoffRound();
      matchResult = result.matchResult;
      phaseEvent = result.summary;
      if (result.seasonOver) {
        state.seasonPhase = "offseason";
        clearSkillHours();
        if (state.playoff.eliminated) {
          // Knocked out: training camp for the rest of the playoff window
          // — an early exit gets its time back as training, same as missing
          // the playoffs entirely. Out in the Final: none.
          state.offseasonDays = eliminatedCampDays(state.playoff.stage);
          state.offseasonReason = "eliminated";
        } else {
          state.offseasonDays = 0;
          state.offseasonReason = "playoffs";
        }
        phaseEvent += finalizeSeasonMovement(result.champion);
        if (state.offseasonDays > 0) {
          phaseEvent += ` ${state.offseasonDays}-day off-season starts now — at home, or at the all-inclusive 🏕️ training camp. Skill hours are back to 0h for your new plan.`;
        } else {
          // The Final was the last day of the year — the new one starts now
          // (runDay rolls it over once this season's screen is built).
          newYearNow = true;
        }
      }
    }
    return { matchResult, phaseEvent, yearSummary, newYearNow };
  }

  if (state.seasonPhase === "offseason") {
    if (state.phaseDay >= state.offseasonDays) ({ yearSummary, phaseEvent } = startNewYear());
    return { matchResult, phaseEvent, yearSummary, newYearNow };
  }

  return { matchResult, phaseEvent, yearSummary, newYearNow };
}

// Phrases a days-until countdown for the topbar/Career "next up" text.
// 1 day away means ending today's day is what triggers it, so "after
// today" reads clearer in context than "in 1d" — everything else is
// spelled out in full rather than abbreviated ("in 3 days", not "in 3d").
function daysUntilPhrase(daysUntil) {
  return daysUntil === 1 ? "after today" : `in ${daysUntil} days`;
}

// Topbar line 2. Kept short so the Unassigned hours pill fits beside it on
// a phone — a longer line pushes the pill down onto a row of its own.
function matchOddsLine(winPct, daysUntil) {
  return `${winPct}% to win · match ${daysUntil <= 0 ? "today" : daysUntilPhrase(daysUntil)}`;
}

// 🛌 A bye week (an odd-sized league: the top tier's 11): no match this
// week. You pick how to use it — Train (every skill trainable), Scout (+2
// focus-skill edge next match) or Recover (Rest, Calm and Health recover
// twice as fast). Support keeps building to the next match; staff contracts
// end on day 7 as usual; no Knowledge check.
const BYE_CHOICES = {
  train: { icon: "🏋️", name: "Train", desc: () => `Every skill can be trained this week (${playSkillKeys().map((k) => skillMeta(k).icon).join("")}), not just the focus.` },
  scout: { icon: "🔍", name: "Scout", desc: () => `+${BAL.byeScoutEdge} focus-skill edge in your next match${(() => { const i = getNextMatchInfo(); return i.opponentName ? ` (vs ${i.opponentName})` : ""; })()}.` },
  recover: { icon: "🧘", name: "Recover", desc: () => `Rest, Calm and Health recover ${BAL.byeRecoverMult}× as fast this week.` },
};
function byeWeek(s = state) {
  const f = s.seasonPhase === "regular" && s.schedule && s.schedule[s.roundIndex];
  return !!(f && f.bye);
}
// This bye week's choice (null before one's made).
function byeChoice() {
  const b = state.bye;
  return byeWeek() && b && b.year === state.year && b.round === state.roundIndex ? b.choice : null;
}
function byeChoiceDue() {
  return byeWeek() && !byeChoice();
}
// Scouted: the match straight after your bye week.
function byeScoutEdge() {
  const b = state.bye;
  return b && b.choice === "scout" && b.year === state.year && state.seasonPhase === "regular" && state.roundIndex === b.round + 1 ? BAL.byeScoutEdge : 0;
}
function openByeChoice(onDone = null) {
  const info = getNextMatchInfo();
  let chosen = false;
  openModal(`
    <div class="splash">
      <div class="splash-icon">🛌</div>
      <div class="splash-title">Bye week</div>
      <div class="splash-sub">Round ${state.roundIndex + 1} of ${roundsFor(state.leagueTier)} — no match for you this week${info.opponentName ? `. Next: <b>${escapeHtml(info.opponentName)}</b> ${daysUntilPhrase(info.daysUntil)}` : ""}.</div>
      <p class="modal-sub">Pick how to use it:</p>
      <div class="bye-choices">${Object.entries(BYE_CHOICES).map(([k, c]) => `<button class="bye-choice" data-bye="${k}"><span class="bye-icon">${c.icon}</span><span><b>${c.name}</b><br><span class="kv-dim">${c.desc()}</span></span></button>`).join("")}</div>
      <p class="modal-sub">👪 Support keeps building through to your next match. Staff contracts still end on day 7, and there's no Knowledge check this week.</p>
    </div>`, {
    ownClose: true,
    // It has to be chosen: closing it any other way brings it back.
    onDismiss: () => (chosen ? onDone && onDone() : setTimeout(() => openByeChoice(onDone), 0)),
  });
  $("modalBody").querySelectorAll("[data-bye]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.bye;
    state.bye = { year: state.year, round: state.roundIndex, choice: k };
    if (!inSeason() || k !== "train") allSkillKeys().forEach((x) => !trainableSkills().includes(x) && (state.allocation.skills[x] = 0));
    logEvent(`🛌 Bye week: ${BYE_CHOICES[k].icon} ${BYE_CHOICES[k].name} — ${BYE_CHOICES[k].desc()}`, "event-season");
    chosen = true;
    saveState();
    closeModal();
    renderAll();
  }));
}

function getNextMatchInfo() {
  const s = state;
  if (s.seasonPhase === "preseason") {
    const daysUntil = BAL.preseasonDays - s.phaseDay;
    // This preseason's invitational: its next game, like a league match.
    const g = nextEventGame();
    if (g) {
      const E = EVENTS[g.id];
      const score = g.n > 1 && !E.ko ? ` · ${E.tri ? "you're" : "series"} ${g.series.you}–${g.series.opp}` : "";
      const what = g.kind === "three" ? "Three-way final" : KO_KIND_LABEL[g.kind] || `Game ${g.n}/${PY_GAMES}`;
      const name = g.name || g.rival.name;
      return {
        kind: "event",
        daysUntil: g.daysUntil,
        eventName: name,
        label: `${E.icon} ${what} vs ${name} · ${g.winPct}% · ${daysUntilPhrase(g.daysUntil)}`,
        labelLine1: `${E.icon} ${what} vs ${name}`,
        labelLine2: matchOddsLine(g.winPct, g.daysUntil) + score,
      };
    }
    if (s.retired) {
      const left = (RETIRED_BLOCKS - 1 - s.retired.block) * BAL.preseasonDays + daysUntil;
      return { kind: "preseason", label: `🏖️ Retired · invitational ${s.retired.block + 1}/${RETIRED_BLOCKS} · ${s.retired.block + 1 < RETIRED_BLOCKS ? `next block ${daysUntilPhrase(daysUntil)}` : `new year ${daysUntilPhrase(left)}`}` };
    }
    return { kind: "preseason", label: `Season starts ${daysUntilPhrase(daysUntil)}` };
  }
  if (s.seasonPhase === "regular") {
    let idx = s.roundIndex;
    while (s.schedule[idx] && s.schedule[idx].bye) idx++;
    const bye = idx > s.roundIndex;
    const daysUntil = BAL.roundIntervalDays - s.phaseDay + (idx - s.roundIndex) * BAL.roundIntervalDays;
    const fixture = s.schedule[idx];
    if (!fixture && bye) {
      const label = `🛌 Bye week · season ends ${daysUntilPhrase(BAL.roundIntervalDays - s.phaseDay)}`;
      return { kind: "bye", daysUntil: BAL.roundIntervalDays - s.phaseDay, label, labelLine1: label, labelLine2: "" };
    }
    if (!fixture) return { kind: "regular-end", label: "Season wrapping up…" };
    const roundNum = idx + 1;
    if (bye) {
      const winPct = oddsPct(winProbabilityAgainst(fixture));
      return {
        kind: "fixture", bye: true, daysUntil, opponentName: fixture.name, opponentRating: Math.round(liveOpponentRating(fixture)), opponentRivalId: fixture.rivalId, winPct,
        label: `🛌 Bye week · then Rd ${roundNum} vs ${fixture.name} · ${winPct}% · ${daysUntilPhrase(daysUntil)}`,
        labelLine1: `🛌 Bye week · then Rd ${roundNum} vs ${fixture.name}`,
        labelLine2: matchOddsLine(winPct, daysUntil),
      };
    }
    const liveRating = liveOpponentRating(fixture);
    const winPct = oddsPct(winProbabilityAgainst(fixture));
    const oppRating = Math.round(liveRating);
    return {
      kind: "fixture",
      daysUntil,
      opponentName: fixture.name,
      opponentRating: oppRating,
      opponentRivalId: fixture.rivalId,
      winPct,
      label: daysUntil <= 0
        ? `Rd ${roundNum} TODAY vs ${fixture.name} · ${winPct}%`
        : `Rd ${roundNum}/${roundsFor(state.leagueTier)} vs ${fixture.name} · ${winPct}% · ${daysUntilPhrase(daysUntil)}`,
      labelLine1: daysUntil <= 0
        ? `Rd ${roundNum} TODAY vs ${fixture.name}`
        : `Rd ${roundNum}/${roundsFor(state.leagueTier)} vs ${fixture.name}`,
      labelLine2: matchOddsLine(winPct, daysUntil),
    };
  }
  if (s.seasonPhase === "playoffs") {
    const daysUntil = BAL.roundIntervalDays - s.phaseDay;
    const p = s.playoff;
    const idx = p.currentRound.findIndex((t) => t.isPlayer);
    const opp = idx >= 0 ? p.currentRound[idx % 2 === 0 ? idx + 1 : idx - 1] : null;
    const roundName = PLAYOFF_ROUND_NAMES[p.stage];
    const liveRating = opp ? liveOpponentRating(opp) : null;
    const winPct = opp ? oddsPct(winProbabilityAgainst(opp)) : null;
    const oppRating = opp ? Math.round(liveRating) : null;
    return {
      kind: "playoff",
      daysUntil,
      opponentName: opp ? opp.name : "?",
      opponentRating: oppRating,
      opponentRivalId: opp ? opp.rivalId : null,
      winPct,
      label: daysUntil <= 0
        ? `${roundName} TODAY vs ${opp ? opp.name : "?"}${winPct != null ? " · " + winPct + "%" : ""}`
        : `${roundName} vs ${opp ? opp.name : "?"}${winPct != null ? " · " + winPct + "%" : ""} · ${daysUntilPhrase(daysUntil)}`,
      labelLine1: daysUntil <= 0 ? `${roundName} TODAY vs ${opp ? opp.name : "?"}` : `${roundName} vs ${opp ? opp.name : "?"}`,
      labelLine2: winPct != null ? matchOddsLine(winPct, daysUntil) : daysUntilPhrase(daysUntil),
    };
  }
  if (s.seasonPhase === "offseason") {
    const daysUntil = s.offseasonDays - s.phaseDay;
    let outcome = "Season over";
    if (inCamp(s)) outcome = "🏕️ Training camp";
    else if (isTrainingCamp(s)) outcome = "Off-season";
    else if (s.playoff && s.playoff.champion) outcome = "🏆 Champion!";
    else if (s.playoff && s.playoff.eliminated) outcome = "Eliminated";
    const label = `${outcome} · Year ${s.year + 1} ${daysUntilPhrase(daysUntil)}`;
    // Not at camp yet: its price (falling each day) — tap to join.
    if (campOffered(s)) {
      const price = campPrice(s), short = price - s.cash;
      return { kind: "offseason", daysUntil, campOffer: true, label, labelLine1: label, labelLine2: short > 0 ? `🏕️ Camp $${fmt(price)} · need $${fmt(short)} more` : `🏕️ Join camp · $${fmt(price)} ›` };
    }
    return { kind: "offseason", daysUntil, label };
  }
  return { kind: "unknown", label: "" };
}

// Every 7 days, reroll which 1-3 skills are trainable for the coming week —
// revealed only now, at the end of the previous cycle, never in advance.
// Hours pending on the old active skills are cleared since they're about to
// become untrainable; the player reassigns under the new focus.
function advanceSkillCycle(wasInSeason) {
  // Outside the season everything is trainable (see trainableSkills()), so
  // the weekly reveal only runs on days that are in-season both before and
  // after processDayEnd() — which runs first and can change seasonPhase on
  // this exact call. The regular season's first week is rolled when it
  // starts (processDayEnd), and a season that just ended doesn't announce a
  // "week ahead" it no longer has.
  if (!wasInSeason || !inSeason()) return null;
  state.skillCycleDay += 1;
  if (state.skillCycleDay < 7) return null;
  state.skillCycleDay = 0;
  state.activeSkills = rollActiveSkills();
  allSkillKeys().forEach((k) => {
    state.allocation.skills[k] = 0;
  });
  const names = state.activeSkills.map((k) => `${skillMeta(k).icon} ${skillMeta(k).name}`).join(", ");
  return `📋 New focus for the week ahead: ${names}.`;
}

function phaseLabelText() {
  const s = state;
  const league = `${lg(s.leagueTier)} · `;
  if (s.seasonPhase === "preseason") return league + "Preseason";
  if (s.seasonPhase === "regular") return league + "Regular";
  if (s.seasonPhase === "playoffs") return league + "Playoffs";
  // The offseason label right after this already names it (Training camp,
  // 🏆 Champion!, …), so don't say "Camp" twice.
  if (s.seasonPhase === "offseason") return `${lg(s.leagueTier)}`;
  return "";
}

/* ---------------------------------------------------------------------- */
/* UI rendering                                                           */
/* ---------------------------------------------------------------------- */
const $ = (id) => document.getElementById(id);

const ACT_MAX = { exercise: BAL.gymMaxHours, sleep: 12, relax: 12, nutrition: 4, get support() { return supportMaxHours(); }, ...Object.fromEntries(EVENT_IDS.map((id) => [EVENTS[id].courseAct, 16])) };
const SKILL_MAX_HOURS = 16;

function markerPct(threshold, max) {
  return clamp((threshold / max) * 100, 0, 100);
}

function renderTopbar() {
  $("cashVal").textContent = fmtCashShort(state.cash);
  $("rankVal").textContent = fmt(state.rank);
  // Leagues button carries your table position, tinted like the table's own
  // zones: promotion (green), relegation (red), outside the playoffs (dim).
  const tp = playerTablePosition();
  const lb = $("leaguesBtn");
  if (tp) {
    const zone =
      tp.tier > 1 && tp.pos <= BAL.promotionTablePlaces ? "pos-promo"
      : tp.tier !== TOP_TIER && tp.tier < BAL.leagueCount && tp.pos > tp.size - BAL.relegationCount ? "pos-releg"
      : tp.pos > playoffSizeFor(tp.tier) ? "pos-out"
      : "";
    lb.innerHTML = `🏅<span class="leagues-pos ${zone}">#${tp.pos}</span>`;
    lb.classList.add("has-pos");
    lb.title = `${tp.final ? "Final regular-season" : "Current"} position: #${tp.pos} of ${tp.size} in ${lg(tp.tier)}`;
  } else {
    lb.textContent = "🏅";
    lb.classList.remove("has-pos");
    lb.title = "Leagues";
  }
  const info = getNextMatchInfo();
  const phase = `Y${state.year} · ${phaseLabelText()}`;
  $("matchCounter").textContent = `${phase} · ${info.labelLine1 || info.label}`;
  $("matchCounter2").textContent = info.labelLine1 ? (info.labelLine2 || "") : "";
  // The match lines open the next-match preview whenever there is one.
  const hasNext = ((info.kind === "fixture" || info.kind === "playoff") && info.opponentRivalId != null) || !!info.campOffer;
  $("matchCounter").classList.toggle("tappable", hasNext);
  $("matchCounter2").classList.toggle("tappable", hasNext);
}

// The next-match preview on its own, from the top bar's match lines.
function openNextMatch() {
  if (getNextMatchInfo().campOffer) return openCampOffer();
  const preview = nextMatchPreviewHtml();
  if (!preview) return;
  const info = getNextMatchInfo();
  const html = `
      ${stickyHeadHtml("Next Match")}
      <div class="match-card">
        ${preview}
        <button class="ghost-btn" id="nextMatchRival">View ${info.opponentName}</button>
        <button class="primary-btn" id="nextMatchOk">Close</button>
      </div>`;
  openModal(html, { ownClose: true, page: { key: "nextMatch", reopen: openNextMatch } });
  $("nextMatchRival").addEventListener("click", () => openRival(info.opponentRivalId));
  $("nextMatchOk").addEventListener("click", closeModal);
}

function renderStats() {
  const s = state.stats;
  const banner = $("warningBanner");
  const msgs = [];
  if (state.burnout.active) msgs.push("🔥 Burnout active — training & exercise are far less effective. Relax to recover.");
  else if (s.composure <= 10) msgs.push("🔥 Calm critical — burnout imminent. Schedule relaxation soon.");
  // At camp the camp card says it instead: rehab replaces the Gym session.
  if (state.injury.active && !inCamp()) msgs.push(`🤕 Injured — Gym locked for ${state.injury.daysLeft} more ${state.injury.daysLeft === 1 ? "day" : "days"}.`);
  if (s.rest <= 30) msgs.push("🌙 Severely low Rest — your body is breaking down. Sleep more.");
  if (s.phys <= 20) msgs.push("💪 Health critically low — it's capping your training gains.");
  if (s.nutrition <= BAL.nutritionHoursCapLow) msgs.push(`🥗 Nutrition critical — your day is capped at only ${dailyHoursCap(s.nutrition)}h. Eat better to earn more hours back.`);

  if (msgs.length) {
    banner.innerHTML = msgs.join("<br>");
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }
}

function totalAssigned() {
  const a = state.allocation;
  const skillSum = trainableSkills().reduce((sum, k) => sum + (a.skills[k] || 0), 0);
  if (inCamp()) return skillSum; // camp runs the rest of the day
  const cev = courseEvent();
  return skillSum + a.exercise + a.sleep + a.relax + a.nutrition + (a.work || 0) + (supportActive() ? a.support || 0 : 0) + (cev ? a[EVENTS[cev].courseAct] || 0 : 0);
}

// One row does double duty as both the stat readout (name, value/cap, bar)
// and the time-allocation control (slider + stepper) for a single lever —
// no more showing the same name twice in two separate sections.
// scaleMax: what a full bar means. Defaults to cap; skills and Health pass
// 100 so every bar shares one scale, with the stretch from the current cap
// to 100 hatched as locked (otherwise 39/50 and 47/60 both look "nearly full").
function lockedZoneHtml(cap, scaleMax) {
  if (cap >= scaleMax) return "";
  const capPct = clamp((cap / scaleMax) * 100, 0, 100);
  return `<div class="bar-locked" style="left:${capPct}%;width:${100 - capPct}%"></div>`;
}

// heldBelow: something else (a hired coach) stops this stat slipping, so
// under the marker reads neutral rather than red.
// bank / bankPreview: a reserve above 100 (Calm), drawn as a bright strip
// over the full bar — its width is the reserve's share of the most it can hold.
// A row's readout, in pieces that stay whole: when it doesn't fit beside
// the name it wraps at a " · " rather than being cut off.
function outcomeHtml(text) {
  return String(text)
    .split(" · ")
    .map((part, i) => `<span class="outcome-part">${i ? "· " : ""}${part}</span>`)
    .join(" ");
}
// ⭐ after a specialisation's name — red once its XP is 100 and another
// skill could use the ⭐ instead (the 🎓 pop-up said so; this keeps saying it).
function specStarMaxed(k) {
  return SKILL_KEYS.includes(k) && isSpecialisation(k) && skillXp(k) >= BAL.xpMax && SKILL_KEYS.some((o) => !isSpecialisation(o) && skillXp(o) < BAL.xpMax);
}
function specStarHtml(k) {
  if (!isSpecialisation(k)) return "";
  return specStarMaxed(k) ? ` <button class="star-btn" data-spec-change title="XP ${BAL.xpMax}: it earns no more — tap to give this ⭐ to another skill" aria-label="XP ${BAL.xpMax} — change specialisations"><span class="star-maxed">⭐</span></button>` : " ⭐";
}
function comboRowHtml(key, { icon, label, labelHtml = label, outcomeText, value, previewValue, cap, scaleMax = cap, hours, maxHours, markerHours, shopTag, disabled, barClass, heldBelow = false, bank = 0, bankPreview = 0, xpStrip = "" }) {
  const barPct = clamp((value / scaleMax) * 100, 0, 100);
  const previewPct = previewValue == null ? barPct : clamp((previewValue / scaleMax) * 100, 0, 100);
  const overlayLeft = Math.min(barPct, previewPct);
  const overlayWidth = Math.abs(previewPct - barPct);
  // Always green for a gain, always red for a loss — not tinted by the
  // bar's own color — so direction reads at a glance.
  const overlayCls = previewPct > barPct ? "bar-preview-gain" : "bar-preview-loss";
  const overlayHtml = overlayWidth > 0.3 ? `<div class="bar-preview ${overlayCls} bar-fill" style="left:${overlayLeft}%;width:${overlayWidth}%"></div>` : "";
  const mPct = markerPct(markerHours, maxHours);
  // Tint the slider track itself so meeting (or missing) a stat's decay
  // threshold reads at a glance, not just from the marker tick.
  const meetsMarker = markerHours > 0 ? hours >= markerHours : null;
  const sliderCls = meetsMarker === null ? "" : meetsMarker ? "slider-meets" : heldBelow ? "slider-held" : "slider-under";
  const barHtml = `<div class="bar combo-bar"><div class="bar-fill ${barClass}" style="width:${barPct}%"></div>${lockedZoneHtml(cap, scaleMax)}${overlayHtml}${bankHtml(bank, bankPreview)}${xpStrip}</div>`;
  // Compact (⚙️ Settings): icon, bar and − 2h + on one line, the rest
  // under it. The hours are green once they meet the minimum, red when not.
  if (compactPlan()) {
    // Green: meets its minimum · red: under it (rusts) · blue: hours on a row
    // with no minimum (Support, a course) · grey: everything else.
    const hrsCls = disabled ? "" : meetsMarker === null ? (hours > 0 ? "hrs-on" : "") : meetsMarker ? "hrs-meets" : heldBelow ? "" : "hrs-under";
    return `
  <div class="activity combo-row compact-row ${barClass === "skill" ? "skill-row" : ""}" data-act="${key}" style="${disabled ? "opacity:0.45" : ""}">
    <div class="compact-top">
      <span class="activity-icon">${icon}</span>
      ${barHtml}
      <div class="compact-step">
        <button class="step-btn" data-key="${key}" data-dir="-1" aria-label="Less ${label}" ${disabled ? "disabled" : ""}>−</button>
        <span class="activity-hours ${hrsCls}"><span id="hoursVal_${key}">${hours}</span>h</span>
        <button class="step-btn" data-key="${key}" data-dir="1" aria-label="More ${label}" ${disabled ? "disabled" : ""}>+</button>
      </div>
    </div>
    <div class="activity-row compact-info">
      <span class="activity-name">${labelHtml}</span>
      ${shopTag || ""}
      <span class="combo-outcome">${outcomeHtml(outcomeText)}</span>
    </div>
  </div>`;
  }
  return `
  <div class="activity combo-row ${barClass === "skill" ? "skill-row" : ""}" data-act="${key}" style="${disabled ? "opacity:0.45" : ""}">
    <div class="activity-row">
      <span class="activity-icon">${icon}</span>
      <span class="activity-name">${labelHtml}</span>
      ${shopTag || ""}
      <span class="combo-outcome">${outcomeHtml(outcomeText)}</span>
      <span class="activity-hours"><span id="hoursVal_${key}">${hours}</span>h</span>
    </div>
    ${barHtml}
    <div class="stepper">
      <button class="step-btn" data-key="${key}" data-dir="-1" ${disabled ? "disabled" : ""}>−</button>
      <div class="slider-wrap">
        <input type="range" class="${sliderCls}" min="0" max="${maxHours}" step="1" value="${hours}" id="hours_${key}" data-key="${key}" ${disabled ? "disabled" : ""} />
        <div class="slider-marker" style="left:${mPct}%"></div>
      </div>
      <button class="step-btn" data-key="${key}" data-dir="1" ${disabled ? "disabled" : ""}>+</button>
    </div>
  </div>`;
}

function bankHtml(bank, bankPreview) {
  if (bank < 0.5 && bankPreview < 0.5) return "";
  const room = BAL.calmBankCap - 100;
  const now = clamp((bank / room) * 100, 0, 100);
  const next = clamp((bankPreview / room) * 100, 0, 100);
  return `<div class="bar-bank" style="width:${now}%"></div>${next > now + 0.3 ? `<div class="bar-bank bar-bank-gain" style="left:${now}%;width:${next - now}%"></div>` : ""}`;
}

// A skill's experience: a bright strip along the top of its bar, the
// width its share of 100 — plus, faint, what the next match would add.
function xpStripHtml(key, { preview = false } = {}) {
  const xp = (state.stats.xp && state.stats.xp[key]) || 0;
  const next = preview && inSeason() && xpEarnsHere() && state.activeSkills.includes(key)
    ? Math.min(BAL.xpMax, xp + xpGainFor(key, playerKnockout())) : xp;
  if (xp < 0.5 && next < 0.5) return "";
  const now = clamp((xp / BAL.xpMax) * 100, 0, 100);
  const to = clamp((next / BAL.xpMax) * 100, 0, 100);
  return `<div class="bar-xp${xp >= BAL.xpMax ? " xp-max" : ""}" style="width:${now}%"></div>${to > now + 0.1 ? `<div class="bar-xp bar-xp-gain" style="left:${now}%;width:${to - now}%"></div>` : ""}`;
}
// What this match's focus skills will earn, for the next-match screen.
function xpMatchNote(knockout) {
  if (!state.activeSkills.some((k) => SKILL_KEYS.includes(k))) return `Each focus skill earns <b>+${xpGainFor(state.activeSkills[0], knockout)} XP</b> from this match`;
  const other = xpGainFor(SKILL_KEYS.find((k) => !isSpecialisation(k)) || SKILL_KEYS[0], knockout);
  return `⭐ focus skills earn <b>+${BAL.xpPerMatch * BAL.xpSpecMult * (knockout ? BAL.xpPlayoffMult : 1)} XP</b> from this match, other focus skills ${other ? `+${other}` : "none"}`;
}
// Every one of the seven at 100 XP.
function allSevenMastered() {
  return SKILL_KEYS.every((k) => skillXp(k) >= BAL.xpMax);
}
// "XP 12" beside a skill once experience can be (or has been) earned.
function xpText(key) {
  const xp = (state.stats.xp && state.stats.xp[key]) || 0;
  return xp > 0 || xpEarnsHere() ? ` · XP ${fmt(xp)}` : "";
}

// Net of cost of living, not gross pay — what actually lands in (or leaves)
// cash each day. The Career modal still breaks out gross pay and expenses.
function netPerDayTag(net) {
  return `<span class="skill-shop-tag${net < 0 ? " skill-shop-tag-negative" : ""}">Net ${fmtMoney(net)}/d</span>`;
}

// Work / Job Search / Pro Duties share one slider and one row — only what
// it's called, what it requires, and what its bar means change with status.
function workRowHtml() {
  const emp = state.employment;
  const a = state.allocation;
  const hours = a.work || 0;
  const maxHours = workMaxHours();

  if (emp.status === "unemployed") {
    return comboRowHtml("work", {
      icon: "🔍",
      label: "Job Search",
      outcomeText: `${fmt(emp.jobSearchHours)}/${jobSearchTarget()}h`,
      shopTag: netPerDayTag(-BAL.dailyExpenses),
      value: emp.jobSearchHours,
      previewValue: Math.min(emp.jobSearchHours + hours, jobSearchTarget()),
      cap: jobSearchTarget(),
      hours,
      maxHours,
      markerHours: BAL.jobSearchMinHours,
      barClass: "work",
    });
  }

  const isPro = emp.status === "pro";
  if (onLeave()) {
    const back = leaveDaysLeft();
    return comboRowHtml("work", {
      icon: "🏖️",
      label: state.retired ? "Retired" : "Annual leave",
      // Days of leave left — kept short: iPhone's font leaves little room
      // beside the label and the Net tag.
      outcomeText: `${back} day${back === 1 ? "" : "s"} left`,
      shopTag: netPerDayTag((isPro ? emp.proPay : emp.workPay) - BAL.dailyExpenses),
      value: jobSecurityPct(),
      previewValue: jobSecurityPreviewPct(0, isPro),
      cap: 100,
      hours: 0,
      maxHours: 1,
      markerHours: 0,
      disabled: true,
      barClass: "work",
    });
  }
  const required = isPro ? proDutyHours() : requiredWorkHours("employed");
  const atRisk = hours < required;
  const livesText = `${fmt1(livesRemaining())}/${fmt1(BAL.strikesToFire)} left`;
  const ot = overtimePay(hours);
  const otText = ot > 0 ? ` · +$${ot} OT` : "";
  const sponsorText = !isPro && playoffSponsored() ? `🎁 ${BAL.playoffWorkHours}h playoffs · ` : "";
  // 🏆 Reached League 2: the skill average a sponsor wants, as you go.
  const proText = !isPro && !state.retired && state.peakLeagueTier <= BAL.goProLeagueTier ? ` · <span class="${meetsProSkillBar() ? "pro-met" : "pro-near"}">🏆 Pro ${skillAverage()}/${proAverageBar()}</span>` : "";
  const outcomeText = (atRisk ? "⚠️ " : "") + sponsorText + (isPro ? `${livesText} · ${techniqueStatusText()}` : `${livesText}${otText}${proText}`);
  const techStrip = isPro && !onLeave() && !inCamp() ? techniqueStripHtml(hours, required) : "";
  const statusTag = netPerDayTag((isPro ? emp.proPay : emp.workPay) + ot - BAL.dailyExpenses);
  return comboRowHtml("work", {
    icon: isPro ? "📱" : "💼",
    label: isPro ? "Pro Duties" : "Work",
    outcomeText,
    shopTag: statusTag,
    value: jobSecurityPct(),
    previewValue: jobSecurityPreviewPct(hours, isPro),
    cap: 100,
    hours,
    maxHours,
    markerHours: required,
    barClass: "work",
    xpStrip: techStrip,
  });
}
// 📘 A pro's technique: a thin strip along the top of the Pro Duties bar.
// With one to master, its hours done (and, faint, what today's spare hours
// add); caught up, the days towards the next one (and, faint, how much
// sooner today's spare hours bring it). Nothing once all are mastered.
function techniqueStripHtml(hours, required) {
  const emp = state.employment, cur = emp.techniqueQueue[0];
  const r = proSpareHours(Math.max(0, hours - required));
  let now, next;
  if (cur) {
    now = cur.hoursDone / cur.hoursNeeded;
    next = Math.min(cur.hoursNeeded, cur.hoursDone + r.technique) / cur.hoursNeeded;
  } else if (techniqueLeftToLearn()) {
    now = emp.techniqueDayCounter / BAL.techniqueIntervalDays;
    next = (emp.techniqueDayCounter + r.soonerDays) / BAL.techniqueIntervalDays;
  } else return "";
  now = clamp(now * 100, 0, 100);
  next = clamp(next * 100, 0, 100);
  return `<div class="bar-tech${cur ? "" : " bar-tech-wait"}" style="width:${now}%"></div>${next > now + 0.1 ? `<div class="bar-tech bar-tech-gain" style="left:${now}%;width:${next - now}%"></div>` : ""}`;
}
// 🥤 A pro's fridge: a thin strip along the top of the Sleep bar,
// previewing tomorrow's (a drink gone for a night under 7h, back to full
// with an hour past what's required).
function fridgeTomorrow(hours, required, sleep = state.allocation.sleep || 0) {
  let n = fridgeDrinks();
  if (n > 0 && sleep < BAL.idealSleep) n -= 1;
  return hours >= required + 1 ? BAL.fridgeSize : n;
}
// 🍝 Carb loading: a thin strip along the top of the Food bar — today's
// banked hours (of the most), with tomorrow's as a faint gain or red loss.
function carbStripHtml(today, tomorrow) {
  if (!today && !tomorrow) return "";
  const pct = (h) => clamp((h / BAL.carbLoadMaxHours) * 100, 0, 100);
  const now = pct(today), next = pct(tomorrow);
  const change = next > now ? `<div class="bar-carb bar-carb-gain" style="left:${now}%;width:${next - now}%"></div>` : next < now ? `<div class="bar-carb bar-carb-loss" style="left:${next}%;width:${now - next}%"></div>` : "";
  return `<div class="bar-carb" style="width:${Math.min(now, next)}%"></div>${change}`;
}
// "🥤 5/8 → 8": now, and tomorrow's when the plan changes it.
function fridgeText(hours, required) {
  const now = fridgeDrinks(), next = fridgeTomorrow(hours, required);
  return `🥤 ${now}/${BAL.fridgeSize}${next !== now ? ` → ${next}` : ""}`;
}
function fridgeStripHtml(hours, required) {
  const pct = (n) => (n / BAL.fridgeSize) * 100;
  const now = pct(fridgeDrinks()), next = pct(fridgeTomorrow(hours, required));
  const change = next > now ? `<div class="bar-fridge bar-fridge-gain" style="left:${now}%;width:${next - now}%"></div>` : next < now ? `<div class="bar-fridge bar-fridge-loss" style="left:${next}%;width:${now - next}%"></div>` : "";
  return `<div class="bar-fridge" style="width:${Math.min(now, next)}%"></div>${change}`;
}

function renderPlannerRows() {
  const a = state.allocation;
  const s = state.stats;
  const preview = previewTomorrow();
  const rows = [inCamp() ? campCardHtml() : workRowHtml()];
  if (canChooseEvent()) rows.unshift(eventChoiceRowHtml());

  trainableSkills().forEach((key) => {
    const meta = skillMeta(key);
    const cap = skillShownCap(key);
    const lvl = staffLevel(coachKey(key));
    // Tap it to go straight to this skill's coach in Staff.
    const shopTag = isTopSkill(key) || isEventSkill(key)
      ? `<span class="skill-shop-tag skill-shop-tag-none">solo</span>`
      : inCamp()
      ? `<button class="skill-shop-tag coach-link" data-coach="${key}">🏕️ Lv${lvl}</button>`
      : lvl > 0
      ? `<button class="skill-shop-tag coach-link" data-coach="${key}">🧑‍🏫 Lv${lvl}</button>`
      : `<button class="skill-shop-tag skill-shop-tag-none coach-link" data-coach="${key}" aria-label="No coach — tap for Staff">🧑‍🏫 –</button>`;
    rows.push(
      comboRowHtml(key, {
        icon: meta.icon,
        label: `${meta.name}${isSpecialisation(key) ? " ⭐" : ""}`,
        labelHtml: `${meta.name}${specStarHtml(key)}`,
        // 🛡️ = won't rust today: under 1h, but a coach or its XP holds it
        // (an emoji, not the word "held", so the row stays on 2 lines).
        outcomeText: `${fmt(s.skills[key])}/${cap}${(a.skills[key] || 0) < BAL.skillDecayThresholdHours && (lvl > 0 || s.skills[key] <= skillXp(key) + 1e-9) ? " 🛡️" : ""}${xpText(key)}`,
        value: s.skills[key],
        previewValue: preview.skills[key],
        cap,
        scaleMax: 100,
        hours: a.skills[key] || 0,
        maxHours: SKILL_MAX_HOURS,
        // A hired coach — or XP at the skill's level — stops rust: under 1h
        // shows neutral, not red.
        markerHours: BAL.skillDecayThresholdHours,
        heldBelow: lvl > 0 || s.skills[key] <= skillXp(key) + 1e-9 || isEventSkill(key),
        shopTag,
        barClass: "skill",
        xpStrip: xpStripHtml(key, { preview: true }),
      })
    );
  });

  // An invitational's course: its own slider, its parts in order.
  const cev = courseEvent();
  if (cev) {
    const E = EVENTS[cev], act = E.courseAct;
    const i = evCurrent(cev);
    const need = i == null ? 1 : evCourseHours(cev, i);
    const done = i == null ? 1 : evState(cev).course[i];
    rows.push(
      comboRowHtml(act, {
        icon: "📚",
        label: `${E.skill.name} course`,
        outcomeText: i == null ? "all 3 mastered" : `${E.course[i].icon} ${E.course[i].name} · ${fmt(done)}/${need}h · ${i + 1} of 3`,
        value: done,
        previewValue: i == null ? null : Math.min(need, done + (a[act] || 0)),
        cap: need,
        scaleMax: need,
        hours: a[act] || 0,
        maxHours: ACT_MAX[act],
        markerHours: 0,
        disabled: i == null,
        barClass: "skill",
      })
    );
  }

  // At camp, it runs Gym, Sleep, Relax and Food for you.
  if (inCamp()) {
    $("plannerRows").innerHTML = rows.join("");
    return;
  }
  const pCap = physCap();
  // Room for one note plus the injury readout before the row overflows.
  // The note is "Rest −N" when poor Rest is draining Health (otherwise
  // Health can keep dropping with Gym hours in, which reads as a bug), else
  // the skill multiplier. While injured the readout shows days left instead.
  const gymNote = preview.physDecayFromRest > 1 ? `Rest −${fmt1(preview.physDecayFromRest)}` : `×${physSynergy(s.phys).toFixed(2)} skill`;
  const risk = injuryChance(a.exercise);
  const injuryText = state.injury.active ? ` · 🤕 ${state.injury.daysLeft}d` : risk > 0 ? ` · ${fmtPct(risk)} 🤕` : "";
  rows.push(
    comboRowHtml("exercise", {
      icon: "🏃",
      label: "Gym",
      outcomeText: `Health ${fmt(s.phys)}/${pCap} · ${gymNote}${injuryText}`,
      value: s.phys,
      previewValue: preview.phys,
      cap: pCap,
      scaleMax: 100,
      hours: a.exercise,
      maxHours: ACT_MAX.exercise,
      markerHours: gymMin(),
      disabled: state.injury.active,
      barClass: "phys",
    })
  );
  const capToday = dailyHoursCap(s.nutrition);
  const capTomorrow = dailyHoursCap(preview.nutrition);
  let nutritionOutcome = `${fmt(s.nutrition)}/100`;
  if (capToday < BAL.dailyHoursCeiling) nutritionOutcome += ` · ${capToday}h today`;
  if (capTomorrow !== capToday) nutritionOutcome += ` → ${capTomorrow}h tomorrow`;
  const carbToday = state.carbHours || 0;
  const carbTomorrow = carbHoursFrom(a.nutrition, s.nutrition);
  // One 🍝 for both parts so the row fits: "🍝 +2h today · +3h tmrw".
  const carbParts = [carbToday ? `+${carbToday}h today` : "", carbTomorrow ? `+${carbTomorrow}h tmrw` : ""].filter(Boolean);
  if (carbParts.length) nutritionOutcome += ` · 🍝 ${carbParts.join(" · ")}`;
  rows.push(
    comboRowHtml("nutrition", {
      icon: "🥗",
      label: "Food",
      outcomeText: nutritionOutcome,
      value: s.nutrition,
      previewValue: preview.nutrition,
      cap: 100,
      hours: a.nutrition,
      maxHours: ACT_MAX.nutrition,
      markerHours: BAL.skillDecayThresholdHours,
      barClass: "nutrition",
      // 🍝 Carb-loaded hours along the top: today's, and tomorrow's from this plan.
      xpStrip: carbStripHtml(carbToday, carbTomorrow),
    })
  );
  rows.push(
    comboRowHtml("sleep", {
      icon: "🌙",
      label: "Sleep",
      // Nothing training: the multiplier has nothing to boost, so say so.
      outcomeText: `Rest ${fmt(s.rest)}/100 · ${trainableSkills().some((k) => (a.skills[k] || 0) > 0) ? `×${restTrainingMultiplier(s.rest, a.sleep).toFixed(1)} training` : "nothing training"}${fridgeInUse() ? ` · ${fridgeText(a.work || 0, proDutyHours())}` : ""}`,
      value: s.rest,
      previewValue: preview.rest,
      cap: 100,
      hours: a.sleep,
      maxHours: ACT_MAX.sleep,
      markerHours: sleepMin(),
      barClass: "rest",
      // 🥤 A pro's fridge along the top (tomorrow's: restocked by an hour past Pro Duties).
      xpStrip: fridgeInUse() ? fridgeStripHtml(a.work || 0, proDutyHours()) : "",
    })
  );
  // Calm moves from more than just Relax hours — Sleep (7h+) adds a
  // bonus on its own, and low Rest bleeds it down. Without this, Calm
  // can visibly rise (or fall) with hours that look "not enough" on this
  // row alone. Only room for one note before the row overflows, so show
  // whichever is the bigger factor today, and drop "match" to make space.
  const sleepBonus = preview.sleepBonus;
  const composureRestDrag = preview.composurePenaltyFromRest > 1 ? preview.composurePenaltyFromRest : 0;
  let composureNote = "";
  if (sleepBonus > 0 || composureRestDrag > 0) {
    composureNote = sleepBonus >= composureRestDrag ? ` · Sleep +${sleepBonus}` : ` · Rest −${fmt1(composureRestDrag)}`;
  }
  const bank = calmBank();
  // Past 100, Calm "becomes" Chill — the row shows the reserve instead of
  // a full 100/100.
  const calmText = bank >= 0.5 ? `😎 Chill +${fmt(bank)}` : `Calm ${fmt(Math.min(100, s.composure))}/100`;
  // The match multiplier only shows once it actually bites.
  const matchMult = composureMatchMultiplier(s.composure);
  const matchText = matchMult < 1 ? ` · match ×${matchMult}` : "";
  rows.push(
    comboRowHtml("relax", {
      icon: "🎮",
      label: "Relax",
      outcomeText: `${calmText}${matchText}${composureNote}`,
      value: Math.min(100, s.composure),
      previewValue: Math.min(100, preview.composure),
      bank,
      bankPreview: calmBank(preview.composure),
      cap: 100,
      hours: a.relax,
      maxHours: ACT_MAX.relax,
      markerHours: relaxMin(),
      barClass: "composure",
    })
  );
  // 👪 Support: pink = a good day, grey = a bad day; the hatched end is the
  // pressure floor this match can't get below.
  if (supportActive()) {
    const floor = supportFloor(), max = 100 - floor;
    const good = supportGood(), after = Math.min(max, ((state.support && state.support.good) || 50) + supportBonus() + (a.support || 0) * BAL.supportPerHour);
    rows.push(
      comboRowHtml("support", {
        icon: "👪",
        label: "Support",
        outcomeText: `${fmt(good)}%`,
        value: good,
        previewValue: after,
        cap: max,
        scaleMax: 100,
        hours: a.support || 0,
        maxHours: supportMaxHours(),
        markerHours: 0,
        barClass: "support",
      })
    );
  }

  $("plannerRows").innerHTML = rows.join("");
}

// A finished course's slider is locked, so its hours go back to the pool.
function freeFinishedCourse() {
  const cev = courseEvent(), a = state.allocation;
  if (cev && evCurrent(cev) == null) a[EVENTS[cev].courseAct] = 0;
}
// The season's over: skill hours start from 0 for the off-season's plan.
function clearSkillHours() {
  Object.keys(state.allocation.skills).forEach((k) => (state.allocation.skills[k] = 0));
}

function renderPlanner() {
  freeFinishedCourse();
  renderPlannerRows();
  const cap = todayHours();
  const left = cap - totalAssigned();
  const hoursLeftEl = $("hoursLeft");
  hoursLeftEl.textContent = left;
  hoursLeftEl.classList.toggle("over", left < 0);
  hoursLeftEl.classList.toggle("unassigned", left > 0);
  // The "why" (Nutrition) lives on Nutrition's own row now — this just
  // states the number so the header stays one line.
  const capNoteEl = $("hoursCapNote");
  if (capNoteEl) capNoteEl.textContent = cap !== BAL.dailyHoursCeiling ? ` of ${cap}h` : "";
  // Over-allocated (the cap can shrink overnight via Nutrition after hours
  // were already set against yesterday's higher cap) — block ending the day
  // until it's brought back down to the new, smaller budget.
  const blocker = endDayBlocker();
  const endDayBtn = $("endDayBtn");
  endDayBtn.disabled = !!blocker;
  endDayBtn.title = blocker || "";
  const hint = $("endDayHint");
  if (hint) hint.textContent = blocker || "";
  const endWeekBtn = $("endWeekBtn");
  if (endWeekBtn) {
    const days = daysLeftInWeek();
    const toMatch = (state.seasonPhase === "regular" || state.seasonPhase === "playoffs") && !byeWeek();
    endWeekBtn.disabled = !!blocker;
    endWeekBtn.innerHTML = `${toMatch ? "To Match" : "End Week"} ▶▶ <span class="end-week-days">${days}d</span>`;
    endWeekBtn.title = toMatch
      ? `Repeat today's plan for ${days} day${days === 1 ? "" : "s"}, through the next match`
      : `Repeat today's plan for ${days} day${days === 1 ? "" : "s"}, to the end of the week`;
  }
}

// Adds a line to the saved log and shows it.
function logEvent(html, cls = "") {
  state.logEntries.push({ html, cls });
  appendLog(html, cls);
}
function appendLog(html, cls) {
  const entry = document.createElement("div");
  entry.className = `log-entry ${cls || ""}`.trim();
  entry.innerHTML = html;
  $("log").appendChild(entry);
}

function renderFullLog() {
  $("log").innerHTML = "";
  state.logEntries.slice(-200).forEach((e) => appendLog(e.html, e.cls));
}

let saveToastTimer = null;
function showSaveToast(saved) {
  const toast = $("saveToast");
  if (!toast) return;
  toast.textContent = saved ? "✓ Progress saved to this device" : "⚠️ Could not save — progress may be lost";
  toast.classList.toggle("toast-warn", !saved);
  toast.classList.remove("hidden");
  toast.classList.add("show");
  clearTimeout(saveToastTimer);
  saveToastTimer = setTimeout(() => {
    toast.classList.remove("show");
  }, saved ? 1800 : 4000);
}

/* ---------------------------------------------------------------------- */
/* Modal helpers                                                          */
/* ---------------------------------------------------------------------- */
// A title row pinned to the top of the scrolling sheet, with its own ✕
// (pass { ownClose: true } to openModal). extraHtml sits between the two —
// it and the ✕ never shrink; the title truncates first.
function stickyHeadHtml(title, extraHtml = "") {
  return `
    <div class="modal-sticky-head">
      <h2>${title}</h2>
      ${extraHtml}
      <button class="modal-close modal-close-inline" data-modal-close aria-label="Close">✕</button>
    </div>`;
}

// onDismiss runs once if this pop-up is closed (✕, tapping outside, or
// closeModal) rather than replaced by another pop-up.
let modalDismissHook = null;
// Page navigation: pages (Leagues, Match History, a rival, Staff…) passed
// as `page: { key, reopen }`. Opening a page from another page remembers
// the one underneath (and how far it was scrolled); closing goes back one
// step instead of all the way out. Re-rendering the same page (a tab
// switch, a purchase) replaces it rather than stacking. Anything that isn't
// a page (match result, splash, menu) starts the stack afresh.
let navStack = [];
let currentPage = null;
let navigatingBack = false;
function openModal(html, { ownClose = false, keepScroll = false, onDismiss = null, page = null } = {}) {
  const wasOpen = !$("modalOverlay").classList.contains("hidden");
  if (page) {
    if (wasOpen && currentPage && currentPage.key !== page.key && !navigatingBack) {
      // Also remember inner scroll boxes (the league table scrolls on its own).
      const inner = [...$("modalBody").querySelectorAll(".league-table")].map((el) => el.scrollTop);
      navStack.push({ ...currentPage, scroll: $("modal").scrollTop, inner });
    }
    currentPage = page;
  } else {
    navStack = [];
    currentPage = null;
  }
  modalDismissHook = onDismiss;
  $("modalBody").innerHTML = html;
  // Modals with their own sticky header carry their own ✕; hide the
  // floating one, which scrolls away with the content.
  $("modal").classList.toggle("modal-own-close", ownClose);
  $("modalOverlay").classList.remove("hidden");
  // The sheet is reused for every pop-up, so it remembers how far the last
  // one was scrolled — start each new one at the top. Must happen after it
  // is shown: browsers ignore scrolling an element that's display:none. A
  // pop-up redrawing itself in place (the Shop after a purchase) keeps its
  // position.
  if (!keepScroll) $("modal").scrollTop = 0;
  const inlineClose = $("modalBody").querySelector("[data-modal-close]");
  if (inlineClose) inlineClose.addEventListener("click", userCloseModal);
}
function closeModal() {
  $("modalOverlay").classList.add("hidden");
  navStack = [];
  currentPage = null;
  const hook = modalDismissHook;
  modalDismissHook = null;
  if (hook) hook();
}
// ✕ and tapping outside: back one page if there is one, else close.
function userCloseModal() {
  if (navStack.length) navBack();
  else closeModal();
}
function navBack() {
  const prev = navStack.pop();
  if (!prev) return closeModal();
  navigatingBack = true;
  try {
    prev.reopen();
  } finally {
    navigatingBack = false;
  }
  $("modal").scrollTop = prev.scroll || 0;
  [...$("modalBody").querySelectorAll(".league-table")].forEach((el, i) => (el.scrollTop = (prev.inner || [])[i] || 0));
}
$("modalClose").addEventListener("click", userCloseModal);
$("modalOverlay").addEventListener("click", (e) => {
  if (e.target.id === "modalOverlay") userCloseModal();
});

/* ---------------------------------------------------------------------- */
/* Match modal                                                            */
/* ---------------------------------------------------------------------- */
// Match result: what the performance score was actually made of — the raw
// value of each input, its weight, and the points it contributed. The Skill
// row's sub-rows show where its value came from.
function performanceTableHtml(b) {
  const one = (n) => (Math.round(n * 10) / 10).toFixed(1);
  const pct = (w) => `${Math.round(w * 100)}%`;
  const raw = b.raw;
  const sub = (label, value) => `<tr class="perf-sub"><td>${label}</td><td>${value}</td><td></td><td></td></tr>`;
  const row = (label, value, w, points) =>
    `<tr class="perf-main"><td>${label}</td><td>${value}</td><td>${pct(w)}</td><td>${one(points)}</td></tr>`;
  let skillDetail = "";
  if (raw) {
    skillDetail = raw.skills
      .map((sk) => {
        const m = skillMeta(sk.key);
        return sub(`${m.icon} ${m.name}`, fmt(sk.value));
      })
      .join("");
    if (raw.skills.length > 1) skillDetail += sub("Average", one(raw.skillAvg));
    if (b.composureMult < 1) skillDetail += sub(`😰 Low Calm (under ${BAL.composureMatchMid})`, `×${b.composureMult.toFixed(2)}`).replace("perf-sub", "perf-sub perf-warn");
  }
  const subtotal = b.weighted.skill + b.weighted.phys + b.weighted.composure + b.weighted.rest + (b.weighted.quiz || 0) + (b.weighted.gen || 0);
  const W = b.weights || PERF_WEIGHTS;
  const techRow =
    b.techniquePenaltyMult < 1
      ? `<tr class="perf-main perf-warn"><td>📘 Unmastered techniques</td><td>×${b.techniquePenaltyMult.toFixed(2)}</td><td></td><td>−${one(subtotal * (1 - b.techniquePenaltyMult))}</td></tr>`
      : "";
  const movesRow = b.movesBonus ? `<tr class="perf-main"><td>✨ Signature moves</td><td></td><td></td><td>+${one(b.movesBonus)}</td></tr>` : "";
  return `
    <table class="perf-table">
      <thead><tr><th>Performance</th><th>Value</th><th>Weight</th><th>Points</th></tr></thead>
      <tbody>
        ${row("🧠 Skill", raw ? one(raw.skillComponent) : "", W.skill, b.weighted.skill)}
        ${skillDetail}
        ${row("🏃 Health", raw ? fmt(raw.phys) : "", W.phys, b.weighted.phys)}
        ${row("🎮 Calm", raw ? fmt(raw.composure) : "", W.composure, b.weighted.composure)}
        ${row("🌙 Rest", raw ? fmt(raw.rest) : "", W.rest, b.weighted.rest)}
        ${b.weighted.quiz != null ? row(`📘 Knowledge check${raw && raw.quizAcc != null ? ` (${Math.round(raw.quizAcc * 100)}% right)` : " (not taken: a guess)"}`, raw ? fmt(raw.quiz) : "", W.quiz, b.weighted.quiz) : ""}
        ${b.weighted.gen != null ? row(`💡 General question${raw && raw.genRight != null ? (raw.genRight ? " (right)" : " (wrong)") : " (not taken: a guess)"}`, raw ? fmt(raw.gen) : "", W.gen, b.weighted.gen) : ""}
        ${techRow}
        ${movesRow}
      </tbody>
      <tfoot><tr><td>Total</td><td></td><td></td><td>${one(b.score)}<span class="perf-of">/100</span></td></tr></tfoot>
    </table>
    <div class="match-sub perf-note">Values are out of 100; points = value × weight. Skill is ${raw && raw.skills.length > 3 ? "all 7 skills" : raw && raw.skills.length && isTopSkill(raw.skills[0].key) ? `all ${raw.skills.length} skills` : "this round's focus skills"}, averaged${raw && (raw.skills.length > 3 || (raw.skills.length && isTopSkill(raw.skills[0].key))) ? "; the week's focus skills count again in the focus-skill edge" : ""}.</div>`;
}

// Match result screen, top to bottom: what changed (Result), why (You vs
// Opponent, every row meaning the same thing in both columns), then two
// collapsed explanations (your performance breakdown; luck and win chance).
const signedNum = (n) => (n === 0 ? "±0" : n < 0 ? `−${Math.abs(n)}` : `+${n}`);
const deltaClass = (n) => (n > 0 ? "wk-up" : n < 0 ? "wk-down" : "");

function gapLabel(gap) {
  if (gap === 0) return "Level";
  return `${Math.abs(gap)} ${gap > 0 ? "ahead" : "behind"}`;
}

// A Triangle Series game's result: the group table so far, then what's next
// (or how the final went).
function triResultHtml(result) {
  const t = result.tri, E = EVENTS[result.eventId];
  const xpRows = (result.xp && result.xp.earned ? result.xp.skills : []).map((x) => `<tr><td>${skillMeta(x.key).icon} ${skillMeta(x.key).name} XP</td><td>${fmt(x.before)}</td><td>${fmt(x.after)}</td><td class="wk-up">+${fmt(x.after - x.before)}</td></tr>`).join("");
  const table = `<table class="perf-table result-table">
      <thead><tr><th>${E.icon} Group</th><th>Won</th><th>Lost</th></tr></thead>
      <tbody>${t.table.map((r) => `<tr class="${r.you ? "standings-you" : ""}"><td>${r.you ? "You" : escapeHtml(r.name)}</td><td>${r.w}</td><td>${r.l}</td></tr>`).join("")}</tbody>
    </table>`;
  const three = t.three ? `<table class="perf-table result-table">
      <thead><tr><th>🔺 Three-way final</th><th>Place</th></tr></thead>
      <tbody>${t.three.places.map((n, i) => `<tr class="${n === "You" ? "standings-you" : ""}"><td>${escapeHtml(n)}</td><td>${["🥇 1st", "2nd", "3rd"][i]}</td></tr>`).join("")}</tbody>
    </table>
    <div class="match-sub perf-note">Head to head above is you against ${escapeHtml(result.h2hName || "")}, the stronger of the two on the day.</div>` : "";
  let note;
  if (t.stage === "group") note = t.next ? `Group games done. ${t.next}.` : `Next: game 2 against ${evRivals(result.eventId)[1].name}.`;
  else if (t.won) note = `🏆 <b>You've won the ${E.name}!</b> 💰 <b>+$${fmt(t.prize)}</b> prize.${t.sweep ? " 🧹 <b>Clean sweep</b> — every game won, a trophy!" : ""}${t.lastStanding ? " 🔺 <b>Last One Standing</b> — you won a three-way final, a trophy of its own!" : ""}`;
  else note = `${t.three && t.three.winner ? `${escapeHtml(t.three.winner)} takes` : `${escapeHtml(result.opponentName)} takes`} the ${E.name} this year.${t.three ? " In a three-way final you have to beat both." : ""}`;
  return `${table}${three}${xpRows ? `<table class="perf-table result-table"><tbody>${xpRows}</tbody></table>` : ""}
    <div class="match-sub perf-note">An exhibition — no rating or record at stake. ${note}</div>`;
}
function matchResultTableHtml(result) {
  const bonus = result.championBonus || { cash: 0, rating: 0 };
  const ratingAfter = result.ratingAfter != null ? result.ratingAfter : state.rank;
  const cashAfter = result.cashBefore + result.cashReward + bonus.cash;
  const rec = result.recordBefore;
  const d0 = rec.draws || 0;
  const recAfter = { wins: rec.wins + (result.win ? 1 : 0), draws: d0 + (result.draw ? 1 : 0), losses: rec.losses + (result.win || result.draw ? 0 : 1) };
  const recText = (r) => wdl(r.wins, r.draws, r.losses);
  if (result.exhibition && result.ko) return koResultHtml(result);
  if (result.exhibition && result.tri) return triResultHtml(result);
  if (result.exhibition && result.series) {
    const sr = result.series;
    const xpRows = (result.xp && result.xp.earned ? result.xp.skills : []).map((x) => `<tr><td>${skillMeta(x.key).icon} ${skillMeta(x.key).name} XP</td><td>${fmt(x.before)}</td><td>${fmt(x.after)}</td><td class="wk-up">+${fmt(x.after - x.before)}</td></tr>`).join("");
    const verdict = sr.won ? "🏆 you've won it" : sr.lost ? `${result.opponentName} keeps it` : sr.decided === "won" ? "already yours" : sr.decided === "lost" ? `already ${result.opponentName}'s` : `first to ${sr.need}`;
    const tail = sr.sweep ? " 🧹 <b>Clean sweep</b> — a new trophy!" : sr.last ? ` Final score ${sr.after.you}–${sr.after.opp}.` : ` All ${PY_GAMES} games are played.`;
    return `
    <table class="perf-table result-table">
      <thead><tr><th>Your Result</th><th>Before</th><th>After</th><th>Change</th></tr></thead>
      <tbody><tr><td>${EVENTS[result.eventId || "py"].icon} Series</td><td>${sr.before.you}–${sr.before.opp}</td><td>${sr.after.you}–${sr.after.opp}</td><td class="${result.win ? "wk-up" : "wk-down"}">${result.win ? "W" : "L"}</td></tr>${xpRows}</tbody>
    </table>
    <div class="match-sub perf-note">An exhibition — no rating or record at stake. Series: ${verdict}.${tail}${sr.prize ? ` 💰 <b>+$${fmt(sr.prize)}</b> prize and a 🏆 trophy.` : ""}${sr.move ? " ✨ New signature move: <b>Python in Excel</b> — +2 on every focus skill in the edge and 30s off your finish, in every league match from now on." : ""}</div>`;
  }
  const row = (label, before, after, change, cls) =>
    `<tr><td>${label}</td><td>${before}</td><td>${after}</td><td class="${cls}">${change}</td></tr>`;
  const rows = [row("🏆 Rating", fmt(result.rankBefore), fmt(ratingAfter), signedNum(ratingAfter - result.rankBefore), deltaClass(ratingAfter - result.rankBefore))];
  if (typeof result.positionAfter === "number") {
    const moved = result.positionBefore - result.positionAfter; // + = climbed
    rows.push(row("📊 Table", `#${result.positionBefore}`, `#${result.positionAfter}`, moved === 0 ? "–" : `${moved > 0 ? "↑" : "↓"}${Math.abs(moved)}`, deltaClass(moved)));
  }
  const cashDelta = cashAfter - result.cashBefore;
  rows.push(row("💰 Cash", fmtMoney(result.cashBefore), fmtMoney(cashAfter), `+${fmtMoney(cashDelta)}`, "wk-up"));
  // Results saved before v4.48.2 carried the all-time record.
  rows.push(row(result.recordScope === "season" ? "📋 Season record" : "📋 Record", recText(rec), recText(recAfter), result.win ? "W" : result.draw ? "D" : "L", result.win ? "wk-up" : result.draw ? "" : "wk-down"));
  // Experience each focus skill earned (results from before v4.75 have none).
  const xp = result.xp;
  if (xp && xp.earned) xp.skills.forEach((x) => rows.push(row(`${skillMeta(x.key).icon} ${skillMeta(x.key).name} XP`, fmt(x.before), fmt(x.after), x.after > x.before ? `+${fmt(x.after - x.before)}` : x.before >= BAL.xpMax ? "max" : x.notSpec ? "+0 · not ⭐" : "max", x.after > x.before ? "wk-up" : "")));

  return `
    <table class="perf-table result-table">
      <thead><tr><th>Your Result</th><th>Before</th><th>After</th><th>Change</th></tr></thead>
      <tbody>${rows.join("")}</tbody>
    </table>`;
}

// Collapsed "How were rating and cash worked out?": the two sums behind the
// Your Result table's Rating and Cash changes.
function ratingCashExplainerHtml(result) {
  const bonus = result.championBonus || { cash: 0, rating: 0 };
  const row = (label, value, cls = "") => `<tr class="${cls}"><td>${label}</td><td>${value}</td></tr>`;
  const raw = result.ratingChangeRaw;
  // Rating moves on the rating gap alone, not the match odds (older results:
  // on the match odds).
  const p = result.ratingProb != null ? result.ratingProb : result.winProb;
  const byRating = result.model === "skills" ? " by rating" : "";
  const ratingRows = [
    result.win
      ? row(`Win: ${BAL.ratingK} × your ${100 - p}% chance to lose${byRating}`, signedNum(raw))
      : result.draw
      ? row(`Draw: ${BAL.ratingK} × (50% − your ${p}% chance to win${byRating})`, signedNum(raw))
      : row(`Loss: ${BAL.ratingK} × your ${p}% chance to win${byRating}`, signedNum(raw)),
  ];
  if (result.ratingChange !== raw) {
    ratingRows.push(row(`🧑‍💼 Team Manager (−${Math.round((1 - result.rankLossMult) * 100)}% on losses)`, signedNum(result.ratingChange - raw), "perf-sub"));
  }
  if (bonus.rating) ratingRows.push(row("👑 Champion bonus", signedNum(bonus.rating), "perf-sub"));
  const ratingTotal = (result.ratingAfter != null ? result.ratingAfter : state.rank) - result.rankBefore;

  // Results saved before v4.46.0 were paid on the old formula.
  const pf = result.prizeFormula || { base: 150, div: 10, loss: 40 };
  const fullPrize = pf.base + result.rankAfterMatch / pf.div;
  const basePrize = result.win ? fullPrize : result.draw ? fullPrize / 2 : pf.loss;
  const cashRows = [
    result.win
      ? row(`Win: $${pf.base} + your new rating (${fmt(result.rankAfterMatch)}) ÷ ${pf.div}`, `+${fmtMoney(Math.round(basePrize))}`)
      : result.draw
      ? row(`Draw: half of $${pf.base} + your new rating (${fmt(result.rankAfterMatch)}) ÷ ${pf.div}`, `+${fmtMoney(Math.round(basePrize))}`)
      : row(pf.loss ? "Loss: flat prize" : "Loss: no prize money", `+${fmtMoney(pf.loss)}`),
  ];
  if (result.cashBonusMult > 1) { // older results: the manager used to add prize money
    cashRows.push(row(`🧑‍💼 Team Manager (+${Math.round((result.cashBonusMult - 1) * 100)}% prize money)`, `+${fmtMoney(result.cashReward - Math.round(basePrize))}`, "perf-sub"));
  }
  if (bonus.cash) cashRows.push(row("👑 Champion bonus", `+${fmtMoney(bonus.cash)}`, "perf-sub"));
  const cashTotal = result.cashReward + bonus.cash;

  return `
    <table class="perf-table calc-table">
      <thead><tr><th>🏆 Rating</th><th></th></tr></thead>
      <tbody>${ratingRows.join("")}</tbody>
      <tfoot><tr><td>Rating change</td><td>${signedNum(ratingTotal)}</td></tr></tfoot>
    </table>
    <div class="match-sub perf-note">A win is worth up to ${BAL.ratingK} points and a loss costs up to ${BAL.ratingK}. The less likely the result, the bigger the change — beating a favourite earns a lot, beating an underdog very little.</div>
    <table class="perf-table calc-table">
      <thead><tr><th>💰 Cash</th><th></th></tr></thead>
      <tbody>${cashRows.join("")}</tbody>
      <tfoot><tr><td>Prize money</td><td>+${fmtMoney(cashTotal)}</td></tr></tfoot>
    </table>
    <div class="match-sub perf-note">Your cash "Before" already includes today's pay and living costs, so the change is just this match's prize.</div>`;
}

// Under Performance: its two parts in points, adding up to it — your
// answers (📘 Knowledge mode) and everything else.
function knowledgeRows(result, row) {
  const k = result.knowledge;
  if (!k) return "";
  const r1 = (x) => Math.round(x * 10) / 10;
  const parts = (perf, know) => {
    const kp = r1((k.share / 100) * know);
    return [kp, typeof perf === "number" ? r1(r1(perf) - kp) : null];
  };
  const [yk, yr] = parts(result.sides.you.perfScore, k.you);
  const [ok, or] = parts(result.sides.opp.perfScore, k.opp);
  return row("📘 Knowledge", fmt1(yk), fmt1(ok), "perf-sub") +
    row("🧠 Skill &amp; condition", fmt1(yr), or == null ? "–" : fmt1(or), "perf-sub");
}
// Head to Head's focus-skill row, laid out like Performance: each side's
// focus-skill average → the edge it earns (only the side ahead gets one).
function focusEdgeRow(result, row) {
  const y = result.sides.you, o = result.sides.opp, f = result.focus;
  const cell = (avg, edge) => (avg != null ? `${fmt1(avg)} → ${signedNum(edge || 0)}` : edge ? signedNum(edge) : "–");
  const star = (on) => (on ? " ⭐" : "");
  // One line per focus skill under it, like the performance table's skills.
  // A skill plus what its course parts add ("72 + 5.5 📚"): the average above.
  const plus = (n, course) => (n ? ` + ${Number.isInteger(n) ? n : fmt1(n)}${course ? " 📚" : ""}` : "");
  const lines = f && f.skills
    ? f.skills.map((x) => row(`${skillMeta(x.key).icon} ${skillMeta(x.key).name}`, `${x.you}${plus(x.youMoves, x.course)}${star(x.youSpec)}`, x.opp != null ? `${x.opp}${plus(x.oppMoves)}${star(x.oppSpec)}` : "", "perf-sub")).join("")
    : "";
  const icons = f && !f.skills ? ` <span class="h2h-icons">${f.keys.map((k) => skillMeta(k).icon).join("")}</span>` : "";
  const scout = f && f.scout ? row("🔍 Scouted (bye week)", `+${f.scout}`, "", "perf-sub") : "";
  return row(`🎯 Focus skills${icons}`, cell(f && f.you, y.edge), cell(f && f.opp, o.edge)) + lines + scout;
}

function headToHeadHtml(result) {
  const y = result.sides.you;
  const o = result.sides.opp;
  // Skills model: rating sits with the table place as context (not added
  // in), and performance counts in full points rather than ± around 70.
  const skills = result.model === "skills";
  const perfPts = (n) => (skills ? fmt(n) : signedNum(n));
  const row = (label, a, b, cls = "") => `<tr class="${cls}"><td>${label}</td><td>${a}</td><td>${b}</td></tr>`;
  return `
    <table class="perf-table h2h-table">
      <thead><tr><th>Head to Head</th><th>You</th><th class="h2h-opp">${result.h2hName || result.opponentName || "Opponent"}</th></tr></thead>
      <tbody>
        ${result.h2hTable ? row(result.h2hTable.label, `#${result.h2hTable.you}`, `#${result.h2hTable.opp}`, "h2h-context") : ""}
        ${row("🏆 Rating", y.rating, o.rating, skills ? "h2h-context" : "")}
        ${row("📈 Performance", `${y.perfScore.toFixed(1)} → ${perfPts(y.perfAdj)}`, `${typeof o.perfScore === "number" ? o.perfScore.toFixed(1) : o.perfScore} → ${perfPts(o.perfAdj)}`)}
        ${knowledgeRows(result, row)}
        ${y.edge != null ? focusEdgeRow(result, row) : ""}
        ${result.support
          // With Support, Luck is the random draw plus Support, like Performance's parts.
          ? row("🎲 Luck on the day", signedNum(y.luck + result.support.delta), signedNum(o.luck)) +
            row("🔀 Random draw", signedNum(y.luck), signedNum(o.luck), "perf-sub") +
            row(`👪 Support · ${result.support.good ? "good" : "bad"} day`, signedNum(result.support.delta), "–", "perf-sub")
          : row("🎲 Luck on the day", signedNum(y.luck), signedNum(o.luck))}
      </tbody>
      <tfoot>${row("Match-day rating", y.final, o.final)}</tfoot>
    </table>${finishTimeHtml(result)}`;
}

// Both finish times and the XP behind them, and whether they decided it.
function finishTimeHtml(result) {
  const f = result.finish;
  if (!f) return "";
  const row = (label, a, b, cls = "") => `<tr class="${cls}"><td>${label}</td><td>${a}</td><td>${b}</td></tr>`;
  const youFaster = f.you < f.opp;
  const note = result.decidedOnTime
    ? `Level scores — a dead heat, so the faster finish ${result.win ? "won it for you" : "won it for them"} (${fmtClock(Math.abs(f.opp - f.you))} ${youFaster ? "quicker" : "slower"}).`
    : "Finish time only settles a dead heat (level scores).";
  return `
    <table class="perf-table h2h-table finish-table${result.decidedOnTime ? " finish-decided" : ""}">
      <tbody>
        ${row("⏱ Finish time", fmtClock(f.you), fmtClock(f.opp), result.decidedOnTime ? "finish-row" : "")}
        ${row("🎓 Experience", fmt(f.youXp), fmt(f.oppXp), "perf-sub")}
      </tbody>
    </table>
    <div class="match-sub perf-note">${note}</div>`;
}

function luckExplainerHtml(result) {
  // Results from before rivals had skills compared against their rating.
  const theirs = result.opponentMatchRating != null ? result.opponentMatchRating : result.opponentRating;
  const gap = result.matchRating - theirs; // + = you're ahead, before luck
  const scale = result.luckScale || BAL.luckScale;
  // Older results: league draws (within 30) had a draw column.
  const withDraws = !result.finish && result.drawProb != null && result.drawProb > 0;
  const sig = (x) => 1 / (1 + Math.exp(-x));
  const s = (result.luckScale || BAL.matchLuckScale) / Math.LN10;
  const xpLead = result.finish ? result.finish.youXp - result.finish.oppXp : 0;
  const chanceFor = (g) => {
    if (result.finish) return { w: oddsPct(outcomeOdds(g, { xpLead }).win), d: 0 };
    if (result.drawProb != null) {
      const win = sig((g - 30) / s), loss = 1 - sig((g + 30) / s), draw = 1 - win - loss;
      return withDraws ? { w: Math.round(win * 100), d: Math.round(draw * 100) } : { w: Math.round((win + draw / 2) * 100), d: 0 };
    }
    return { w: Math.round(100 / (1 + Math.pow(10, -g / scale))), d: 0 };
  };
  const ladderGaps = result.model === "skills" ? [-200, -100, -50, 0, 50, 100, 200] : [-300, -200, -100, 0, 100, 200, 300];
  const rows = ladderGaps.filter((g) => g !== gap).map((g) => ({ gap: g, ...chanceFor(g), you: false }));
  rows.push({ gap, w: result.winProb, d: result.drawProb || 0, you: true });
  rows.sort((x, y) => x.gap - y.gap || (x.you ? 1 : -1));
  const ladder = rows
    .map((r) => `<tr class="${r.you ? "ladder-you" : "perf-sub"}"><td>${r.you ? `👉 You: ${gapLabel(r.gap)}` : gapLabel(r.gap)}</td><td>${r.w}%</td>${withDraws ? `<td>${r.d}%</td>` : ""}</tr>`)
    .join("");
  const tail = result.finish
    ? ` If the two totals end up level it's a dead heat, settled by the faster finish — and experience makes you faster (your focus skills averaged ${fmt(result.finish.youXp)} XP, theirs ${fmt(result.finish.oppXp)}). The ladder counts that in.`
    : result.drawProb != null ? " Finishing within 30 of each other was a draw in the league; in the playoffs it went to the better focus skills." : "";
  return `
    <div class="match-sub perf-note">Both sides get random luck every match, and the highest match-day rating wins. Luck is usually a small nudge; now and then the underdog has an inspired day and sneaks it.</div>
    <div class="match-sub perf-note">So your win chance comes down to the gap before luck: ${result.model === "skills" ? `your performance + edge (${result.matchRating}) against theirs (${theirs}) — rating isn't part of it` : result.opponentMatchRating != null ? `your rating + performance + edge (${result.matchRating}) against theirs (${theirs})` : `your rating + performance (${result.matchRating}) against their rating (${result.opponentRating})`} — <b>${gapLabel(gap)}</b> this time. The bigger the gap, the more luck the underdog needs, but upsets always stay possible.${tail}</div>
    <table class="perf-table win-ladder">
      <thead><tr><th>${result.model === "skills" ? "Match-day gap" : "Rating gap"}</th><th>Win</th>${withDraws ? "<th>Draw</th>" : ""}</tr></thead>
      <tbody>${ladder}</tbody>
    </table>`;
}

// Straight after a match: who's next, laid out like Head to Head. Nothing
// when the season has no next match (out, champion, or regular season over
// without the playoffs) — the phase screen that follows covers that.
function nextMatchPreviewHtml() {
  const info = getNextMatchInfo();
  if ((info.kind !== "fixture" && info.kind !== "playoff") || info.opponentRivalId == null) return "";
  const tier = info.kind === "playoff" ? state.playoff.tier : state.leagueTier;
  const pos = currentTablePositions(tier);
  const youPos = pos.get(HISTORY_PLAYER_ID), oppPos = pos.get(info.opponentRivalId);
  const what = info.kind === "playoff" ? PLAYOFF_ROUND_NAMES[state.playoff.stage] : `Round ${state.roundIndex + 1}/${roundsFor(state.leagueTier)}`;
  const when = info.daysUntil <= 0 ? "today" : daysUntilPhrase(info.daysUntil);
  const row = (label, a, b) => `<tr><td>${label}</td><td>${a}</td><td>${b}</td></tr>`;
  // One row per focus skill, you against them, then the edge they add up to.
  const mu = matchup({ rivalId: info.opponentRivalId });
  const r = mu.rival;
  const star = (on) => (on ? " ⭐" : "");
  const focusRows = state.activeSkills
    .map((k) => row(`${skillMeta(k).icon} ${skillMeta(k).name}`, `${fmt(state.stats.skills[k])}${star(isSpecialisation(k))}`, r ? `${fmt(rivalSkill(r, k))}${star((r.specs || []).includes(k))}` : "?"))
    .join("");
  const edgeRow = r ? row("🎯 Focus-skill edge", mu.yourEdge >= 0.5 ? signedNum(Math.round(mu.yourEdge)) : "–", mu.oppEdge >= 0.5 ? signedNum(Math.round(mu.oppEdge)) : "–") : "";
  // Experience (focus average) and the finish time it points to.
  const timeRows = r ? row("🎓 Experience", fmt(mu.youXp), fmt(mu.oppXp)) + row("⏱ Expected finish", `~${fmtClock(expectedFinish(mu.youXp, mu.youBonus))}`, `~${fmtClock(expectedFinish(mu.oppXp, mu.oppBonus))}`) : "";
  return `
    <div class="next-match">
      <div class="next-match-title">⏭️ Next: ${what} · ${when}</div>
      <table class="perf-table h2h-table next-match-table">
        <thead><tr><th>Next Match</th><th>You</th><th class="h2h-opp">${info.opponentName}</th></tr></thead>
        <tbody>
          ${youPos && oppPos ? row(info.kind === "playoff" ? "📊 Final table" : "📊 Table", `#${youPos}`, `#${oppPos}`) : ""}
          ${row("🏆 Rating", fmt(state.rank), fmt(info.opponentRating))}
        </tbody>
      </table>
      <table class="perf-table h2h-table next-match-table next-match-focus">
        <thead><tr><th>This week's focus</th><th>You</th><th class="h2h-opp">${info.opponentName}</th></tr></thead>
        <tbody>${focusRows}${edgeRow}${timeRows}</tbody>
      </table>
      <div class="match-sub perf-note">At today's form you have a <b>${info.winPct}%</b> win chance. ${r ? `About ${Math.round(mu.deadHeatProb * 100)}% of the time it's a dead heat (level scores), settled on finish time — you're the faster finisher ${Math.round(fasterChance(mu.youXp - mu.oppXp, mu.youBonus - mu.oppBonus) * 100)}% of the time.` : ""}</div>
      <div class="match-sub perf-note">🎓 ${xpEarnsHere(tier) ? `${xpMatchNote(info.kind === "playoff")}, win or lose.` : `Experience is earned from League ${BAL.xpFromTier} up.`}</div>
    </div>`;
}

// onContinue replaces what the Continue button does (✕ still just closes);
// onDone runs however the result is closed — used to chain the next screen.
// showNext: a result just played (not a replay) also previews the next match.
// Layout: VICTORY / DEFEAT by N · round, the win chance, Head to Head, your
// result, the next match, Continue — then the explanations for anyone who
// scrolls on.
/* ---------------------------------------------------------------------- */
/* 🎉 Celebrations: a little motion for wins (off with Reduce Motion)      */
/* ---------------------------------------------------------------------- */
function reducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (e) {
    return false;
  }
}
// A burst of confetti over the screen, gone in a second or so; a tap ends
// it at once. big: a title or a promotion. colors: e.g. all gold.
function celebrate({ big = false, colors = null } = {}) {
  if (reducedMotion() || !document.body) return;
  const W = innerWidth, H = innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement("canvas");
  c.className = "confetti";
  c.width = W * dpr;
  c.height = H * dpr;
  document.body.appendChild(c);
  const ctx = c.getContext("2d");
  if (!ctx) return c.remove();
  ctx.scale(dpr, dpr);
  const cols = colors || ["#34d0a0", "#ffd166", "#4ea1ff", "#ff7ab6", "#b892ff", "#ff9f43"];
  const n = big ? 110 : 45, spread = big ? 10 : 7;
  const ps = Array.from({ length: n }, () => ({
    x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.32,
    vx: (Math.random() - 0.5) * spread, vy: -3 - Math.random() * (big ? 11 : 8),
    r: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.35,
    w: 5 + Math.random() * 5, h: 3 + Math.random() * 4, c: cols[(Math.random() * cols.length) | 0],
  }));
  const dur = big ? 1700 : 1150, start = performance.now();
  let last = start, done = false;
  const end = () => {
    if (done) return;
    done = true;
    c.remove();
    removeEventListener("pointerdown", end, true);
  };
  addEventListener("pointerdown", end, true);
  const frame = (t) => {
    if (done) return;
    const k = (t - start) / dur, dt = Math.min(3, (t - last) / 16.7);
    last = t;
    if (k >= 1) return end();
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
    ps.forEach((p) => {
      p.vy += 0.25 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += p.vr * dt;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
// Numbers that count up to what they show (a tap skips to the end).
function countUp(els, ms = 700) {
  if (reducedMotion()) return;
  const items = [...els].map((el) => ({ el, to: Number(el.textContent.replace(/[^\d.-]/g, "")), text: el.textContent })).filter((x) => Number.isFinite(x.to) && x.to > 0);
  if (!items.length) return;
  const start = performance.now();
  let done = false;
  const end = () => {
    done = true;
    items.forEach((x) => (x.el.textContent = x.text));
    removeEventListener("pointerdown", end, true);
  };
  addEventListener("pointerdown", end, true);
  const frame = (t) => {
    if (done) return;
    const k = Math.min(1, (t - start) / ms), e = 1 - Math.pow(1 - k, 3);
    if (k >= 1) return end();
    items.forEach((x) => (x.el.textContent = String(Math.round(x.to * e))));
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function showMatchModal(result, extraHtml = "", { onContinue = null, continueLabel = "Continue", onDone = null, page = null, showNext = false } = {}) {
  const context = result.roundLabel ? `${result.roundLabel}${result.opponentName ? " vs " + result.opponentName : ""}` : "";
  const margin = result.draw || result.margin == null ? "" : result.decidedOnTime ? "on time" : result.margin === 0 ? "by &lt;1" : `by ${result.margin}`;
  const title = `<span class="match-title"><span class="match-head ${result.win ? "win" : result.draw ? "draw" : "loss"}">${result.win ? "VICTORY" : result.draw ? "DRAW" : "DEFEAT"}${
    margin ? ` <span class="match-margin">${margin}</span>` : ""
  }</span>${context ? `<span class="match-head-sub">${context}</span>` : ""}</span>`;
  const html = `
      ${stickyHeadHtml(title)}
      <div class="match-card">
        ${result.championBonus ? `<div class="match-sub champion-line">👑 Champion! +$${fmt(result.championBonus.cash)} · ${signedNum(result.championBonus.rating)} rating</div>` : ""}
        <div class="match-sub perf-note match-chance">Before the match you had a <b>${result.winProb}%</b> win chance${result.drawProb ? ` · <b>${result.drawProb}%</b> draw` : ""}.${result.decidedOnFocus ? ` A dead heat — it went to whoever had the better focus skills.` : ""}${result.decidedOnTime ? ` A dead heat — settled by the faster finish.` : ""}</div>
        ${headToHeadHtml(result)}
        ${matchResultTableHtml(result)}
        ${showNext ? nextMatchPreviewHtml() : ""}
        ${extraHtml}
        <button class="primary-btn" id="matchOk">${continueLabel}</button>
        <details class="match-more">
          <summary>How was my performance calculated?</summary>
          ${performanceTableHtml(result.breakdown)}
          <div class="match-sub perf-note">${result.model === "skills" ? `Each point of performance is worth ${result.perfWeight} match-day rating — rating itself isn't part of it.` : "Each point of performance above 70 adds 3 to your match-day rating; below 70 it costs 3."}</div>
          <div class="match-sub perf-note">🎯 Focus skills: whoever averages higher in this week's focus skills gets ${result.edgeWeight || BAL.skillEdgeWeight} match-day rating for every point they're ahead.</div>
        </details>
        <details class="match-more">
          <summary>How do luck and win chance work?</summary>
          ${luckExplainerHtml(result)}
        </details>
        ${result.exhibition ? "" : `<details class="match-more">
          <summary>How were rating and cash worked out?</summary>
          ${ratingCashExplainerHtml(result)}
        </details>`}
      </div>`;
  openModal(html, { ownClose: true, onDismiss: onDone, page });
  $("matchOk").addEventListener("click", onContinue || closeModal);
  // Just played (not from Match History): a little celebration for a win.
  if (showNext) {
    countUp($("modalBody").querySelectorAll(".h2h-table tfoot td:not(:first-child)"));
    if (result.win) {
      const head = $("modalBody").querySelector(".match-head");
      if (head && !reducedMotion()) head.classList.add("pop");
      celebrate({ big: !!result.championBonus });
    }
  }
  // "· Round …" sits beside VICTORY when it fits, else on its own line
  // (without the dot).
  const sub = $("modalBody").querySelector(".match-head-sub");
  if (sub) {
    sub.classList.add("same-line");
    const head = $("modalBody").querySelector(".match-head").getBoundingClientRect();
    if (sub.getBoundingClientRect().top >= head.bottom) {
      sub.classList.remove("same-line");
      sub.classList.add("own-line");
    }
  }
}

/* ---------------------------------------------------------------------- */
/* Shop / Menu                                                            */
/* ---------------------------------------------------------------------- */
// ---- Staff screen ----
// Staff are hired one week at a time. Wages are paid up front (pro-rated
// if you hire mid-week). Nothing renews unless its Auto-rehire switch is on
// (staffWeekEnded); otherwise each new week you choose again, usually
// around that week's focus skills.
function weekEndPhrase() {
  const d = daysLeftInCalendarWeek();
  const inSeasonWeek = state.seasonPhase === "regular" || state.seasonPhase === "playoffs";
  const end = inSeasonWeek ? "after the next match" : "at the end of the week";
  return `${d} day${d === 1 ? "" : "s"} left — contracts end ${end}`;
}

function staffCardHtml(key, { focus = false, statNote = "" } = {}) {
  const u = UPGRADES[key];
  const owned = upgradeLevel(key);
  const hired = hiredLevel(key);
  const max = u.levels.length;
  const isCoach = key.startsWith("coach_");
  const days = daysLeftInCalendarWeek();
  // Each level's button sits on its own line: Hire (or Upgrade, once
  // someone's hired) for the levels you've unlocked, ✓ Hired on theirs, and
  // Unlock (or 🔒 the league it needs) on the next one.
  const canUpgrade = !inCamp() && hired > 0 && owned > hired;
  const levelAction = (lvl) => {
    // At camp: its staff cover this (🏕️ the level it uses) — but unlocking
    // the next level still works, and a coach's camp level rises with it.
    if (inCamp() && lvl <= owned) return lvl === staffLevel(key) ? `<span class="staff-hired">🏕️ At camp</span>` : "";
    if (lvl <= owned) {
      if (lvl === hired) return `<span class="staff-hired">✓ Hired</span>`;
      if (lvl < hired) return "";
      const cost = staffUpgradeCost(key, lvl);
      return `<button class="staff-chip" data-hire="${key}" data-level="${lvl}" ${state.cash < cost ? "disabled" : ""}>${hired ? "Upgrade" : "Hire"} · $${fmt(cost)}</button>`;
    }
    const next = u.levels[lvl - 1];
    return canUnlockLevel(key, lvl)
      ? `<button class="staff-chip staff-unlock" data-unlock="${key}" ${state.cash < next.cost ? "disabled" : ""}>Unlock · $${fmt(next.cost)}</button>`
      : `<span class="staff-locked">🔒 League ${next.unlock}</span>`;
  };
  // A coach's ceiling above the skill's league cap is wasted: say so, and
  // which level is the most that's worth it right now.
  const skillKey = isCoach ? key.slice("coach_".length) : null;
  const lgCap = isCoach ? leagueSkillCap(skillKey) : null;
  const ceilOf = (lvl) => BAL.skillShopCapBase + SKILL_COACH_LEVELS[lvl - 1].capAdd;
  const fullAt = isCoach ? [...Array(max).keys()].map((i) => i + 1).find((l) => ceilOf(l) >= lgCap) : null;
  const lvlInfo = (lvl) => {
    const full = u.levels[lvl - 1].wage, now = staffWage(key, lvl);
    const pay = `${now < full ? `<s>$${fmt(full)}</s> ` : ""}$${fmt(now)}/wk`;
    if (!isCoach) return `Lv${lvl}: ${u.levels[lvl - 1].desc} · ${pay}`;
    const c = ceilOf(lvl), b = Math.round(u.levels[lvl - 1].bonus * 100);
    const ceil = c > lgCap
      ? `ceiling <s>${c}</s> <span class="cap-over">${lgCap} (cap)</span>`
      : `ceiling ${c}${lvl === fullAt ? ` <span class="cap-full">✓ the cap</span>` : ""}`;
    return `Lv${lvl}: +${b}% training, ${ceil} · ${pay}`;
  };
  const showLevels = Array.from({ length: Math.min(owned + 1, max) }, (_, i) => i + 1);
  const unhired = isCoach ? `<div class="staff-line">No coach: trains up to ${BAL.skillShopCapBase}, no bonus</div>` : "";
  const auto = isAutoRehire(key);
  // A coach's skill may not be in next week's focus — they're still kept on.
  const coachNote = isCoach ? " Kept on even when their skill isn't in that week's focus." : "";
  const autoHtml = `<label class="staff-auto">
        <input type="checkbox" data-auto="${key}" ${auto ? "checked" : ""} />
        <span class="staff-auto-switch"></span>
        <span>🔁 Auto-rehire each week</span>
      </label>
      ${auto ? `<div class="staff-line">${hired ? `Kept on at Lv${hired} ($${fmt(staffWage(key, hired))}/wk) when each new week starts, if you have the cash.${coachNote}` : `Hire them once and they'll be kept on at that level every week.${coachNote}`}</div>` : ""}`;
  return `
  <div class="shop-item staff-card${focus ? " shop-item-match" : ""}${hired ? " staff-card-hired" : ""}" data-staff-card="${key}">
    <div class="shop-item-icon">${u.icon}</div>
    <div class="shop-item-info">
      <div class="shop-item-name">${u.name}${focus ? ` <span class="shop-item-match-tag">This week</span>` : ""}</div>
      ${statNote ? `<div class="staff-line staff-stat">${statNote}</div>` : ""}
      ${unhired}
      ${showLevels.map((lvl) => `<div class="staff-level${lvl === hired ? " staff-level-hired" : ""}"><div class="staff-line ${lvl > owned ? "staff-line-locked" : ""}">${lvlInfo(lvl)}</div><div class="staff-level-act">${levelAction(lvl)}</div></div>`).join("")}
      ${inCamp() ? `<div class="staff-line staff-prorate">🏕️ At camp, its staff cover this — no hiring until it's over.${isCoach ? " Unlocking a higher level upgrades your camp coach straight away." : ""}</div>` : ""}
      ${!inCamp() && !hired && days < 7 ? `<div class="staff-line staff-prorate">Prices are pro-rated: ${days}/7 of the weekly wage.</div>` : ""}
      ${canUpgrade ? `<div class="staff-line staff-prorate">Upgrading costs just the extra wages for the ${days} day${days === 1 ? "" : "s"} left.</div>` : ""}
      ${autoHtml}
    </div>
  </div>`;
}

// Which tab of the Staff & Items screen is showing; remembered for the
// session so reopening lands where you left off.
let shopTab = "staff";
function shopHtml(tab = shopTab) {
  const focusKeys = inSeason() ? state.activeSkills.filter((k) => !isTopSkill(k)) : [];
  // This week's focus first, in the same order as the main screen's rows,
  // then the rest.
  const order = [...focusKeys, ...SKILL_KEYS.filter((k) => !focusKeys.includes(k))];
  const skillCards = order
    .map((k) => staffCardHtml(coachKey(k), { focus: focusKeys.includes(k), statNote: `${skillMeta(k).icon} ${skillMeta(k).name}${specStarHtml(k)} now ${fmt(state.stats.skills[k])} · league cap ${leagueSkillCap(k)}` }))
    .join("");
  const supportCards = SUPPORT_KEYS
    .map((k) => staffCardHtml(k, { statNote: k === "physio" ? `🏃 Health now ${fmt(state.stats.phys)} · ceiling ${BAL.statCapBase} without a physio` : k === "psych" ? (supportActive() ? `👪 Support ${fmt(supportGood())}% good now` : "👪 Support only counts in weeks with a match") : "" }))
    .join("");
  const weeklyTotal = Object.entries(state.staff.hired).reduce((a, [k, l]) => a + staffWage(k, l), 0);
  const itemCards = ENERGY_ITEMS.map((it) => {
    const used = itemUsed(it.key);
    const now = [it.rest ? `+${it.rest} Rest` : "", it.composure ? `+${it.composure} Calm` : ""].filter(Boolean).join(", ");
    const crash = it.crash ? [it.crash.rest ? `−${it.crash.rest} Rest` : "", it.crash.composure ? `−${it.crash.composure} Calm` : ""].filter(Boolean).join(", ") : "";
    return `
    <div class="shop-item staff-card item-card">
      <div class="shop-item-icon">${it.icon}</div>
      <div class="shop-item-info">
        <div class="shop-item-name">${it.name}</div>
        <div class="staff-line staff-stat">${now} now</div>
        <div class="staff-line">${crash ? `Crash tomorrow: ${crash}` : "No crash"}</div>
        <div class="staff-actions">${
          used
            ? `<span class="staff-hired">✓ Used this week</span>`
            : `<button class="staff-chip" data-item="${it.key}" ${state.cash < it.price ? "disabled" : ""}>Use · $${it.price}</button>`
        }</div>
      </div>
    </div>`;
  }).join("");
  const T = FAMILY_TICKETS;
  const ticketCard = `
    <div class="shop-item staff-card item-card${ticketsBooked() ? " staff-card-hired" : ""}">
      <div class="shop-item-icon">${T.icon}</div>
      <div class="shop-item-info">
        <div class="shop-item-name">${T.name}</div>
        <div class="staff-line staff-stat">+${T.good}% good on 👪 Support for your next match</div>
        <div class="staff-line">${supportActive() ? `Support ${fmt(supportGood())}% now (never past the pressure floor)` : "Only when a match is coming up"}</div>
        <div class="staff-actions">${
          ticketsBooked()
            ? `<span class="staff-hired">✓ Booked for this match</span>`
            : `<button class="staff-chip" data-tickets="1" ${state.cash < T.price || !supportActive() ? "disabled" : ""}>Buy · $${T.price}</button>`
        }</div>
      </div>
    </div>`;
  const gearCards = EQUIPMENT.map((e) => `
    <div class="shop-item staff-card item-card${ownsEquipment(e.key) ? " staff-card-hired" : ""}">
      <div class="shop-item-icon">${e.icon}</div>
      <div class="shop-item-info">
        <div class="shop-item-name">${e.name}</div>
        <div class="staff-line staff-stat">${e.desc}</div>
        <div class="staff-actions">${
          ownsEquipment(e.key)
            ? `<span class="staff-hired">✓ Owned until Year ${state.year} ends</span>`
            : `<button class="staff-chip" data-gear="${e.key}" ${state.cash < e.price ? "disabled" : ""}>Buy · $${fmt(e.price)}</button>`
        }</div>
      </div>
    </div>`).join("");
  const tabBtn = (key, label) => `<button class="tab-btn${tab === key ? " active" : ""}" data-shop-tab="${key}" aria-pressed="${tab === key}">${label}</button>`;
  const head = stickyHeadHtml(`<span class="tab-switch">${tabBtn("staff", "🧑‍🏫 Staff")}${tabBtn("items", "⚡ Items")}</span>`, `<span class="sticky-cash">💰 ${fmtMoney(state.cash)}</span>`);
  if (tab === "items") {
    return `
    ${head}
    <div class="modal-section">
      <h3>Energy Items</h3>
      <p class="modal-sub">An instant top-up, each once a week. Rest ${fmt(state.stats.rest)} · Calm ${fmt(Math.min(100, state.stats.composure))} now (items don't go past 100).</p>
      ${itemCards}
    </div>
    <div class="modal-section">
      <h3>Match Day</h3>
      <p class="modal-sub">Family &amp; friends in the crowd, once per match (each invitational game too).</p>
      ${ticketCard}
    </div>
    <div class="modal-section">
      <h3>Equipment</h3>
      <p class="modal-sub">Works until Year ${state.year} ends (${PHASE_NAMES[state.seasonPhase] || state.seasonPhase} now), then it's worn out. The full price is paid whenever you buy, so it's best value early in the year.</p>
      ${gearCards}
    </div>`;
  }
  return `
    ${head}
    <div class="callout staff-week">
      <div class="callout-label">This week</div>
      <div>${weekEndPhrase()}. Pay up front; only staff set to 🔁 Auto-rehire renew — hire everyone else again each week.</div>
      ${weeklyTotal ? `<div class="staff-line">Hired staff cost $${fmt(weeklyTotal)}/wk at full rate.</div>` : ""}
    </div>
    <div class="modal-section">
      <h3>Skill Coaches</h3>
      ${coachSaleActive() ? `<div class="callout staff-sale">🏖️ <b>Half price all preseason</b> — every skill coach's wage is halved until the season starts.</div>` : ""}${coachWageMult() < 1 ? `<div class="callout staff-sale">🧑‍💼 <b>Team Manager</b> — coach wages ${Math.round((1 - coachWageMult()) * 100)}% off while they're hired.</div>` : ""}
      <p class="modal-sub">A hired coach lifts that skill's ceiling (never past your league cap: ${leagueSkillCap()} for a ⭐ specialisation, ${leagueSkillCap() - BAL.otherSkillCapGap} for the rest), speeds up its training, and stops it rusting — even in a week you don't train it. With no coach a skill trains up to ${BAL.skillShopCapBase}; above that, an hour a day holds it and less lets it slip. 🔁 Auto-rehire keeps a coach on each new week — even when their skill isn't in focus.</p>
      ${skillCards}
    </div>
    <div class="modal-section">
      <h3>Support Team</h3>
      <p class="modal-sub">Support staff only help in the weeks they're hired. Higher levels unlock in League 3 and League 1. Turn on 🔁 Auto-rehire to keep one on at the same level each new week.</p>
      ${supportCards}
    </div>`;
}

function openShop(opts) {
  // Called directly as a click handler too, so opts may be an Event.
  const keepScroll = !!(opts && opts.keepScroll === true);
  if (opts && (opts.tab === "staff" || opts.tab === "items")) shopTab = opts.tab;
  openModal(shopHtml(), { ownClose: true, keepScroll, page: { key: "shop", reopen: () => openShop() } });
  // Opened from a skill's coach tag: scroll that coach into view.
  const card = opts && opts.coach && document.querySelector(`[data-staff-card="${opts.coach}"]`);
  if (card) {
    const head = document.querySelector(".modal-sticky-head");
    $("modal").scrollTop = card.offsetTop - (head ? head.offsetHeight : 0) - 8;
  }
  document.querySelectorAll("[data-shop-tab]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (btn.dataset.shopTab !== shopTab) openShop({ tab: btn.dataset.shopTab });
    })
  );
  const refresh = () => {
    saveState();
    openShop({ keepScroll: true });
    // Coaches change skill ceilings and the physio the Health ceiling —
    // the planner behind the sheet shows both, so refresh it too.
    renderTopbar();
    renderStats();
    renderPlanner();
  };
  document.querySelectorAll("[data-hire]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (hireStaff(btn.dataset.hire, Number(btn.dataset.level))) refresh();
    })
  );
  document.querySelectorAll("[data-auto]").forEach((box) =>
    box.addEventListener("change", () => {
      state.staff.auto[box.dataset.auto] = box.checked;
      refresh();
    })
  );
  document.querySelectorAll("[data-gear]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (buyEquipment(btn.dataset.gear)) refresh();
    })
  );
  document.querySelectorAll("[data-tickets]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (buyFamilyTickets()) refresh();
    })
  );
  document.querySelectorAll("[data-item]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (useEnergyItem(btn.dataset.item)) refresh();
    })
  );
  document.querySelectorAll("[data-unlock]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (unlockStaffLevel(btn.dataset.unlock)) refresh();
    })
  );
}

// The menu: the game's own screens up top, then ⚙️ Settings and ❓ Help,
// each a short list of its own (with a way back).
function menuRow(id, label, note = "") {
  return `<div class="menu-row" id="${id}"><span>${label}${note ? ` <span class="menu-note">${note}</span>` : ""}</span><span class="arrow">›</span></div>`;
}
function menuBackRow() {
  return `<div class="menu-row menu-back" id="menuBack"><span>‹ Menu</span></div>`;
}
function openMenu() {
  const g = gameLengthInfo(state.gameLength);
  const knowNow = knowledgeCards().length;
  const reports = feedbackLoad(FEEDBACK_KEYS.reports, []).length;
  const html = `
    <h2>Menu</h2>
    ${menuRow("menuShop", "🧑‍🏫 Staff &amp; Items")}
    ${menuRow("menuCareer", "📈 Career &amp; Season")}
    ${menuRow("menuLeagues", "🏅 Leagues")}
    ${menuRow("menuHistory", "📜 Match History")}
    ${knowNow ? menuRow("menuKnowledge", "📘 Knowledge", `${knowNow} mastered`) : ""}
    ${menuRow("menuSettings", "⚙️ Settings", `${g.icon} ${g.name} game · ${eduModeLabel()}`)}
    ${menuRow("menuHelp", "❓ Help", reports ? "📬 my reports" : "how to play, guides, bugs")}
    ${menuRow("menuLinks", "🔗 Links", "real Excel esports")}
    <div class="version-tag">CELLOG v${APP_VERSION}</div>
  `;
  openModal(html);
  $("menuShop").addEventListener("click", openShop);
  $("menuCareer").addEventListener("click", openCareer);
  $("menuLeagues").addEventListener("click", () => openLeagues(state.leagueTier));
  $("menuHistory").addEventListener("click", () => openHistory());
  if (knowNow) $("menuKnowledge").addEventListener("click", () => openKnowledge());
  $("menuSettings").addEventListener("click", openSettings);
  $("menuHelp").addEventListener("click", openHelp);
  $("menuLinks").addEventListener("click", openLinks);
}
// 🔗 Real Excel esports sites (opened in the browser). OA Robot only shows
// once its invitational has been revealed; Lambrary gives nothing away, so
// it's always there.
const LINKS = [
  { icon: "🏆", name: "Microsoft Excel World Championship", note: "excel-esports.com", url: "https://excel-esports.com/" },
  { icon: "📖", name: "Microsoft Excel Esport Wiki", note: "mewc.wiki.gg", url: "https://mewc.wiki.gg/" },
  { icon: "🎯", name: "Excel Esports Techniques", note: "excel-esports-techniques.online", url: "https://excel-esports-techniques.online/" },
  { icon: "⚔️", name: "RME Arena", note: "arena.ratemyexcel.com", url: "https://arena.ratemyexcel.com/" },
  { icon: "⏱️", name: "xlclash", note: "xlclash.com", url: "https://xlclash.com/" },
  { icon: "🌐", name: "GridGames", note: "gridgames.org", url: "https://gridgames.org/" },
  { icon: "🎓", name: "XL Master", note: "xl-master.com", url: "https://xl-master.com/" },
  { icon: "🧩", name: "Lambrary", note: "lambrary.com", url: "https://lambrary.com/" },
  { icon: "🤖", name: "OA Robot", note: "oarobot.com", url: "https://oarobot.com/", ev: "robot" },
];
function openLinks() {
  const rows = LINKS.filter((l) => !l.ev || evKnown(l.ev))
    .map((l) => `<a class="menu-row link-row" href="${l.url}" target="_blank" rel="noopener noreferrer"><span>${l.icon} ${l.name} <span class="menu-note">${l.note}</span></span><span class="arrow">↗</span></a>`).join("");
  openModal(`
    ${menuBackRow()}
    <h2>🔗 Links</h2>
    <p class="modal-sub">The real world of Excel esports. Each opens in your browser; your game is saved first.</p>
    ${rows}
  `);
  $("menuBack").addEventListener("click", openMenu);
  document.querySelectorAll(".link-row").forEach((a) => a.addEventListener("click", () => saveState()));
}
function openSettings() {
  const g = gameLengthInfo(state.gameLength);
  openModal(`
    ${menuBackRow()}
    <h2>⚙️ Settings</h2>
    ${menuRow("menuGames", "🎮 Games", `${g.icon} ${g.name} game`)}
    ${menuRow("menuEdu", "📘 Knowledge mode", eduModeLabel())}
    ${menuRow("menuCompact", "📐 Compact plan", compactPlan() ? "On · − / + buttons" : "Off · sliders")}
    ${isComputer() ? menuRow("menuWide", "🖥️ Wide layout", wideLayout() ? "On · two columns" : "Off · one column, scaled up") : ""}
    ${menuRow("menuRename", "✏️ Rename Player")}
    ${menuRow("menuSaveTransfer", "💾 Export / Import Save")}
    ${menuRow("menuInstall", "📲 Add to Home Screen")}
    <button class="ghost-btn" id="menuReset">Restart this ${g.name} game</button>
  `);
  $("menuBack").addEventListener("click", openMenu);
  $("menuGames").addEventListener("click", () => openGames());
  $("menuEdu").addEventListener("click", () => openEduModeInfo({ back: openSettings }));
  if ($("menuWide")) $("menuWide").addEventListener("click", () => {
    setWideLayout(!wideLayout());
    renderPlanner();
    openSettings();
  });
  $("menuCompact").addEventListener("click", () => {
    setCompactPlan(!compactPlan());
    renderPlanner();
    openSettings();
  });
  $("menuRename").addEventListener("click", () => openNameModal(false));
  $("menuSaveTransfer").addEventListener("click", () => openSaveTransfer(state.gameLength));
  $("menuInstall").addEventListener("click", openInstall);
  $("menuReset").addEventListener("click", () => {
    if (confirm(`Restart your ${g.name} game? This wipes its progress (your other games are kept).`)) startNewGame(state.gameLength);
  });
}
/* ---------------------------------------------------------------------- */
/* 📘 Knowledge: everything you've mastered, with its answers              */
/* ---------------------------------------------------------------------- */
// Only mastered items (they never come up again, so nothing is spoiled),
// one card each. Types appear once something in them is mastered, so an
// invitational's never shows before you've played it.
function knowledgeTypes() {
  const t = [{ id: "excel", icon: "📗", name: "Excel functions" }, { id: "gen", icon: "💡", name: "General knowledge" }];
  // (Power Query is asked in groups, but shown a card per function.)
  Object.keys(EDU_BANK).forEach((id) => t.push({ id: `bank:${id}`, icon: EDU_BANK_INFO[id].icon, name: id === "pq" ? "Power Query functions" : EDU_BANK_INFO[id].name }));
  Object.keys(EDU_SET_INFO).forEach((id) => t.push({ id: `set:${id}`, icon: eduSetIcon(id), name: EDU_SET_INFO[id].name }));
  t.push({ id: "new", icon: "🆕", name: "New Features" });
  return t;
}
function knowledgeCards() {
  const fns = (state.edu && state.edu.fns) || {}, gen = (state.edu && state.edu.gen) || {};
  const done = (k) => fns[k] && fns[k].mastered, last = (r) => (r && r.last) || 0;
  const cards = [];
  EDU_LIST.forEach((f) => done(f.name) && cards.push({ key: `f:${f.name}`, type: "excel", fn: f, sort: f.name, last: last(fns[f.name]) }));
  Object.keys(EDU_BANK).forEach((id) => EDU_BANK[id].forEach((f) => {
    const k = eduRecKey(f);
    if (!done(k)) return;
    // A Power Query group: a card for each of its functions.
    if (f.grp) f.members.forEach((m) => cards.push({ key: `f:pq:${m.name}`, type: `bank:${id}`, fn: f, member: m, sort: m.name, last: last(fns[k]) }));
    else cards.push({ key: `f:${k}`, type: `bank:${id}`, fn: f, sort: f.name, last: last(fns[k]) });
  }));
  const genDone = (q) => gen[q.id] && gen[q.id].mastered;
  EDU_GEN.forEach((q) => genDone(q) && cards.push({ key: `g:${q.id}`, type: "gen", q, sort: q.alt ? q.a : q.text, last: last(gen[q.id]) }));
  EDU_NEW_GA.forEach((q) => genDone(q) && cards.push({ key: `g:${q.id}`, type: "gen", q, sort: q.text, last: last(gen[q.id]) }));
  EDU_NEW_QS.forEach((q) => genDone(q) && cards.push({ key: `g:${q.id}`, type: "new", q, sort: q.text, last: last(gen[q.id]) }));
  Object.keys(EDU_SETS).forEach((id) => EDU_SETS[id].forEach((q) => genDone(q) && cards.push({ key: `g:${q.id}`, type: `set:${id}`, q, sort: q.text, last: last(gen[q.id]) })));
  return cards;
}
function knowledgeFav(key) {
  return !!(state.edu.favs && state.edu.favs[key]);
}
// The Knowledge cards an item has: a function's one, a Power Query group's
// one per function, a question's one.
function knowledgeKeysFor(f) {
  return f.grp ? f.members.map((m) => `f:pq:${m.name}`) : [`f:${eduRecKey(f)}`];
}
// A ☆ Favourite button for the review page (all of keys at once).
function knowledgeFavBtn(keys, label = "Favourite") {
  const on = keys.every(knowledgeFav);
  return `<button class="edu-fav${on ? " on" : ""}" data-favs="${escapeHtml(keys.join("||"))}" data-label="${escapeHtml(label)}" aria-label="Favourite" aria-pressed="${on}">${on ? "★" : "☆"} ${escapeHtml(label)}</button>`;
}
function wireKnowledgeFavBtns(root = document) {
  root.querySelectorAll("[data-favs]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const keys = b.dataset.favs.split("||");
    const favs = (state.edu.favs = state.edu.favs || {});
    const on = !keys.every((k) => favs[k]);
    keys.forEach((k) => (on ? (favs[k] = true) : delete favs[k]));
    saveState();
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.textContent = `${on ? "★" : "☆"} ${b.dataset.label}`;
  }));
}
function knowledgeSyntax(f) {
  return `${escapeHtml(f.name)}(${f.args.map((a) => escapeHtml(a.rep ? "…" : a.label)).join(", ")})`;
}
function knowledgeCardHtml(c, typeOf) {
  const t = typeOf[c.type];
  const star = `<button class="know-star${knowledgeFav(c.key) ? " on" : ""}" data-fav="${escapeHtml(c.key)}" aria-label="${knowledgeFav(c.key) ? "Remove from" : "Add to"} favourites">${knowledgeFav(c.key) ? "★" : "☆"}</button>`;
  let body;
  if (c.q && c.q.alt) {
    body = `<div class="know-title"><code>${escapeHtml(c.q.a)}</code></div><div class="know-line">${escapeHtml(c.q.alt.a)}</div><div class="know-tag">${t.icon} ${escapeHtml(c.q.topic)} · asked either way round</div>`;
  } else if (c.q) {
    body = `<div class="know-title">${escapeHtml(c.q.text)}</div><div class="know-answer">✓ ${escapeHtml(c.q.a)}</div><div class="know-tag">${t.icon} ${escapeHtml(c.q.isNew ? c.q.featureName : c.q.topic || t.name)}${c.q.isNew ? ` <span class="know-beta">🧪 Insider beta</span>` : ""}</div>`;
  } else if (c.member) {
    const f = c.fn;
    body = `<div class="know-title"><code>${escapeHtml(c.member.name)}</code></div><div class="know-line">${escapeHtml(c.member.t)} <b>✓ this one</b></div><div class="know-line kv-dim">${escapeHtml(f.desc)} · takes ${escapeHtml(f.takes)}</div><div class="know-tag">${t.icon} ${escapeHtml(f.name)}</div>`;
  } else if (c.fn.cmd) {
    const f = c.fn;
    body = `<div class="know-title"><code>🤖 ${escapeHtml(f.name)}</code></div>${f.code ? `<div class="know-line">⌨️ Launch code <code>${escapeHtml(f.code)}</code></div>` : ""}<div class="know-line">${escapeHtml(f.desc)}</div><div class="know-tag">${t.icon} ${escapeHtml(f.src)}${f.group ? ` · ${escapeHtml(f.group)}` : ""}</div>`;
  } else {
    const f = c.fn;
    const mand = f.args.filter((a) => !a.opt).length, opt = f.args.filter((a) => a.opt && !a.rep).length, rep = f.args.some((a) => a.rep);
    body = `<div class="know-title"><code>${knowledgeSyntax(f)}</code></div><div class="know-line kv-dim">${mand} mandatory · ${opt} optional${rep ? " + repeats" : ""}</div><div class="know-line">${escapeHtml(f.desc)}</div><div class="know-tag">${t.icon} ${escapeHtml(f.cat || t.name)}</div>`;
  }
  return `<div class="know-card">${star}<div class="know-body">${body}</div></div>`;
}
// What the screen is showing (kept while the game is open).
const knowView = { favs: false, type: "all", sort: "az", q: "" };
function knowledgeListHtml() {
  const types = knowledgeTypes(), typeOf = Object.fromEntries(types.map((t) => [t.id, t]));
  const q = knowView.q.trim().toLowerCase();
  const text = (c) => (c.q ? `${c.q.text} ${c.q.a} ${c.q.topic || ""} ${c.q.alt ? c.q.alt.a : ""}` : `${c.member ? `${c.member.name} ${c.member.t} ` : ""}${c.fn.name} ${c.fn.desc} ${c.fn.cat || ""} ${c.fn.src || ""} ${c.fn.group || ""}`).toLowerCase();
  let cards = knowledgeCards().filter((c) => (!knowView.favs || knowledgeFav(c.key)) && (knowView.type === "all" || c.type === knowView.type) && (!q || text(c).includes(q)));
  if (!cards.length) return `<p class="modal-sub know-empty">${knowView.favs ? "No favourites here yet — tap ☆ on a card to add it." : "Nothing matches."}</p>`;
  if (knowView.sort === "new") {
    cards.sort((a, b) => b.last - a.last || a.sort.localeCompare(b.sort));
    return `<div class="know-count">${cards.length}</div>` + cards.map((c) => knowledgeCardHtml(c, typeOf)).join("");
  }
  // A–Z within each type, types in order.
  const order = types.map((t) => t.id);
  cards.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.sort.localeCompare(b.sort, undefined, { sensitivity: "base" }));
  let out = "", cur = null;
  cards.forEach((c) => {
    if (c.type !== cur) {
      cur = c.type;
      const n = cards.filter((x) => x.type === cur).length;
      out += `<h3 class="know-head">${typeOf[cur].icon} ${typeOf[cur].name} <span class="kv-dim">${n}</span></h3>`;
    }
    out += knowledgeCardHtml(c, typeOf);
  });
  return out;
}
function openKnowledge() {
  const all = knowledgeCards();
  const types = knowledgeTypes().filter((t) => all.some((c) => c.type === t.id));
  if (knowView.type !== "all" && !types.some((t) => t.id === knowView.type)) knowView.type = "all";
  const favN = all.filter((c) => knowledgeFav(c.key)).length;
  openModal(`
    ${menuBackRow()}
    <h2>📘 Knowledge <span class="know-total">${all.length} mastered</span></h2>
    <p class="modal-sub">Everything you've mastered, with its answers — it won't come up in a check again. Tap ☆ to keep a favourite.</p>
    <div class="league-tabs know-tabs"><button class="league-tab ${knowView.favs ? "" : "active"}" data-kfav="0">All</button><button class="league-tab ${knowView.favs ? "active" : ""}" data-kfav="1">★ Favourites${favN ? ` ${favN}` : ""}</button></div>
    <div class="know-filters">
      <select id="knowType" aria-label="Type"><option value="all">All types</option>${types.map((t) => `<option value="${t.id}" ${knowView.type === t.id ? "selected" : ""}>${t.icon} ${t.name}</option>`).join("")}</select>
      <input id="knowSearch" type="search" placeholder="🔍 Search" value="${escapeHtml(knowView.q)}" autocomplete="off" />
      <button class="league-tab know-sort" id="knowSort">${knowView.sort === "az" ? "A–Z" : "Newest"}</button>
    </div>
    <div id="knowList">${knowledgeListHtml()}</div>
  `, { page: { key: "knowledge", reopen: openKnowledge } });
  $("menuBack").addEventListener("click", openMenu);
  const redraw = () => ($("knowList").innerHTML = knowledgeListHtml());
  document.querySelectorAll("[data-kfav]").forEach((b) => b.addEventListener("click", () => {
    knowView.favs = b.dataset.kfav === "1";
    openKnowledge();
  }));
  $("knowType").addEventListener("change", (e) => {
    knowView.type = e.target.value;
    redraw();
  });
  $("knowSearch").addEventListener("input", (e) => {
    knowView.q = e.target.value;
    redraw();
  });
  $("knowSort").addEventListener("click", (e) => {
    knowView.sort = knowView.sort === "az" ? "new" : "az";
    e.target.textContent = knowView.sort === "az" ? "A–Z" : "Newest";
    redraw();
  });
  $("knowList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-fav]");
    if (!b) return;
    const favs = (state.edu.favs = state.edu.favs || {});
    if (favs[b.dataset.fav]) delete favs[b.dataset.fav];
    else favs[b.dataset.fav] = true;
    saveState();
    const on = !!favs[b.dataset.fav];
    b.classList.toggle("on", on);
    b.textContent = on ? "★" : "☆";
    b.setAttribute("aria-label", `${on ? "Remove from" : "Add to"} favourites`);
    const tab = document.querySelector('[data-kfav="1"]'), n = Object.keys(favs).length;
    if (tab) tab.textContent = `★ Favourites${n ? ` ${n}` : ""}`;
    if (knowView.favs && !on) redraw();
  });
}
function openHelp() {
  const reports = feedbackLoad(FEEDBACK_KEYS.reports, []).length;
  openModal(`
    ${menuBackRow()}
    <h2>❓ Help</h2>
    ${menuRow("menuHow", "📕 How to Play")}
    ${menuRow("menuTutorial", "📖 Quick Tutorial")}
    <a class="menu-row guide-link" href="guide/map.html"><span>🗺️ Mechanics Map <span class="menu-note">how everything connects</span></span><span class="arrow">›</span></a>
    <a class="menu-row guide-link" href="guide/infographic.html"><span>📊 Mechanics Infographic <span class="menu-note">every number</span></span><span class="arrow">›</span></a>
    ${menuRow("menuFeedback", "🐞 Report a bug or suggestion", reports ? "📬 my reports" : "")}
  `);
  $("menuBack").addEventListener("click", openMenu);
  $("menuHow").addEventListener("click", openHowTo);
  $("menuTutorial").addEventListener("click", () => openTutorial(0));
  $("menuFeedback").addEventListener("click", () => openFeedback());
  // The guides are separate pages: save on the way out (nothing's lost anyway).
  document.querySelectorAll(".guide-link").forEach((a) => a.addEventListener("click", () => saveState()));
}

/* ---------------------------------------------------------------------- */
/* Games: one save slot per game length                                   */
/* ---------------------------------------------------------------------- */
// What's saved in a slot, for the Games screen (null if it's empty).
function slotSummary(len) {
  if (len === state.gameLength) return state;
  try {
    const raw = localStorage.getItem(slotKey(len));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

// A brand-new game of this length in its slot (replacing what was there),
// then naming the player.
function startNewGame(len, { keepKnowledge = false } = {}) {
  // Starting a different length: keep the game being left (not the blank
  // placeholder shown behind a first-time picker).
  if (!needsGamePick && len !== state.gameLength) saveState();
  needsGamePick = false;
  const old = keepKnowledge ? state : null;
  applyGameLength(len);
  state = freshState();
  // 🔁 A new career that keeps 📘 Knowledge: what you've mastered, your
  // favourites and settings, and the invitationals you've met — nothing else.
  if (old) {
    state.edu = { ...state.edu, ...JSON.parse(JSON.stringify(old.edu || {})), current: null, quiz: null, train: null, trainDone: null, practiceDay: null };
    const met = EVENT_IDS.filter((id) => evKnown(id, old));
    state.carried = { events: met, careers: ((old.carried && old.carried.careers) || 0) + 1 };
  }
  lastLoadedFromSave = false;
  saveState();
  closeModal();
  renderAll();
  openNameModal(true);
}

// Saves this game, then loads the one in another slot.
function switchToGame(len) {
  if (len === state.gameLength) return closeModal();
  saveState();
  const raw = localStorage.getItem(slotKey(len));
  if (!raw) return startNewGame(len);
  try {
    state = migrateSave(JSON.parse(raw));
    lastWritten = { key: slotKey(len), str: raw };
  } catch (e) {
    applyGameLength(state.gameLength);
    alert("That game's save couldn't be read.");
    return;
  }
  lastLoadedFromSave = true;
  saveState();
  closeModal();
  renderAll();
  resumeGameScreens();
}

function gameCardHtml(len, { first = false } = {}) {
  const g = gameLengthInfo(len);
  const s = first ? null : slotSummary(len);
  const current = !first && len === state.gameLength;
  let status = "";
  let buttons;
  if (first) {
    buttons = `<button class="staff-chip" data-game-new="${len}">Start ${g.name} game</button>`;
  } else if (s) {
    const phase = PHASE_NAMES[s.seasonPhase] || s.seasonPhase;
    status = `<div class="staff-line staff-stat">${s.playerName ? escapeHtml(s.playerName) + " · " : ""}Year ${s.year} · ${lg(s.leagueTier)} · ${phase} · Day ${s.day}</div>`;
    buttons = `${current ? `<span class="staff-hired">▶ Playing now</span>` : `<button class="staff-chip" data-game-play="${len}">Continue</button>`}<button class="staff-chip staff-unlock" data-game-restart="${len}">Restart</button>${current ? `<button class="staff-chip staff-unlock" data-game-keep="${len}">Restart, keep 📘 Knowledge</button>` : ""}`;
    if (current) status += `<div class="staff-line"><button class="staff-chip" id="eduToggle">📘 Knowledge mode: ${eduModeLabel()}</button></div>`;
  } else {
    buttons = `<button class="staff-chip" data-game-new="${len}">New ${g.name} game</button>`;
  }
  return `
    <div class="shop-item staff-card${current ? " staff-card-hired" : ""}">
      <div class="shop-item-icon">${g.icon}</div>
      <div class="shop-item-info">
        <div class="shop-item-name">${g.name} <span class="menu-note">${g.blurb}</span></div>
        <div class="staff-line">${gameLengthSummary(len)}</div>
        ${status}
        <div class="staff-actions">${buttons}</div>
      </div>
    </div>`;
}

// The Games screen: your three slots. first: a brand-new player choosing
// their first game (no ✕ to back out of it).
function openGames({ first = false } = {}) {
  const intro = first
    ? `<p class="modal-sub">How long should a season be? Every length has the same 5 leagues, and a year ends on the day of the Final. You can start the others later from ☰ → ⚙️ Settings → 🎮 Games — each length keeps its own save.</p>`
    : `<p class="modal-sub">One game of each length, each with its own save. Switching saves this one first.</p>`;
  const html = `
    ${first ? `${brandHeroHtml()}<h2>Choose your game</h2>` : stickyHeadHtml("🎮 Games")}
    ${intro}
    ${GAME_LENGTH_KEYS.map((len) => gameCardHtml(len, { first })).join("")}
    ${first ? "" : `<div class="menu-row" id="gamesXfer"><span>💾 Export / Import a game</span><span class="arrow">›</span></div>`}`;
  // A first game must be picked: closing the picker just brings it back.
  openModal(html, first ? { onDismiss: () => needsGamePick && openGames({ first: true }) } : { ownClose: true, page: { key: "games", reopen: () => openGames() } });
  const body = $("modalBody");
  if (!first) $("gamesXfer").addEventListener("click", () => openSaveTransfer(state.gameLength));
  if ($("eduToggle")) $("eduToggle").addEventListener("click", () => openEduModeInfo());
  body.querySelectorAll("[data-game-new]").forEach((b) => b.addEventListener("click", () => startNewGame(b.dataset.gameNew)));
  body.querySelectorAll("[data-game-play]").forEach((b) => b.addEventListener("click", () => switchToGame(b.dataset.gamePlay)));
  body.querySelectorAll("[data-game-keep]").forEach((b) => b.addEventListener("click", () => confirmNewCareer()));
  body.querySelectorAll("[data-game-restart]").forEach((b) =>
    b.addEventListener("click", () => {
      const g = gameLengthInfo(b.dataset.gameRestart);
      if (confirm(`Restart your ${g.name} game? This wipes its progress (your other games are kept).`)) startNewGame(g.key);
    })
  );
}

// After loading or switching to a game: name it, choose specialisations,
// then any phase screens still waiting.
function resumeGameScreens() {
  if (!state.playerName) openNameModal(true);
  else if (!state.specialisations) openSpecialisations({ required: true, onDone: () => state.pendingSplash && showPendingSplashes() });
  else if (state.pendingSplash) showPendingSplashes();
  else if (byeChoiceDue()) openByeChoice();
  else if (proStudyDue()) openProStudy();
}

// Choose the 3 ⭐ specialisations. required: a game without them yet (no
// way out until 3 are picked). Skills leaving the list drop to the lower cap
// — the screen shows exactly what each change would cost before you confirm.
function openSpecialisations({ required = false, onDone = null } = {}, picked = null) {
  const n = BAL.specialisationCount;
  const top = leagueSkillCap();
  const other = top - BAL.otherSkillCapGap;
  if (!picked) {
    picked = state.specialisations
      ? state.specialisations.slice()
      : SKILL_KEYS.slice().sort((a, b) => state.stats.skills[b] - state.stats.skills[a]).slice(0, n);
  }
  const rows = SKILL_KEYS.map((k) => {
    const m = skillMeta(k);
    const on = picked.includes(k);
    const lvl = state.stats.skills[k];
    const dropTo = Math.min(lvl, Math.max(other, skillXp(k)));
    const loss = !on && lvl > dropTo + 1e-9 ? `<span class="spec-loss">drops ${fmt(lvl)} → ${fmt(dropTo)}${dropTo > other ? " (XP)" : ""}</span>` : !on && lvl > other ? `<span class="spec-keep">kept by XP ${fmt(skillXp(k))}</span>` : "";
    return `<button class="spec-row${on ? " on" : ""}" data-spec="${k}" aria-pressed="${on}">
        <span class="spec-star">${on ? (specStarMaxed(k) ? `<span class="star-maxed">⭐</span>` : "⭐") : "☆"}</span>
        <span class="spec-name">${m.icon} ${m.name}</span>
        <span class="spec-val">${fmt(lvl)} · cap ${on ? top : other}${loss ? "<br>" + loss : ""}</span>
      </button>`;
  }).join("");
  const ready = picked.length === n;
  const html = `
    ${required ? `<h2>⭐ Choose ${n} specialisations</h2>` : stickyHeadHtml("⭐ Specialisations")}
    <p class="modal-sub">Your ${n} specialisations can reach your best league's skill cap (<b>${top}</b> now, ${lg(state.peakLeagueTier)}); the other skills stop at <b>${other}</b>. Coaches still set each skill's own ceiling. You can change them any time — but a skill that stops being one <b>drops to ${other}</b> straight away, or only to its <b>XP</b> if that's higher.</p>
    ${required && state.day > 1 ? `<p class="modal-sub">Your career already has skills above ${other}: pick which ${n} to keep — the rest drop to ${other}.</p>` : ""}
    <div class="spec-list">${rows}</div>
    <p class="modal-sub">${picked.length}/${n} chosen.</p>
    <button class="primary-btn" id="specSave" ${ready ? "" : "disabled"}>${ready ? "Confirm specialisations" : `Choose ${n - picked.length} more`}</button>`;
  openModal(html, required ? { keepScroll: true, onDismiss: () => !state.specialisations && openSpecialisations({ required, onDone }, picked) } : { ownClose: true, keepScroll: true, page: { key: "specs", reopen: () => openSpecialisations() } });
  $("modalBody").querySelectorAll("[data-spec]").forEach((b) =>
    b.addEventListener("click", () => {
      const k = b.dataset.spec;
      const next = picked.includes(k) ? picked.filter((x) => x !== k) : picked.length < n ? picked.concat(k) : picked;
      openSpecialisations({ required, onDone }, next);
    })
  );
  $("specSave").addEventListener("click", () => {
    if (picked.length !== n) return;
    const losses = setSpecialisations(picked);
    if (losses.length) {
      logEvent(`⭐ Specialisations: ${picked.map((k) => skillMeta(k).name).join(", ")}. ${losses.map((l) => `${skillMeta(l.key).icon} ${skillMeta(l.key).name} ${fmt(l.from)} → ${l.to}`).join(", ")}.`, "event-bad");
    }
    saveState();
    closeModal();
    renderAll();
    if (onDone) onDone();
  });
}

// The app icon and tagline, for the screens a new player starts on.
function brandHeroHtml() {
  return `<div class="brand-hero"><img class="brand-icon" src="icons/icon-192.png" alt="" width="64" height="64" /><div><div class="brand-hero-name">CELLOG</div><div class="brand-tagline"><i>the spreadsheet slog</i></div></div></div>`;
}
function openNameModal(isFirstTime) {
  const html = `
    ${isFirstTime ? brandHeroHtml() : ""}
    <h2>${isFirstTime ? "Name Your Player" : "Rename Player"}</h2>
    <div class="modal-section">
      <p>${isFirstTime ? "What should we call your Excel esports pro?" : "Enter a new name:"}</p>
      <input type="text" id="playerNameInput" maxlength="20" placeholder="Your name" value="${state.playerName ? escapeHtml(state.playerName) : ""}" class="name-input" />
      ${isFirstTime ? eduModeChoiceHtml({ intro: true }) : ""}
      <button class="primary-btn" id="nameSaveBtn">Save</button>
    </div>`;
  // A new player has to be named: closing it any other way brings it back.
  openModal(html, isFirstTime ? { onDismiss: () => !state.playerName && setTimeout(() => openNameModal(true), 0) } : {});
  eduModeChoiceWire();
  const input = $("playerNameInput");
  input.focus();
  const save = () => {
    const val = input.value.trim().slice(0, 20);
    if (!val) return;
    state.playerName = val;
    eduModeChoiceSave();
    saveState();
    closeModal();
    if (!state.specialisations) openSpecialisations({ required: true, onDone: () => !state.tutorialSeen && openTutorial(0) });
    else if (isFirstTime && !state.tutorialSeen) openTutorial(0);
  };
  $("nameSaveBtn").addEventListener("click", save);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") save();
  });
}

function employmentSectionHtml() {
  const emp = state.employment;
  const lives = livesRemaining();
  // Chances lost come back strikeWindowDays later — detail tucked away in a
  // collapsed row so the section stays short.
  const returning = emp.strikes
    .map((s) => ({ amount: s.amount != null ? s.amount : 1, lost: s.day, back: s.day + BAL.strikeWindowDays }))
    .sort((a, b) => a.back - b.back);
  const strikeLines = returning.length
    ? `<details class="match-more emp-returns"><summary>Chances coming back (${fmt1(returning.reduce((a, r) => a + r.amount, 0))})</summary>${returning
        .map((r) => `<div class="kv-row"><span>+${fmt1(r.amount)} on Day ${r.back}</span><span class="kv-dim">lost Day ${r.lost} · in ${r.back - state.day} day${r.back - state.day === 1 ? "" : "s"}</span></div>`)
        .join("")}</details>`
    : "";
  // Shown regardless of status — it's charged every day no matter what, so
  // it belongs here rather than cluttering the main planner row, which
  // already shows the pay side of the ledger.
  const expensesLine = `<p class="modal-sub">💸 Cost of living: $${fmt(BAL.dailyExpenses)}/day, every day, regardless of employment status.</p>`;

  if (emp.status === "unemployed") {
    return `${expensesLine}<p>🔍 <b>Unemployed</b> — job searching: ${fmt(emp.jobSearchHours)} / ${jobSearchTarget()}h accumulated (each search needs a random ${BAL.jobSearchHoursRange[0]}–${BAL.jobSearchHoursRange[1]}h). Every hour counts toward it, and you need at least ${BAL.jobSearchMinHours}h a day to end the day.</p>`;
  }

  const leaveLine = state.retired
    ? `<p>🏖️ <b>Retired</b> from the league — no Work, paid at your work rate ($${fmt(emp.workPay)}/day). Invitationals only: ${RETIRED_BLOCKS} a year.</p>`
    : onLeave() ? `<p>🏖️ <b>Annual leave</b> — no ${emp.status === "pro" ? "Pro Duties" : "Work"} until the season starts in ${leaveDaysLeft()} days, paid as normal.</p>` : "";
  if (emp.status === "pro") {
    const queue = emp.techniqueQueue;
    const penalty = Math.round(Math.min(1, penaltyQueueLength() * BAL.techniquePenaltyPerUnmastered) * 100);
    const all = techniquesMasteredCount() >= EXCEL_TECHNIQUES.length;
    const queueHtml = queue.length
      ? queue.map((t, i) => `${i === 0 ? "▶" : "⏸"} ${t.name}: ${fmt(t.hoursDone)}/${t.hoursNeeded}h`).join("<br>")
      : all ? "Every technique mastered — nothing new to learn." : `Fully caught up — no match penalty. The next one's due in ${Math.max(1, Math.ceil(BAL.techniqueIntervalDays - emp.techniqueDayCounter))} days.`;
    return `${expensesLine}${leaveLine}<p>🏆 <b>Pro</b> · Pro Duties ${proDutyHours()}h/day required${eduOn() ? ` this week${proWeekStudy() ? ` (🆕 ${proWeekStudy().right} of ${BAL.proStudyQs} right)` : " (🆕 study not taken yet)"}` : ""} ($${fmt(emp.proPay)}/day) · ${fmt1(lives)}/${fmt1(BAL.strikesToFire)} chances</p>${strikeLines}
      <p class="modal-sub">Sponsored to the end of Year ${state.year}. Renewal needs a skill average of ${proAverageBar()}+ when the year ends: ${meetsProSkillBar() ? `on track ✓ (average ${skillAverage()})` : `⚠️ not yet — average ${skillAverage()}`}.</p>
      <p><b>Technique queue</b> (hours above ${proDutyHours()}h/day go here first, then win back chances, then bring the next technique sooner)${penalty > 0 ? ` — currently <b>-${penalty}%</b> match performance` : ""}:<br>${queueHtml}</p>
      <p class="modal-sub">📘 Mastered ${techniquesMasteredCount()} of ${EXCEL_TECHNIQUES.length} techniques.</p>${inTop() ? `<p class="modal-sub">✨ Signature moves: ${topMovesFor(state.employment.techniquesMastered || []).length ? topMovesFor(state.employment.techniquesMastered || []).map((m) => `${m.name} (${m.desc})`).join("; ") : "none yet"} — ${topMovesFor(state.employment.techniquesMastered || []).length} of ${TOP_TECHNIQUE_NAMES.length + (topMovesFor(state.employment.techniquesMastered || []).some((m) => m.granted) ? 1 : 0)}.</p>` : ""}`;
  }

  const goProHint = checkGoProEligible()
    ? "Thresholds met — going pro next time a day resolves."
    : `Go pro once you've reached League ${BAL.goProLeagueTier} and your 7 skills average ${BAL.goProAverage[2]}+ (${BAL.goProAverage[1]}+ once League 1 is your best) — now: ${state.peakLeagueTier <= BAL.goProLeagueTier ? `${lg(state.peakLeagueTier)} ✓` : `best so far ${lg(state.peakLeagueTier)}`}, average ${skillAverage()}${state.peakLeagueTier <= BAL.goProLeagueTier ? ` of ${proAverageBar()} needed` : ""}.`;
  return `${expensesLine}${leaveLine}<p>💼 <b>Employed</b> · Work ${requiredWorkHours("employed")}h/day required${playoffSponsored() ? " (🎁 sponsored playoff run)" : ""} ($${fmt(emp.workPay)}/day) · ${fmt1(lives)}/${fmt1(BAL.strikesToFire)} chances</p>${strikeLines}
    <p class="modal-sub">${goProHint}</p>`;
}

// Same 0-100 bar layout as the Career skill list, so stats and skills read
// alike. Only Health has a cap below 100 (Sports Physio), hatched and named.
function currentStatsHtml() {
  const s = state.stats;
  const physioLvl = staffLevel("physio");
  const pCap = physCap();
  const rows = [
    { icon: "🏃", name: "Physical Health", val: s.phys, cap: pCap, cls: "phys", note: pCap < 100 ? `cap: ${physioLvl > 0 ? `Physio Lv${physioLvl}` : "no Physio"}` : "" },
    { icon: "🌙", name: "Rest", val: s.rest, cap: 100, cls: "rest", note: "" },
    { icon: "🎮", name: "Calm", val: Math.min(100, s.composure), cap: 100, cls: "composure", note: calmBank() >= 0.5 ? `+${fmt(calmBank())} 😎 Chill` : "" },
    { icon: "🥗", name: "Nutrition", val: s.nutrition, cap: 100, cls: "nutrition", note: `${dailyHoursCap(s.nutrition)}h today` },
  ];
  return rows
    .map(
      (r) => `
        <div class="skill-row-detail">
          <div class="skill-row-detail-label"><span>${r.icon} ${r.name}</span><span>${fmt(r.val)}/${r.cap}${r.note ? ` · ${r.note}` : ""}</span></div>
          <div class="bar"><div class="bar-fill ${r.cls}" style="width:${clamp(r.val, 0, 100)}%"></div>${lockedZoneHtml(r.cap, 100)}</div>
        </div>`
    )
    .join("");
}

// Compact plan: − / + instead of sliders (this device remembers it).
const COMPACT_KEY = "cellog_compact_plan";
// 🖥️ On a computer the phone-shaped page scales up to suit the screen
// (--z, read by style.css), in the 🖥️ wide layout unless it's switched
// off (Settings, remembered on this computer).
const WIDE_KEY = "cellog_wide";
function isComputer() {
  try {
    return window.matchMedia("(hover: hover) and (pointer: fine)").matches && window.innerWidth >= 900;
  } catch (e) {
    return false;
  }
}
function wideLayout() {
  try {
    return isComputer() && localStorage.getItem(WIDE_KEY) !== "0";
  } catch (e) {
    return isComputer();
  }
}
function setWideLayout(on) {
  try {
    localStorage.setItem(WIDE_KEY, on ? "1" : "0");
  } catch (e) {
    /* storage blocked: it just won't be remembered */
  }
  applyScreenFit();
}
function applyScreenFit() {
  const root = document.documentElement, wide = wideLayout();
  document.body && document.body.classList.toggle("wide", wide);
  let z = 1;
  if (isComputer()) z = Math.max(1, Math.min(innerHeight / 760, (innerWidth - 40) / (wide ? 1240 : 560), 1.6));
  root.style.setProperty("--z", String(Math.round(z * 100) / 100));
}
function compactPlan() {
  try {
    return localStorage.getItem(COMPACT_KEY) === "1";
  } catch (e) {
    return false;
  }
}
function setCompactPlan(on) {
  try {
    if (on) localStorage.setItem(COMPACT_KEY, "1");
    else localStorage.removeItem(COMPACT_KEY);
  } catch (e) {
    /* storage blocked: it just won't be remembered */
  }
}

// Career's view: everything, or only what's still to do (this device
// remembers which).
const CAREER_VIEW_KEY = "cellog_career_view";
function careerTodo() {
  try {
    return localStorage.getItem(CAREER_VIEW_KEY) === "todo";
  } catch (e) {
    return false;
  }
}
function careerViewHtml() {
  const todo = careerTodo();
  return `<div class="league-tabs career-view"><button class="league-tab ${todo ? "" : "active"}" data-cview="all">All</button><button class="league-tab ${todo ? "active" : ""}" data-cview="todo">Still to do</button></div>`;
}
// Every goal in view, how far along each is, and the total.
function completionSectionHtml() {
  updateCompletion();
  const pct = completionPct();
  const todo = careerTodo();
  const goals = completionGoals();
  const left = goals.filter((g) => g.got < g.w - 1e-9).length;
  const rows = goals
    .filter((g) => !todo || g.got < g.w - 1e-9)
    .map((g) => {
      const doneAll = g.got >= g.w - 1e-9;
      const part = g.of > 1 ? `${g.done}/${g.of}` : doneAll ? "" : "not yet";
      const tail = doneAll ? " ✓" : g.of > 1 && g.got > 0 ? ` · ${Math.floor((100 * g.got) / g.w)}%` : "";
      return `<div class="kv-row${doneAll ? " completion-done" : ""}"><span>${g.icon} ${g.name}</span><span>${part}${tail}</span></div>`;
    })
    .join("");
  return `<div class="modal-section">
      <h3>📈 Completion · ${pct}%${todo ? ` — ${left} still to do` : ""}</h3>
      ${completionBarHtml(pct)}
      ${todo ? `<p class="modal-sub">Showing only what's still to do: ${goals.length - left} done goal${goals.length - left === 1 ? " is" : "s are"} hidden. Tap All to see everything.</p>` : ""}
      ${rows || `<p class="modal-sub">Nothing left — every goal is done.</p>`}
    </div>`;
}

// Trophies won at the top (and the finish), once there's something in it.
function trophyCabinetHtml() {
  const t = state.trophies || { sweeps: [], unbeaten: [] };
  const m = state.mobile || { wonYears: [], sweeps: [] };
  const tri = TRI_IDS.filter((id) => evRevealed(id));
  const triAny = tri.some((id) => evState(id).wonYears.length);
  if (!state.gameComplete && !t.sweeps.length && !t.unbeaten.length && !m.wonYears.length && !t.completionist && !triAny) return "";
  const years = (ys) => (ys.length ? ys.map((y) => `Y${y}`).join(", ") : "not yet");
  const py = pyUnlocked() && state.python && state.python.revealed;
  const top = state.peakLeagueTier === TOP_TIER;
  // Each row: its label, what it shows, and whether it's been won.
  const rows = [];
  const add = (label, ys) => rows.push({ label, value: years(ys || []), won: (ys || []).length > 0 });
  if (state.gameComplete) rows.push({ label: "🌟 Game complete", value: `<span class="mastered-tag">Year ${state.gameComplete.year}</span>`, won: true });
  if (py) {
    add(`🐍 ${PY_EVENT_NAME}`, state.python.wonYears);
    add("🧹 Clean sweeps (3–0)", t.sweeps);
  }
  if (mobRevealed()) {
    add(`📱 ${MOB_EVENT_NAME}`, m.wonYears);
    add("🧹 Mobile clean sweeps (3–0)", m.sweeps);
  }
  tri.forEach((id) => {
    const E = EVENTS[id], es = evState(id);
    add(`${E.icon} ${E.name}`, es.wonYears);
    if (E.ko) return;
    add(`🧹 ${E.skill.name} clean sweeps`, es.sweeps);
    add(`🔺 ${E.skill.name}: Last One Standing`, es.lastStanding);
  });
  if (top) add("🛡️ Unbeaten seasons", t.unbeaten);
  if (t.completionist) rows.push({ label: "📚 Completionist — every function mastered", value: `<span class="mastered-tag">Year ${t.completionist}</span>`, won: true });
  // Still to do: only the ones not won yet (none left: no section).
  const todo = careerTodo();
  const shown = todo ? rows.filter((r) => !r.won) : rows;
  if (!shown.length) return "";
  return `<div class="modal-section">
      <h3>🏆 ${todo ? "Trophies still to win" : "Trophy cabinet"}</h3>
      ${shown.map((r) => `<div class="kv-row"><span>${r.label}</span><span>${r.value}</span></div>`).join("")}
    </div>`;
}

function openCareer({ keepScroll = false } = {}) {
  const info = getNextMatchInfo();
  let nextSection;
  if (info.kind === "fixture" || info.kind === "playoff") {
    const rival = info.opponentRivalId != null ? findRival(info.opponentRivalId) : null;
    // Their league is only worth saying if it isn't yours (it always is,
    // outside of edge cases) — the record is what tells you something.
    const opponentExtra = rival
      ? `${rival.league !== state.leagueTier ? ` · ${lg(rival.league)}` : ""} · ${wdl(rival.wins, rival.draws, rival.losses)}`
      : "";
    const skillsForMatch = state.activeSkills
      .map((k) => {
        const meta = skillMeta(k);
        return `<div class="kv-row"><span>${meta.icon} ${meta.name}</span><span>${fmt(state.stats.skills[k])}/${skillCap(k)}</span></div>`;
      })
      .join("");
    const matchName = info.kind === "playoff" ? PLAYOFF_ROUND_NAMES[state.playoff.stage] : `Round ${state.roundIndex + 1}/${roundsFor(state.leagueTier)}`;
    const when = info.daysUntil <= 0 ? "today" : daysUntilPhrase(info.daysUntil);
    nextSection = `
      <div class="kv-row"><span>Match</span><span>${matchName} · ${when}</span></div>
      <div class="kv-row"><span>Opponent</span><span>${info.opponentName} · ${info.opponentRating}${opponentExtra}</span></div>
      <div class="kv-row"><span>Win chance</span><span><b>${info.winPct}%</b> · performance ${fmt(performanceScore())}/100</span></div>
      <div class="callout">
        <div class="callout-label">Tested this match</div>
        ${skillsForMatch}
      </div>`;
  } else {
    nextSection = `<p>${info.label}</p>`;
  }

  const seasonWins = state.seasonResults.filter((r) => r.win).length;
  const seasonDraws = state.seasonResults.filter((r) => r.draw).length;
  const seasonPlayed = state.seasonResults.length;
  const tablePos = playerTablePosition();

  let standingsSection = "";
  if (state.lastStandings) {
    const top5 = state.lastStandings.slice(0, 5);
    standingsSection = `
    <div class="modal-section">
      <h3>${state.seasonPhase === "playoffs" || state.seasonPhase === "offseason" ? "This Season" : "Last Season"} — ${lg(state.lastStandingsTier)} Final Standings</h3>
      <p>You finished <b>#${state.lastPlayerPosition}</b> of ${state.lastStandings.length}.</p>
      <ol class="standings-list">
        ${top5.map((t) => `<li class="${t.isPlayer ? "standings-you" : ""}">${t.name}${t.isPlayer ? " (You)" : ""} — ${t.points} pts</li>`).join("")}
      </ol>
    </div>`;
  }

  let playoffSection = "";
  if (state.playoff) {
    const statusText = state.playoff.champion ? "🏆 Champion" : state.playoff.eliminated ? "Eliminated" : PLAYOFF_ROUND_NAMES[state.playoff.stage];
    playoffSection = `
    <div class="modal-section">
      <h3>Playoffs</h3>
      <p>${lg(state.playoff.tier)} · Seed #${state.playoff.playerSeed} of ${playoffSizeFor(state.playoff.tier)} · ${statusText}</p>
    </div>`;
  }

  const pySection = pyUnlocked() && state.python
    ? `<div class="modal-section">
      <h3>🐍 ${PY_EVENT_NAME}</h3>
      <div class="kv-row"><span>🐍 Python</span><span>${fmt(state.stats.skills.python || 0)}/100${xpText(PY_SKILL.key)}</span></div>
      ${PY_COURSE.map((t, i) => `<div class="kv-row"><span>${t.icon} ${t.name}</span><span>${pyMastered().includes(t.name) ? "mastered ✓" : `${fmt(state.python.course[i])}/${pyCourseHours(i)}h`}</span></div>`).join("")}
      <div class="kv-row"><span>🏆 Won</span><span>${state.python.wonYears.length ? state.python.wonYears.map((y) => `Year ${y}`).join(", ") : "not yet"}</span></div>
      <p class="modal-sub">Best of ${PY_GAMES} vs ${PY_RIVAL.name} at the end of a preseason you join (a must in your second year at the top). Python and the course are only trained then.</p>
    </div>`
    : "";
  const mobSection = mobRevealed()
    ? `<div class="modal-section">
      <h3>📱 ${MOB_EVENT_NAME}</h3>
      <div class="kv-row"><span>📱 Mobile Excel</span><span>${fmt(state.stats.skills.mobile || 0)}/100${xpText(MOB_SKILL.key)}</span></div>
      ${MOB_COURSE.map((t, i) => `<div class="kv-row"><span>${t.icon} ${t.name}</span><span>${evMastered("mob").includes(t.name) ? "mastered ✓" : `${fmt(state.mobile.course[i])}/${evCourseHours("mob", i)}h`}</span></div>`).join("")}
      <div class="kv-row"><span>🏆 Won</span><span>${state.mobile.wonYears.length ? state.mobile.wonYears.map((y) => `Year ${y}`).join(", ") : "not yet"}</span></div>
      <div class="kv-row"><span>📅 This preseason</span><span>${state.events && state.events.year === state.year && state.events.options.includes("mob") ? (preseasonEvent() === "mob" ? "joined" : "not joined") : "not on offer"}</span></div>
      <p class="modal-sub">Best of ${PY_GAMES} vs ${MOB_RIVAL_NAME} at the end of a preseason you join — offered from League 4 up after a season without a promotion (and any year at the top from your fourth). Mobile Excel and the course are only trained then.</p>
    </div>`
    : "";
  const triSections = TRI_IDS.filter((id) => evRevealed(id)).map((id) => {
    const E = EVENTS[id], es = evState(id), [A, B] = evRivals(id);
    const offered = state.events && state.events.year === state.year && state.events.options.includes(id);
    return `<div class="modal-section">
      <h3>${E.icon} ${E.name}</h3>
      <div class="kv-row"><span>${E.skill.icon} ${E.skill.name}</span><span>${fmt(state.stats.skills[E.skill.key] || 0)}/100${xpText(E.skill.key)}</span></div>
      ${E.course.map((t, i) => `<div class="kv-row"><span>${t.icon} ${t.name}</span><span>${evMastered(id).includes(t.name) ? "mastered ✓" : `${fmt(es.course[i])}/${evCourseHours(id, i)}h`}</span></div>`).join("")}
      <div class="kv-row"><span>🏆 Won</span><span>${es.wonYears.length ? es.wonYears.map((y) => `Year ${y}`).join(", ") : "not yet"}</span></div>
      <div class="kv-row"><span>📅 This preseason</span><span>${offered ? (preseasonEvent() === id ? "joined" : "not joined") : "not on offer"}</span></div>
      ${E.ko && (es.places || []).length ? `<div class="kv-row"><span>🏅 Finishes</span><span>${es.places.map((p) => `Year ${p.year} ${KO_PLACE[p.place - 1]}`).join(", ")}</span></div>` : ""}
      <p class="modal-sub">${E.ko ? `🧩 A knockout vs ${koRivalNames(id)}` : `🔺 Triangle Series vs ${A ? A.name : ""} and ${B ? B.name : ""}`} at the end of a preseason you join. ${E.skill.name} and the course are only trained then.</p>
    </div>`;
  }).join("");
  const html = `
    ${stickyHeadHtml("Career &amp; Season")}
    <button class="ghost-btn share-btn" id="shareCareerBtn">📤 Share my career</button>
    ${careerViewHtml()}
    ${trophyCabinetHtml()}
    ${retirementSectionHtml()}
    ${newCareerSectionHtml()}
    ${completionSectionHtml()}
    <div class="modal-section">
      <h3>Next Up</h3>
      ${nextSection}
    </div>
    <div class="modal-section">
      <h3>This Season</h3>
      <div class="kv-row"><span>Year ${state.year} · ${lg(state.leagueTier)}</span><span>Played ${seasonPlayed}/${roundsFor(state.leagueTier)}</span></div>
      <div class="kv-row"><span>Record</span><span>${wdl(seasonWins, seasonDraws, seasonPlayed - seasonWins - seasonDraws)}${tablePos ? ` · #${tablePos.pos} of ${tablePos.size}` : ""}</span></div>
      ${state.peakLeagueTier !== state.leagueTier ? `<div class="kv-row"><span>Highest league reached</span><span>${lg(state.peakLeagueTier)}</span></div>` : ""}
      <div class="menu-row" id="viewLeaguesLink"><span>📊 View League Standings</span><span class="arrow">›</span></div>
      <div class="menu-row" id="viewHistoryLink"><span>📜 Match History</span><span class="arrow">›</span></div>
    </div>
    ${playoffSection}
    ${standingsSection}
    <div class="modal-section">
      <h3>Career — ${escapeHtml(state.playerName || "Player")}</h3>
      <div class="kv-row"><span>Rating</span><span>${fmt(state.rank)} · peak ${fmt(state.peakRank)}</span></div>
      ${state.wins !== seasonWins || state.losses !== seasonPlayed - seasonWins - seasonDraws ? `<div class="kv-row"><span>All-time record</span><span>${wdl(state.wins, state.draws, state.losses)}</span></div>` : ""}
    </div>
    <div class="modal-section">
      <h3>Employment</h3>
      ${employmentSectionHtml()}
    </div>
    <div class="modal-section">
      <h3>Skills${!inSeason() ? ` — ${isPreseason() ? "preseason" : "off-season"}: train anything` : ""}${!inTop() && allSevenMastered() ? ` <span class="mastered-tag">· Mastered</span>` : ""}</h3>
      ${inTop() ? `<p class="modal-sub">Your seven case skills are mastered, held at 100 by their experience. Up here it's these three — no coaches, no caps.</p>` : `<div class="menu-row spec-row-career" id="careerSpecs"><span>⭐ Specialisations <span class="menu-note">${(state.specialisations || []).map((k) => skillMeta(k).icon).join(" ")}</span></span><span class="spec-change-btn${(state.specialisations || []).some(specStarMaxed) ? " urgent" : ""}">${(state.specialisations || []).some(specStarMaxed) ? `<span class="star-maxed">⭐</span> ` : ""}Change ›</span></div>
      <p class="modal-sub">⭐ skills can reach ${leagueSkillCap()}, the rest ${leagueSkillCap() - BAL.otherSkillCapGap} (${lg(state.peakLeagueTier)} best). Average ${skillAverage()}.</p>`}
      ${inSeason() ? `<p class="modal-sub skills-legend">🟢 = this week's focus, the only skills you can train and the ones tested in the next match.</p>` : ""}
      ${(inTop() ? TOP_SKILLS : SKILLS).map((sk) => {
        const cap = skillShownCap(sk.key);
        const val = state.stats.skills[sk.key];
        const pct = clamp(val, 0, 100);
        const active = trainableSkills().includes(sk.key);
        const cause = skillShownCapCause(sk.key);
        return `
        <div class="skill-row-detail ${active ? "skill-row-detail-active" : ""}">
          <div class="skill-row-detail-label"><span>${sk.icon} ${sk.name}${specStarHtml(sk.key)}${active ? " 🟢" : ""}</span><span>${fmt(val)}/${cap}${cause ? ` · cap: ${cause}` : ""}${xpText(sk.key)}</span></div>
          <div class="bar"><div class="bar-fill skill" style="width:${pct}%"></div>${lockedZoneHtml(cap, 100)}${xpStripHtml(sk.key)}</div>
        </div>`;
      }).join("")}
    </div>
    ${pySection}
    ${mobSection}
    ${triSections}
    ${eduCareerHtml()}
    <div class="modal-section">
      <h3>Current Stats</h3>
      ${currentStatsHtml()}
    </div>`;
  openModal(html, { ownClose: true, keepScroll, page: { key: "career", reopen: openCareer } });
  wireRetirement();
  $("shareCareerBtn").addEventListener("click", openShareCard);
  document.querySelectorAll("[data-cview]").forEach((b) =>
    b.addEventListener("click", () => {
      try {
        localStorage.setItem(CAREER_VIEW_KEY, b.dataset.cview);
      } catch (e) {
        // not remembered — still switches for now
      }
      openCareer({ keepScroll: true });
    })
  );
  if ($("careerSpecs")) $("careerSpecs").addEventListener("click", () => openSpecialisations());
  $("viewLeaguesLink").addEventListener("click", () => openLeagues(state.leagueTier));
  $("viewHistoryLink").addEventListener("click", () => openHistory());
}

// ---- 📤 Share card: the career so far, as an image ----
// Drawn on a canvas (1080×1350, a portrait post), previewed, then handed to
// the phone's share sheet — or saved where sharing files isn't supported.
const SHARE_W = 1080, SHARE_H = 1350;
function shareCardCanvas() {
  const c = document.createElement("canvas");
  c.width = SHARE_W;
  c.height = SHARE_H;
  const g = c.getContext("2d");
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif';
  const col = { bg: "#0b1220", card: "#131c2e", card2: "#1a2438", border: "#263149", text: "#e7edf7", dim: "#93a1bd", accent: "#34d0a0", warn: "#ffb020" };
  const font = (w, px) => (g.font = `${w} ${px}px ${FONT}`);
  const text = (s, x, y, { w = 600, px = 32, color = col.text, align = "left", max } = {}) => {
    font(w, px);
    g.fillStyle = color;
    g.textAlign = align;
    g.textBaseline = "alphabetic";
    let str = String(s);
    if (max) while (str.length > 1 && g.measureText(str).width > max) str = str.slice(0, -2) + "…";
    g.fillText(str, x, y);
  };
  const box = (x, y, w, h, r, fill, stroke) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = 2;
      g.stroke();
    }
  };
  // Background with a soft accent glow.
  g.fillStyle = col.bg;
  g.fillRect(0, 0, SHARE_W, SHARE_H);
  const glow = g.createRadialGradient(SHARE_W * 0.85, 0, 0, SHARE_W * 0.85, 0, 700);
  glow.addColorStop(0, "rgba(52,208,160,0.22)");
  glow.addColorStop(1, "rgba(52,208,160,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, SHARE_W, SHARE_H);

  const P = 64;
  // Header.
  text("CELLOG", P, 110, { w: 900, px: 64, color: col.text });
  text("the spreadsheet slog", P, 152, { w: 500, px: 28, color: col.dim });
  text(`Year ${state.year}`, SHARE_W - P, 110, { w: 800, px: 44, color: col.accent, align: "right" });
  text(`Day ${state.day}`, SHARE_W - P, 152, { w: 500, px: 28, color: col.dim, align: "right" });

  // Who and where.
  const emp = state.employment;
  const role = state.retired ? "🏖️ Retired" : emp.status === "pro" ? "🏆 Pro" : emp.status === "employed" ? "💼 Employed" : "🔍 Job hunting";
  text(state.playerName || "Player", P, 260, { w: 900, px: 76, max: SHARE_W - 2 * P });
  text(`${state.retired ? "Invitationals only" : lg(state.leagueTier)} · ${PHASE_NAMES[state.seasonPhase] || state.seasonPhase} · ${role}`, P, 314, { w: 600, px: 34, color: col.dim, max: SHARE_W - 2 * P });

  // Four headline tiles.
  const tp = playerTablePosition();
  const rec = seasonRecord();
  const tiles = [
    ["🏆 Rating", fmt(state.rank), `best ${fmt(state.peakRank)}`],
    ["📊 Table", tp ? `#${tp.pos}` : "—", tp ? `of ${tp.size}${tp.final ? " · final" : ""}` : "no table yet"],
    ["📋 Season", wdl(rec.wins, rec.draws, rec.losses), `Year ${state.year}`],
    ["📈 Complete", `${completionPct()}%`, "of the game"],
  ];
  const tw = (SHARE_W - 2 * P - 3 * 20) / 4;
  tiles.forEach(([label, big, small], i) => {
    const x = P + i * (tw + 20), y = 360;
    box(x, y, tw, 170, 24, col.card, col.border);
    text(label, x + 24, y + 46, { w: 600, px: 26, color: col.dim, max: tw - 40 });
    text(big, x + 24, y + 110, { w: 850, px: 52, max: tw - 40 });
    text(small, x + 24, y + 148, { w: 500, px: 24, color: col.dim, max: tw - 40 });
  });

  // Skills.
  const keys = playSkillKeys();
  // Rows close up for seven skills, spread out for the top tier's three.
  const sy = 560, row = keys.length > 4 ? 62 : 74;
  box(P, sy, SHARE_W - 2 * P, 76 + keys.length * row, 24, col.card, col.border);
  text(inTop() ? `${TOP_LEAGUE_NAME} skills` : "Skills", P + 32, sy + 56, { w: 800, px: 32 });
  text(`average ${fmt(keys.reduce((a, k) => a + (state.stats.skills[k] || 0), 0) / keys.length)}`, SHARE_W - P - 32, sy + 56, { w: 500, px: 26, color: col.dim, align: "right" });
  keys.forEach((k, i) => {
    const m = skillMeta(k), v = state.stats.skills[k] || 0, y = sy + 112 + i * row;
    text(`${m.icon} ${m.name}${isSpecialisation(k) ? " ⭐" : ""}`, P + 32, y, { w: 600, px: 30, max: 420 });
    const bx = P + 470, bw = SHARE_W - 2 * P - 470 - 120;
    box(bx, y - 24, bw, 22, 11, col.card2);
    if (v > 0) box(bx, y - 24, Math.max(22, (bw * Math.min(100, v)) / 100), 22, 11, col.accent);
    text(fmt(v), SHARE_W - P - 32, y, { w: 800, px: 30, align: "right" });
  });

  // Bottom tiles.
  const by = sy + 76 + keys.length * row + 24;
  const bottom = [
    ["📋 All-time", wdl(state.wins, state.draws, state.losses)],
    ["💰 Cash", `$${fmtCashShort(state.cash)}`],
    ["🪜 Peak", state.peakLeagueTier === TOP_TIER ? "Titan" : `League ${state.peakLeagueTier}`],
  ];
  if (eduOn()) bottom.push(["📘 Mastered", `${eduMasteredCount(eduAvailable())}/${eduAvailable().length}`]);
  if (state.gameComplete) bottom.push(["🌟 Finished", `Year ${state.gameComplete.year}`]);
  const shown = bottom.slice(0, 4);
  const bw2 = (SHARE_W - 2 * P - (shown.length - 1) * 20) / shown.length;
  const bh = Math.min(150, SHARE_H - by - 100);
  shown.forEach(([label, val], i) => {
    const x = P + i * (bw2 + 20);
    box(x, by, bw2, bh, 24, col.card, col.border);
    text(label, x + 24, by + 50, { w: 600, px: 26, color: col.dim, max: bw2 - 40 });
    text(val, x + 24, by + 106, { w: 800, px: 40, max: bw2 - 40 });
  });

  // Footer.
  text("Play free at cellog.vercel.app", SHARE_W / 2, SHARE_H - 48, { w: 700, px: 30, color: col.accent, align: "center" });
  return c;
}
function openShareCard() {
  const canvas = shareCardCanvas();
  const url = canvas.toDataURL("image/png");
  const name = `cellog-${(state.playerName || "career").replace(/[^A-Za-z0-9]+/g, "-")}-year${state.year}.png`;
  const caption = `My CELLOG career: Year ${state.year}, ${state.retired ? "retired" : lg(state.leagueTier)}, rating ${fmt(state.rank)}. Play at https://cellog.vercel.app`;
  openModal(`
    ${stickyHeadHtml("📤 Share my career")}
    <img class="share-preview" src="${url}" alt="Your CELLOG career card" />
    <button class="primary-btn" id="shareGo">📤 Share…</button>
    <a class="ghost-btn share-save" id="shareSave" href="${url}" download="${name}">💾 Save image</a>
    <p class="modal-sub">Sharing sends the picture only — your save stays on this device.</p>`, { ownClose: true, page: { key: "share", reopen: openShareCard } });
  canvas.toBlob((blob) => {
    const file = blob && typeof File !== "undefined" ? new File([blob], name, { type: "image/png" }) : null;
    const canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
    const go = $("shareGo");
    if (!go) return;
    if (!canShare) {
      // No share sheet here (most desktops): saving is the way.
      go.remove();
      $("shareSave").className = "primary-btn share-save";
      return;
    }
    go.addEventListener("click", () => {
      navigator.share({ files: [file], title: "My CELLOG career", text: caption }).catch(() => {});
    });
  }, "image/png");
}

function leagueTableHtml(tier) {
  let standings;
  let noteText;
  let isSnapshot = false;
  if (state.roundIndex >= roundsFor(tier) && state.leagueStandings[tier]) {
    // Season over: read the snapshot taken at round 39. Rebuilding from the
    // rivals' live league field would be wrong once promotion has moved them.
    standings = state.leagueStandings[tier];
    noteText = "Final standings";
    isSnapshot = true;
  } else if (state.roundIndex > 0) {
    // Live: every league's round-robin resolves in lockstep every week, so
    // this is a real "right now" snapshot, not just a post-season report.
    standings = buildStandingsFromPoints(tier);
    noteText = `Live — through round ${state.roundIndex}/${roundsFor(tier)}`;
  } else if (state.leagueStandings[tier]) {
    standings = state.leagueStandings[tier];
    noteText = "Last season's final standings";
    isSnapshot = true;
  } else {
    return `<p class="modal-sub">Not yet available — this table fills in once this league's first round resolves.</p>`;
  }
  // League 1 is already the top — no promotion zone. League 5 is already
  // the bottom — no relegation zone. Matches applyPromotionRelegation()'s
  // own tier > 1 / tier < leagueCount gating exactly. Only the top 3 are
  // guaranteed; the 4th spot goes to the playoff champion, marked once known.
  const showPromo = tier > 1;
  const showReleg = tier !== TOP_TIER && tier < BAL.leagueCount;
  const champ = isSnapshot && state.playoffChampions ? state.playoffChampions[tier] : null;
  // Each row's W–D–L and form come from the stored results; an older
  // snapshot without them falls back to W = points ÷ 3 (no draws then).
  const played = isSnapshot ? roundsFor(tier) : Math.min(state.roundIndex, roundsFor(tier));
  const pSize = playoffSizeFor(tier);
  const recFor = (t) => t.rec || { w: Math.floor(t.points / BAL.winPoints), d: 0, l: played - Math.floor(t.points / BAL.winPoints), form: [] };
  const formHtml = (f) => f.map((x) => `<i class="f-${x.toLowerCase()}" title="${x === "W" ? "Win" : x === "D" ? "Draw" : "Loss"}"></i>`).join("");
  const rows = standings
    .map((t, i) => {
      const pos = i + 1;
      const isChamp = isSameEntry(t, champ);
      const zone =
        showPromo && (pos <= BAL.promotionTablePlaces || isChamp)
          ? "zone-promo"
          : showReleg && pos > standings.length - BAL.relegationCount
          ? "zone-releg"
          : "";
      const playoff = pos <= pSize ? "zone-playoff" : "";
      // Dashed divider straight after the last qualifying place.
      const cutLine = pos === pSize ? `<div class="league-cutline">Playoff line — top ${pSize} qualify</div>` : "";
      return `
      <div class="league-row ${zone} ${playoff} ${t.isPlayer ? "league-row-you" : ""}" ${!t.isPlayer && t.rivalId != null ? `data-rival="${t.rivalId}"` : ""}>
        <span class="league-pos">${pos}</span>
        <span class="league-name">${isChamp ? "🏆 " : ""}${t.name}${t.isPlayer ? " (You)" : ""}</span>
        <span class="league-wl">${wdl(recFor(t).w, recFor(t).d, recFor(t).l)}</span>
        <span class="league-form">${formHtml(recFor(t).form)}</span>
      </div>${cutLine}`;
    })
    .join("");
  // Each dot and its label are one unit, so a wrap never strands a dot.
  const legendItem = (cls, text) => `<span class="legend-item"><span class="legend-dot ${cls}"></span>${text}</span>`;
  const legendParts = [legendItem("legend-playoff", `Playoffs (top ${pSize})`)];
  if (showPromo) legendParts.push(legendItem("legend-promo", `Promoted (top ${BAL.promotionTablePlaces} + 🏆 champion)`));
  if (showReleg) legendParts.push(legendItem("legend-releg", `Relegated (bottom ${BAL.relegationCount})`));
  // Above the table (which scrolls on its own), so it's never cut off.
  const legend = legendParts.length ? `<p class="modal-sub league-legend">${legendParts.join("")}</p>` : "";
  return `
    <p class="modal-sub">${noteText}</p>
    ${legend}
    <p class="modal-sub league-sort">Most wins first. Level → head-to-head between them, then rating. Form: last 5, newest right.</p>
    <div class="league-table-header">
      <span class="league-pos">#</span>
      <span class="league-name">Name</span>
      <span class="league-wl">${standings.some((t) => recFor(t).d) ? "W–D–L" : "W–L"}</span>
      <span class="league-form">Form</span>
    </div>
    <div class="league-table">${rows}</div>`;
}

function openLeagues(startTier) {
  const html = `
    <h2>Leagues</h2>
    <div class="league-tabs" id="leagueTabs">
      ${state.peakLeagueTier === TOP_TIER ? "" : `<span class="league-tab-dot" aria-hidden="true"></span>`}${tabTiers()
        .map(
          (t) =>
            `<button class="league-tab ${t === startTier ? "active" : ""}" data-tier="${t}">${tabLabel(t)}${t === state.leagueTier ? " (You)" : ""}</button>`
        )
        .join("")}
    </div>
    <div class="menu-row" id="leaguesHistoryLink"><span>📜 Results by round</span><span class="arrow">›</span></div>
    <div id="leagueTableContainer">${leagueTableHtml(startTier)}</div>`;
  let shownTier = startTier;
  openModal(html, { page: { key: "leagues", reopen: () => openLeagues(shownTier) } });
  $("leaguesHistoryLink").addEventListener("click", () => openHistory({ tab: "league", view: { tier: shownTier } }));
  // Tap a rival in the table to see their season (delegated: the table is
  // rebuilt whenever the tab changes).
  $("leagueTableContainer").addEventListener("click", (e) => {
    const row = e.target.closest("[data-rival]");
    if (row) openRival(Number(row.dataset.rival));
  });
  document.querySelectorAll(".league-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".league-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const tier = Number(btn.getAttribute("data-tier"));
      shownTier = tier;
      $("leagueTableContainer").innerHTML = leagueTableHtml(tier);
    });
  });
}


/* ---------------------------------------------------------------------- */
/* Match History + rival pages                                            */
/* ---------------------------------------------------------------------- */
function historyName(id) {
  if (id === HISTORY_PLAYER_ID) return `${escapeHtml(state.playerName || "You")} (You)`;
  const r = findRival(id);
  return r ? r.name : "Unknown";
}
function historyNameLink(id) {
  if (id === HISTORY_PLAYER_ID) return `<b>${historyName(id)}</b>`;
  return `<button class="link-name" data-rival="${id}">${historyName(id)}</button>`;
}
// "R16 → QF → SF → Final" for this game length.
function playoffFormatText() {
  return playerStages().map((k) => (k === "f" ? "Final" : roundShort(PLAYOFF_ROUND_NAMES[k]))).join(" → ");
}
function roundKeyLabel(key) {
  return PLAYOFF_ROUND_NAMES[key] || `Round ${key}`;
}
function roundShort(label) {
  if (!label) return "";
  const m = label.match(/^Round (\d+)/);
  if (m) return `R${m[1]}`;
  return { "Round of 16": "R16", Quarterfinal: "QF", Semifinal: "SF", Final: "F" }[label] || label;
}

// ---- Shared results list (My matches and every rival's page) ----
// Columns: Rd · W/L · #N Opponent · their Rating · rating +/− · own Pos.
// #N and Pos are table positions going into the match (playoffs: the final
// table), rebuilt from the stored league results.
function resultsListHtml(rows) {
  const head = `<div class="hist-row res2-row up-head"><span>Rd</span><span></span><span>Opponent</span><span>Rating</span><span>+/−</span><span>Pos</span></div>`;
  const body = rows
    .map((r) => `<div class="hist-row res2-row ${r.cls || ""}" ${r.attrs || ""}>
        <span class="hist-round">${r.round}</span>
        <span class="hist-wl ${r.win ? "win" : r.draw ? "draw" : "loss"}">${r.win ? "W" : r.draw ? "D" : "L"}</span>
        <span class="hist-opp">${r.oppPos ? `<span class="hist-pos">#${r.oppPos}</span> ` : ""}${r.oppName}</span>
        <span class="hist-score">${r.oppRating != null ? fmt(r.oppRating) : ""}</span>
        <span class="hist-delta ${deltaClass(r.delta || 0)}">${r.delta != null ? signedNum(r.delta) : ""}</span>
        <span class="up-pos">${r.ownPos ? `#${r.ownPos}` : ""}</span>
      </div>`)
    .join("");
  return `<div class="hist-list">${head}${body}</div>`;
}
const RESULTS_NOTE = `<p class="modal-sub">#N and Pos = table positions going into the match (playoffs: the final table). Rating = the opponent's going in; +/− = the rating change from the match.</p>`;
function resultsSummaryHtml({ league, rating, season, pos, allTime }) {
  return `<div class="modal-section">
      <div class="kv-row"><span>League</span><span>${lg(league)}</span></div>
      <div class="kv-row"><span>Rating</span><span>${fmt(rating)}</span></div>
      <div class="kv-row"><span>This season</span><span>${season}${pos ? ` · #${pos} in the table` : ""}</span></div>
      <div class="kv-row"><span>All-time record</span><span>${allTime}</span></div>
    </div>`;
}
// Cached table rebuilds for one render.
function tableLookup() {
  const cache = new Map();
  return (year, tier, key, id) => {
    if (tier == null || key == null) return null;
    const k = `${year}|${tier}|${key}`;
    if (!cache.has(k)) cache.set(k, tablePositionsBefore(year, tier, key));
    const t = cache.get(k);
    return t && t.has(id) ? t.get(id) : null;
  };
}
function roundKeyFromLabel(label) {
  const m = /^Round (\d+)/.exec(label || "");
  if (m) return m[1];
  return Object.keys(PLAYOFF_ROUND_NAMES).find((k) => PLAYOFF_ROUND_NAMES[k] === label) || null;
}

function myMatchesHtml() {
  const mine = ensureHistory().mine;
  const rec = seasonRecord();
  const summary = resultsSummaryHtml({
    league: state.leagueTier,
    rating: state.rank,
    season: wdl(rec.wins, rec.draws, rec.losses),
    pos: currentTablePositions(state.leagueTier).get(HISTORY_PLAYER_ID),
    allTime: wdl(state.wins, state.draws, state.losses),
  });
  if (!mine.length) return `${summary}<p class="modal-sub">No matches played yet. Every match you play from now on is kept here — tap one to see its full result again.</p>`;
  const posAt = tableLookup();
  // Older results didn't store the rival's id — names are unique.
  const oppId = (m) => {
    if (m.opponentRivalId != null) return m.opponentRivalId;
    const r = state.rivals.find((x) => x.name === m.opponentName);
    return r ? r.id : null;
  };
  const years = [...new Set(mine.map((m) => m.year))].sort((a, b) => b - a);
  const sections = years
    .map((y) => {
      const list = mine.map((m, i) => ({ m, i })).filter((x) => x.m.year === y).reverse();
      const w = list.filter((x) => x.m.win).length, d = list.filter((x) => x.m.draw).length;
      const tiers = [...new Set(list.map((x) => x.m.tier).filter(Boolean))];
      const rows = list.map(({ m, i }) => {
        const key = roundKeyFromLabel(m.roundLabel);
        return {
          round: roundShort(m.roundLabel),
          win: m.win,
          draw: m.draw,
          oppName: m.opponentName || "?",
          oppPos: posAt(y, m.tier, key, oppId(m)),
          oppRating: m.opponentRating,
          delta: m.ratingAfter != null ? m.ratingAfter - m.rankBefore : null,
          ownPos: posAt(y, m.tier, key, HISTORY_PLAYER_ID),
          cls: m.legacy ? "hist-legacy" : "",
          attrs: m.legacy ? "" : `data-mi="${i}"`,
        };
      });
      const legacyNote = list.some((x) => x.m.legacy) ? `<p class="modal-sub">Greyed matches keep just the score: full results are kept for the last ${BAL.fullResultSeasons} seasons.</p>` : "";
      return `<div class="modal-section">
        <h3>Year ${y}${tiers.length ? ` · ${tiers.map(lg).join(" → ")}` : ""} · ${wdl(w, d, list.length - w - d)}</h3>
        ${resultsListHtml(rows)}${legacyNote}
      </div>`;
    })
    .join("");
  return `${summary}${sections}${RESULTS_NOTE}<p class="modal-sub">Tap a match to see its full result.</p>`;
}

// Which season / league / round the League results tab shows by default:
// your league, the latest round with results.
function defaultLeagueView(view = {}) {
  const league = ensureHistory().league;
  const years = Object.keys(league).map(Number).sort((a, b) => b - a);
  const year = view.year != null && league[view.year] ? view.year : years[0];
  if (year == null) return null;
  const tiers = league[year];
  // Default to the league you played in that season (you may have been
  // promoted or relegated since), else your current one.
  const playedIn = Object.keys(tiers).map(Number).find((t) => Object.values(tiers[t]).some((rs) => rs.some((x) => x[0] === HISTORY_PLAYER_ID || x[1] === HISTORY_PLAYER_ID)));
  const tier = view.tier && tiers[view.tier] ? view.tier : playedIn || (tiers[state.leagueTier] ? state.leagueTier : Number(Object.keys(tiers)[0]));
  const keys = historyRoundKeys().filter((k) => tiers[tier] && tiers[tier][k]);
  const round = view.round && keys.includes(view.round) ? view.round : keys[keys.length - 1];
  return { year, tier, round, years, keys };
}

// Table positions right now for a tier: live during the regular season,
// otherwise the last final table (which also covers the playoffs and the
// offseason). Keyed by rival id, with the player as HISTORY_PLAYER_ID.
function currentTablePositions(tier) {
  let standings = null;
  if (state.seasonPhase === "regular" && state.roundIndex > 0) standings = buildStandingsFromPoints(tier);
  else if (state.seasonPhase !== "preseason" && state.leagueStandings && state.leagueStandings[tier]) standings = state.leagueStandings[tier];
  const pos = new Map();
  if (standings) standings.forEach((e, i) => pos.set(e.isPlayer ? HISTORY_PLAYER_ID : e.rivalId, i + 1));
  return pos;
}

function leagueResultsHtml(view) {
  const v = defaultLeagueView(view);
  if (!v) return `<p class="modal-sub">No results yet. Every match in all 5 leagues is recorded from now on — this season and last are kept.</p>`;
  const league = ensureHistory().league;
  const results = (league[v.year][v.tier] && league[v.year][v.tier][v.round]) || [];
  const idx = v.keys.indexOf(v.round);
  const yearPills = v.years.length > 1
    ? `<div class="league-tabs">${v.years.map((y) => `<button class="league-tab ${y === v.year ? "active" : ""}" data-hyear="${y}">Year ${y}${y === state.year ? " (now)" : ""}</button>`).join("")}</div>`
    : "";
  const tierTabs = `<div class="league-tabs">${tabTiers()
    .map((t) => `<button class="league-tab ${t === v.tier ? "active" : ""}" data-htier="${t}" ${league[v.year][t] ? "" : "disabled"}>${tabLabel(t)}</button>`)
    .join("")}</div>`;
  const stepper = `<div class="round-stepper">
      <button class="icon-btn" data-hround="${idx > 0 ? v.keys[idx - 1] : ""}" ${idx > 0 ? "" : "disabled"} aria-label="Previous round">◀</button>
      <span>${roundKeyLabel(v.round)}</span>
      <button class="icon-btn" data-hround="${idx < v.keys.length - 1 ? v.keys[idx + 1] : ""}" ${idx < v.keys.length - 1 ? "" : "disabled"} aria-label="Next round">▶</button>
    </div>`;
  // This season's table position now, in front of each name.
  const positions = v.year === state.year ? currentTablePositions(v.tier) : new Map();
  const posTag = (id) => (positions.has(id) ? `<span class="res-pos">#${positions.get(id)}</span> ` : "");
  const rows = results
    .map(([w, l, wr, lr]) => `<div class="res-row ${w === HISTORY_PLAYER_ID || l === HISTORY_PLAYER_ID ? "res-you" : ""}">
        <span class="res-side">${posTag(w)}${historyNameLink(w)} <span class="res-rt">${wr}</span></span>
        <span class="res-beat">beat</span>
        <span class="res-side">${posTag(l)}${historyNameLink(l)} <span class="res-rt">${lr}</span></span>
      </div>`)
    .join("");
  return `${yearPills}${tierTabs}${stepper}
    <div class="res-list">${rows}</div>
    <p class="modal-sub">${positions.size ? "#N is each player's table position now; ratings" : "Ratings"} are as they stood going into the match. Tap a name to see that rival's season.</p>`;
}

// Upcoming matches: the rest of the regular season (or the whole schedule in
// preseason), then your path through the playoff bracket once it starts.
function upcomingHtml() {
  const s = state;
  // This week's match is judged on this week's focus skills; later ones,
  // whose focus isn't revealed yet, on all 7.
  const winPct = (entry, known) => oddsPct(winProbabilityAgainst(entry, known ? state.activeSkills : playSkillKeys()));
  const row = (round, name, rivalId, rating, pos, next, entry = null) => `
    <div class="hist-row up-row${next ? " up-next" : ""}" ${rivalId != null ? `data-rival="${rivalId}"` : ""}>
      <span class="hist-round">${round}</span>
      <span class="hist-opp">${name}</span>
      <span class="hist-score">${rating != null ? fmt(rating) : ""}</span>
      <span class="up-pos">${pos ? `#${pos}` : ""}</span>
      <span class="up-pct">${entry ? `${winPct(entry, next)}%` : ""}</span>
    </div>`;
  const head = `<div class="hist-row up-row up-head"><span>Rd</span><span>Opponent</span><span>Rating</span><span>Table</span><span>Win</span></div>`;

  if (s.seasonPhase === "preseason" || s.seasonPhase === "regular") {
    const positions = {};
    if (s.seasonPhase === "regular" && s.roundIndex > 0) buildStandingsFromPoints(s.leagueTier).forEach((e, i) => e.rivalId != null && (positions[e.rivalId] = i + 1));
    const from = s.seasonPhase === "regular" ? s.roundIndex : 0;
    const left = s.schedule.slice(from);
    if (!left.length) return `<p class="modal-sub">The regular season is wrapping up.</p>`;
    const days = s.seasonPhase === "regular" ? BAL.roundIntervalDays - s.phaseDay : BAL.preseasonDays - s.phaseDay + BAL.roundIntervalDays;
    const rows = left.map((f, i) => (f.bye ? row(`R${from + i + 1}`, f.name, null, null, null, false, null) : row(`R${from + i + 1}`, f.name, f.rivalId, liveOpponentRating(f), positions[f.rivalId], s.seasonPhase === "regular" && i === 0, f))).join("");
    return `<div class="modal-section">
      <h3>Year ${s.year} · ${lg(s.leagueTier)} · ${left.length} to play</h3>
      <p class="modal-sub">Next match ${days <= 0 ? "today" : daysUntilPhrase(days)}. Top ${playoffSizeFor(state.leagueTier)} reach the playoffs.</p>
      <div class="hist-list">${head}${rows}</div>
      <p class="modal-sub">Win chances use everyone's rating and skills today, so they'll move as the season goes. Each week's focus skills are revealed when that week starts — until then a match is judged on all 7.</p>
    </div>${s.seasonPhase === "preseason" && s.lastStandingsTier ? playoffBracketHtml(s.lastStandingsTier, s.year - 1) : ""}`;
  }

  if (s.seasonPhase === "playoffs" && s.playoff && !s.playoff.eliminated && !s.playoff.champion) {
    const p = s.playoff;
    const stages = playerStages();
    const at = stages.indexOf(p.stage);
    const teams = p.currentRound;
    const idx = teams.findIndex((t) => t.isPlayer);
    const days = BAL.roundIntervalDays - s.phaseDay;
    const finalPos = currentTablePositions(p.tier);
    const posOf = (t) => finalPos.get(t.isPlayer ? HISTORY_PLAYER_ID : t.rivalId);
    const rows = [];
    for (let j = 0; at + j < stages.length && idx >= 0; j++) {
      // Round j ahead: your opponent comes from the other half of your block
      // of 2^(j+1) teams in this bracket.
      const size = 2 ** (j + 1);
      const start = Math.floor(idx / size) * size;
      const mine = Math.floor(idx / (size / 2));
      const pool = teams.slice(start, start + size).filter((_, k) => Math.floor((start + k) / (size / 2)) !== mine);
      const label = PLAYOFF_ROUND_NAMES[stages[at + j]];
      const short = roundShort(label);
      if (pool.length === 1) {
        const o = pool[0];
        rows.push(row(short, o.name, o.rivalId, liveOpponentRating(o), posOf(o), j === 0, o));
      } else if (pool.length) {
        const fav = pool.slice().sort((a, b) => liveOpponentRating(b) - liveOpponentRating(a))[0];
        const who = pool.length === 2 ? `${pool[0].name} (#${posOf(pool[0])}) or ${pool[1].name} (#${posOf(pool[1])})` : `one of ${pool.length} — favourite ${fav.name} (#${posOf(fav)})`;
        rows.push(row(short, `<span class="up-tbd">${who}</span>`, null, null, null, false));
      }
    }
    return `<div class="modal-section">
      <h3>Year ${s.year} · ${lg(p.tier)} playoffs · seed #${p.playerSeed}</h3>
      <p class="modal-sub">${PLAYOFF_ROUND_NAMES[p.stage]} ${days <= 0 ? "today" : daysUntilPhrase(days)}. Single elimination — lose and you're out.</p>
      <div class="hist-list">${head}${rows.join("")}</div>
      <p class="modal-sub">Table = where each finished the regular season. Later rounds depend on who wins in the rest of the bracket.</p>
    </div>
    ${playoffBracketHtml(p.tier, s.year)}`;
  }

  // Once your playoffs are over (or you missed them), the bracket still
  // shows how your league's knockout played out.
  const bracket = s.seasonPhase === "playoffs" || s.seasonPhase === "offseason" ? playoffBracketHtml(s.lastStandingsTier, s.year) : "";
  const why =
    s.seasonPhase === "playoffs"
      ? s.playoff && s.playoff.champion ? "You're the champion — no more matches this season." : "You're out of the playoffs — no more matches this season."
      : "No matches until next season.";
  return `<p class="modal-sub">${why} The new schedule appears here once Year ${s.seasonPhase === "offseason" ? s.year + 1 : s.year} starts.</p>${bracket}`;
}

// The whole knockout for a league, rebuilt from its final table (the seeds)
// and the recorded playoff results — nothing extra is saved for it.
function playoffBracket(tier, year) {
  const standings = state.leagueStandings && state.leagueStandings[tier];
  if (!standings || standings.length < playoffSizeFor(tier)) return null;
  const results = ((ensureHistory().league[year] || {})[tier]) || {};
  const idOf = (t) => (t.isPlayer ? HISTORY_PLAYER_ID : t.rivalId);
  const seeded = (t) => t && { ...t, seed: standings.indexOf(t) + 1 };
  let teams = seedBracket(standings).map(seeded);
  const rounds = [];
  let prev = null;
  playoffStages(tier).forEach((stage) => {
    const played = results[stage] || [];
    const matches = [];
    for (let i = 0; i < teams.length; i += 2) {
      const a = teams[i], b = teams[i + 1];
      let winner = null;
      if (a && b) {
        const r = played.find(([w, l]) => (w === idOf(a) && l === idOf(b)) || (w === idOf(b) && l === idOf(a)));
        if (r) winner = r[0] === idOf(a) ? a : b;
      }
      // Where an empty slot's team will come from (the previous round's match).
      const from = (k) => (prev ? prev[k] : null);
      matches.push({ a, b, winner, fromA: from(i), fromB: from(i + 1) });
    }
    rounds.push({ stage, matches });
    prev = matches;
    teams = matches.map((m) => m.winner);
  });
  return rounds;
}

function playoffBracketHtml(tier, year) {
  const rounds = playoffBracket(tier, year);
  if (!rounds) return "";
  const slot = (t, from, m) => {
    if (!t) {
      const src = from && from.a && from.b ? `#${from.a.seed} / #${from.b.seed}` : "TBD";
      return `<div class="br-team br-tbd">${src === "TBD" ? "TBD" : `Winner ${src}`}</div>`;
    }
    const cls = [m.winner ? (m.winner === t ? "br-win" : "br-out") : "", t.isPlayer ? "br-you" : ""].join(" ");
    const name = t.isPlayer ? `${escapeHtml(state.playerName || "You")} (You)` : t.name;
    return `<div class="br-team ${cls}" ${!t.isPlayer && t.rivalId != null ? `data-rival="${t.rivalId}"` : ""}><span class="br-seed">#${t.seed}</span><span class="br-name">${name}</span>${m.winner === t ? `<span class="br-tick">✓</span>` : ""}</div>`;
  };
  const champ = rounds[rounds.length - 1].matches[0].winner;
  const roundsHtml = rounds
    .map(
      (r) => `<div class="br-round">
        <div class="br-round-name">${PLAYOFF_ROUND_NAMES[r.stage]}</div>
        <div class="br-grid ${r.matches.length === 1 ? "br-grid-one" : ""}">${r.matches
          .map((m, i) => `<div class="br-match">${slot(m.a, m.fromA, m)}${slot(m.b, m.fromB, m)}</div>`)
          .join("")}</div>
      </div>`
    )
    .join("");
  return `<div class="modal-section">
    <h3>Year ${year} · ${lg(tier)} playoff bracket</h3>
    ${champ ? `<p class="modal-sub">🏆 Champion: <b>${champ.isPlayer ? "You!" : champ.name}</b></p>` : ""}
    ${roundsHtml}
    <p class="modal-sub"># = seed (final table position). Tap a name for their season.</p>
  </div>`;
}

// 🏆 The playoffs, round by round (the 🏅 button while you're in them):
// played matches as "beat", the rest as "vs" with each side's win chance,
// and slots still to be decided as "Winner #a / #b".
// A rival-vs-rival match's chance, on the same model resolveNpcMatch plays
// it with (performance, the focus-skill edge, logistic luck).
function npcWinProb(A, B) {
  const keys = npcFocusKeys(A);
  const edge = (rivalFocusAverage(A, keys) - rivalFocusAverage(B, keys)) * matchWeights().edge;
  const d = matchBase(rivalPerformance(A)) + Math.max(0, edge) - (matchBase(rivalPerformance(B)) + Math.max(0, -edge));
  return 1 / (1 + Math.pow(10, -d / matchWeights().luck));
}
// 👪 Support is on in weeks with a match of yours: the regular season, your
// playoffs, and the whole preseason leading into an invitational's games.
function supportActive() {
  if (state.seasonPhase === "regular") return true;
  if (state.seasonPhase === "playoffs") return playoffsLive();
  if (isPreseason()) {
    return !!supportEventGame();
  }
  return false;
}
// The invitational's next game — its number and how far off — without the
// win chance nextEventGame() works out (that would ask Support again).
function supportEventGame() {
  const id = preseasonEvent();
  if (!id || !EVENTS[id]) return null;
  const es = evState(id);
  if (!es) return null;
  let n;
  if (EVENTS[id].ko) {
    const sr = es.series && es.series.year === state.year && es.series.ko ? es.series : null;
    if (sr && sr.done) return null;
    n = sr && sr.semi ? 3 : 2;
  } else if (EVENTS[id].tri) {
    const sr = es.series && es.series.year === state.year && es.series.tri ? es.series : null;
    if (sr && sr.final) return null;
    n = (sr ? sr.you.length : 0) + 1;
  } else {
    const sr = es.series && es.series.year === state.year ? es.series : { you: 0, opp: 0 };
    n = sr.you + sr.opp + 1;
  }
  if (n > PY_GAMES) return null;
  return { id, n, daysUntil: BAL.preseasonDays - PY_GAMES + n - state.phaseDay };
}
// The pressure floor (the least the bad part can shrink to) for your next match.
function supportFloor() {
  const F = BAL.supportFloors;
  if (isPreseason()) {
    const g = supportEventGame();
    return g ? F.event[clamp(g.n, 1, F.event.length) - 1] : F.regular;
  }
  if (state.seasonPhase === "playoffs") return state.playoff && state.playoff.stage === "f" ? F.final : F.playoffs;
  return F.regular;
}
// This match's chance of a good day (%), floor applied.
function supportGood() {
  const g = (state.support && state.support.good) || 50;
  return Math.min(g + supportBonus(), 100 - supportFloor());
}
function playoffsLive() {
  return state.seasonPhase === "playoffs" && state.playoff && !state.playoff.eliminated && !state.playoff.champion;
}
function openPlayoffs(view = {}) {
  const year = state.year;
  const tiers = tabTiers().filter((t) => playoffBracket(t, year));
  const tier = view.tier != null && tiers.includes(view.tier) ? view.tier : state.playoff ? state.playoff.tier : tiers[0];
  const rounds = playoffBracket(tier, year) || [];
  const stages = rounds.map((r) => r.stage);
  // The round being played now: the first with a match still to play.
  const live = rounds.findIndex((r) => r.matches.some((m) => !m.winner));
  const at = view.stage && stages.includes(view.stage) ? stages.indexOf(view.stage) : live >= 0 ? live : stages.length - 1;
  const r = rounds[at];
  const played = ((ensureHistory().league[year] || {})[tier] || {})[r ? r.stage : ""] || [];
  const idOf = (t) => (t.isPlayer ? HISTORY_PLAYER_ID : t.rivalId);
  const ratingOf = (t) => {
    const rec = played.find(([w, l]) => w === idOf(t) || l === idOf(t));
    if (rec) return rec[0] === idOf(t) ? rec[2] : rec[3];
    return Math.round(t.isPlayer ? state.rank : (findRival(t.rivalId) || {}).rating || 0);
  };
  const side = (t) => `<span class="res-side"><span class="res-pos">#${t.seed}</span> ${historyNameLink(idOf(t))} <span class="res-rt">${ratingOf(t)}</span></span>`;
  const tbd = (from) => `<span class="res-side res-tbd">${from && from.a && from.b ? `Winner #${from.a.seed} / #${from.b.seed}` : "TBD"}</span>`;
  const chance = (a, b) => {
    if (a.isPlayer || b.isPlayer) {
      const you = oddsPct(winProbabilityAgainst(a.isPlayer ? b : a));
      return a.isPlayer ? [you, 100 - you] : [100 - you, you];
    }
    const A = findRival(a.rivalId), B = findRival(b.rivalId);
    if (!A || !B) return null;
    const pa = Math.round(npcWinProb(A, B) * 100);
    return [pa, 100 - pa];
  };
  const rows = r
    ? r.matches
        .map((m) => {
          const you = (m.a && m.a.isPlayer) || (m.b && m.b.isPlayer) ? " res-you" : "";
          if (m.winner) {
            const loser = m.winner === m.a ? m.b : m.a;
            return `<div class="res-row${you}">${side(m.winner)}<span class="res-beat">beat</span>${side(loser)}</div>`;
          }
          if (m.a && m.b) {
            const c = chance(m.a, m.b);
            return `<div class="res-row res-vs-row${you}">${side(m.a)}<span class="res-beat res-vs">vs${c ? `<small>${c[0]}% · ${c[1]}%</small>` : ""}</span>${side(m.b)}</div>`;
          }
          return `<div class="res-row res-vs-row${you}">${m.a ? side(m.a) : tbd(m.fromA)}<span class="res-beat res-vs">vs</span>${m.b ? side(m.b) : tbd(m.fromB)}</div>`;
        })
        .join("")
    : "";
  const p = state.playoff;
  const yours = p && tier === p.tier;
  const days = BAL.roundIntervalDays - state.phaseDay;
  const head = yours && playoffsLive() ? `<p class="modal-sub">${PLAYOFF_ROUND_NAMES[p.stage]} ${days <= 0 ? "today" : daysUntilPhrase(days)} · you're seed #${p.playerSeed}. Single elimination — lose and you're out.</p>` : "";
  const tierTabs = tiers.length > 1 ? `<div class="league-tabs">${tiers.map((t) => `<button class="league-tab ${t === tier ? "active" : ""}" data-ptier="${t}">${tabLabel(t)}</button>`).join("")}</div>` : "";
  const stepper = r
    ? `<div class="round-stepper">
      <button class="icon-btn" data-pstage="${at > 0 ? stages[at - 1] : ""}" ${at > 0 ? "" : "disabled"} aria-label="Previous round">◀</button>
      <span>${PLAYOFF_ROUND_NAMES[r.stage]}</span>
      <button class="icon-btn" data-pstage="${at < stages.length - 1 ? stages[at + 1] : ""}" ${at < stages.length - 1 ? "" : "disabled"} aria-label="Next round">▶</button>
    </div>`
    : "";
  openModal(
    `${stickyHeadHtml(`🏆 Year ${year} playoffs`)}
    ${head}
    ${tierTabs}
    ${stepper}
    <div class="res-list">${rows || `<p class="modal-sub">No playoffs to show yet.</p>`}</div>
    <p class="modal-sub"># = seed (final table position). Win chances use everyone's rating and skills today, on this week's focus skills; ratings are as they stand now (as they went in, for a match already played). Tap a name to see that rival's season.</p>
    <div class="menu-row" id="poTables"><span>📊 League tables</span><span class="arrow">›</span></div>`,
    { ownClose: true, keepScroll: !!view.keepScroll, page: { key: "playoffs", reopen: () => openPlayoffs({ tier, stage: r && r.stage }) } }
  );
  const body = $("modalBody");
  body.querySelectorAll("[data-ptier]").forEach((b) => b.addEventListener("click", () => openPlayoffs({ tier: Number(b.dataset.ptier), keepScroll: true })));
  body.querySelectorAll("[data-pstage]").forEach((b) => b.addEventListener("click", () => b.dataset.pstage && openPlayoffs({ tier, stage: b.dataset.pstage, keepScroll: true })));
  body.querySelectorAll("[data-rival]").forEach((b) => b.addEventListener("click", () => openRival(Number(b.dataset.rival))));
  $("poTables").addEventListener("click", () => openLeagues(state.leagueTier));
}

function openHistory(opts = {}) {
  const tab = opts.tab || "mine";
  const view = opts.view || {};
  const html = `
    ${stickyHeadHtml("Match History")}
    <div class="league-tabs history-tabs">
      <button class="league-tab ${tab === "upcoming" ? "active" : ""}" data-htab="upcoming">Upcoming</button>
      <button class="league-tab ${tab === "mine" ? "active" : ""}" data-htab="mine">My matches</button>
      <button class="league-tab ${tab === "league" ? "active" : ""}" data-htab="league">League results</button>
    </div>
    <div id="historyBody">${tab === "upcoming" ? upcomingHtml() : tab === "mine" ? myMatchesHtml() : leagueResultsHtml(view)}</div>`;
  openModal(html, {
    ownClose: true,
    keepScroll: !!opts.keepScroll,
    page: { key: "history", reopen: () => openHistory({ tab, view: cur ? { year: cur.year, tier: cur.tier, round: cur.round } : view }) },
  });
  const body = $("modalBody");
  body.querySelectorAll("[data-htab]").forEach((b) => b.addEventListener("click", () => openHistory({ tab: b.dataset.htab })));
  const cur = tab === "league" ? defaultLeagueView(view) : null;
  body.querySelectorAll("[data-hyear]").forEach((b) => b.addEventListener("click", () => openHistory({ tab, view: { year: Number(b.dataset.hyear), tier: cur && cur.tier }, keepScroll: true })));
  body.querySelectorAll("[data-htier]").forEach((b) => b.addEventListener("click", () => openHistory({ tab, view: { year: cur.year, tier: Number(b.dataset.htier) }, keepScroll: true })));
  body.querySelectorAll("[data-hround]").forEach((b) => b.addEventListener("click", () => b.dataset.hround && openHistory({ tab, view: { year: cur.year, tier: cur.tier, round: b.dataset.hround }, keepScroll: true })));
  body.querySelectorAll("[data-rival]").forEach((b) =>
    b.addEventListener("click", () => openRival(Number(b.dataset.rival)))
  );
  body.querySelectorAll("[data-mi]").forEach((row) =>
    row.addEventListener("click", () => {
      const m = ensureHistory().mine[Number(row.dataset.mi)];
      const open = () => showMatchModal(m, "", { onContinue: navBack, continueLabel: "◀ Back to Match History", page: { key: `result:${row.dataset.mi}`, reopen: () => open() } });
      open();
    })
  );
}

// A rival's season so far, read straight from the stored league results —
// nothing extra is saved for this page.
// The table as it stood going into a regular-season round (or, for a
// playoff key, the final table), rebuilt from the stored results: points,
// then head-to-head among those level, then rating going into that round —
// the same order as the live table. Returns Map id → position, or null for
// round 1 (no table yet).
function tablePositionsBefore(year, tier, key) {
  const rounds = (((ensureHistory().league[year] || {})[tier]) || {});
  const upTo = /^\d+$/.test(key) ? Number(key) : BAL.seasonRounds + 1;
  if (upTo <= 1) return null;
  const points = new Map(), rating = new Map(), beat = new Set(), h2hScore = new Map();
  const note = (id, r) => { if (!points.has(id)) points.set(id, 0); if (r != null) rating.set(id, r); };
  for (let k = 1; k < upTo; k++) {
    (rounds[String(k)] || []).forEach(([w, l, wr, lr, d]) => {
      note(w, wr); note(l, lr);
      if (d) {
        points.set(w, points.get(w) + BAL.drawPoints);
        points.set(l, points.get(l) + BAL.drawPoints);
      } else {
        points.set(w, points.get(w) + BAL.winPoints);
        beat.add(`${w}>${l}`);
      }
      h2hScore.set(`${w}>${l}`, (h2hScore.get(`${w}>${l}`) || 0) + (d ? 0.5 : 1));
      if (d) h2hScore.set(`${l}>${w}`, (h2hScore.get(`${l}>${w}`) || 0) + 0.5);
    });
  }
  (rounds[key] || []).forEach(([w, l, wr, lr]) => { if (points.has(w)) rating.set(w, wr); if (points.has(l)) rating.set(l, lr); });
  if (!points.size) return null;
  const ids = [...points.keys()];
  const h2h = new Map(ids.map((a) => [a, ids.filter((b) => b !== a && points.get(b) === points.get(a)).reduce((sum, b) => sum + (h2hScore.get(`${a}>${b}`) || 0), 0)]));
  ids.sort((a, b) => points.get(b) - points.get(a) || h2h.get(b) - h2h.get(a) || (rating.get(b) || 0) - (rating.get(a) || 0) || a - b);
  return new Map(ids.map((x, i) => [x, i + 1]));
}

function openRival(id) {
  const r = findRival(id);
  if (!r) return;
  const league = ensureHistory().league;
  // This season and last, oldest first so each game's rating change is
  // the difference to their rating going into the next one.
  const games = [];
  [state.year - 1, state.year].forEach((year) => {
    const yearData = league[year] || {};
    Object.keys(yearData).forEach((tier) =>
      historyRoundKeys().forEach((key) =>
        (yearData[tier][key] || []).forEach(([w, l, wr, lr, d]) => {
          if (w === id) games.push({ year, key, tier: Number(tier), win: !d, draw: !!d, opp: l, oppRating: lr, rating: wr });
          else if (l === id) games.push({ year, key, tier: Number(tier), win: false, draw: !!d, opp: w, oppRating: wr, rating: lr });
        })
      )
    );
  });
  games.forEach((g, i) => (g.delta = Math.round((i + 1 < games.length ? games[i + 1].rating : r.rating) - g.rating)));
  const posAt = tableLookup();
  const sections = [state.year, state.year - 1]
    .map((year) => {
      const list = games.filter((g) => g.year === year).reverse();
      if (!list.length) return year === state.year ? `<div class="modal-section"><h3>Year ${year}</h3><p class="modal-sub">No results recorded for them this season yet.</p></div>` : "";
      const w = list.filter((g) => g.win).length, d = list.filter((g) => g.draw).length;
      const tiers = [...new Set(list.map((g) => g.tier))];
      const rows = list.map((g) => ({
        round: roundShort(roundKeyLabel(g.key)),
        win: g.win,
        draw: g.draw,
        oppName: historyName(g.opp),
        oppPos: posAt(year, g.tier, g.key, g.opp),
        oppRating: g.oppRating,
        delta: g.delta,
        ownPos: posAt(year, g.tier, g.key, id),
        cls: g.opp === HISTORY_PLAYER_ID ? "res2-you" : "",
      }));
      return `<div class="modal-section">
        <h3>Year ${year} · ${tiers.map(lg).join(" → ")} · ${wdl(w, d, list.length - w - d)}</h3>
        ${resultsListHtml(rows)}
      </div>`;
    })
    .join("");
  const thisYear = games.filter((g) => g.year === state.year);
  const tw = thisYear.filter((g) => g.win).length, td = thisYear.filter((g) => g.draw).length;
  // Their skills: 3 fixed ⭐ specialisations, levels following their rating.
  const focusNow = inSeason() ? state.activeSkills : [];
  const specs = r.specs || [];
  const skillRows = (r.top ? TOP_SKILL_KEYS : SKILL_KEYS).map((k) => {
    const m = skillMeta(k);
    return `<div class="kv-row"><span>${m.icon} ${m.name}${specs.includes(k) ? " ⭐" : ""}${focusNow.includes(k) ? " 🟢" : ""}</span><span>${fmt(rivalSkill(r, k))} <span class="kv-dim">· you ${fmt(state.stats.skills[k] || 0)}</span></span></div>`;
  }).join("") + (r.top ? `<div class="kv-row"><span>✨ Signature moves</span><span>${r.top.moves.length ? r.top.moves.join(", ") : "none yet"}</span></div>` : "");
  const html = `
    ${stickyHeadHtml(r.name)}
    ${resultsSummaryHtml({ league: r.league, rating: r.rating, season: wdl(tw, td, thisYear.length - tw - td), pos: currentTablePositions(r.league).get(id), allTime: wdl(r.wins, r.draws, r.losses) })}
    <div class="modal-section">
      <h3>Skills</h3>
      ${skillRows}
      <div class="kv-row"><span>🎓 Experience</span><span>${fmt(rivalXp(r))} <span class="kv-dim">· expected finish ~${fmtClock(expectedFinish(rivalXp(r), rivalFinishBonus(r)))}</span></span></div>
      <p class="modal-sub">${r.top ? "Everything else long since mastered." : `⭐ = their specialisations (they never change). Levels move with their rating, and their experience comes with their league.`}${focusNow.length ? " 🟢 = this week's focus." : ""}</p>
    </div>
    ${sections}
    ${games.length ? RESULTS_NOTE : ""}`;
  openModal(html, { ownClose: true, page: { key: `rival:${id}`, reopen: () => openRival(id) } });
  if (navStack.length) {
    $("modalBody").insertAdjacentHTML("beforeend", `<button class="ghost-btn" id="rivalBack">◀ Back</button>`);
    $("rivalBack").addEventListener("click", navBack);
  }
}


/* ---------------------------------------------------------------------- */
/* Phase splash screens                                                    */
/* ---------------------------------------------------------------------- */
// Snapshot of where things stood when a phase began, so its splash can say
// how the phase went.
function phaseSnapshot() {
  return {
    day: state.day,
    year: state.year,
    phase: state.seasonPhase,
    tier: state.leagueTier,
    rank: state.rank,
    cash: state.cash,
    phys: state.stats.phys,
    rest: state.stats.rest,
    composure: state.stats.composure,
    nutrition: state.stats.nutrition,
    skills: { ...state.stats.skills },
    xp: { ...state.stats.xp },
  };
}

const PHASE_NAMES = { preseason: "Preseason", regular: "Regular season", playoffs: "Playoffs", offseason: "Offseason" };

// A splash is plain data (stored on the state until dismissed), rendered by
// showPhaseSplash. Rows are [label, value] pairs.
function buildPhaseSplash(from, to, { yearSummary = null, tierBefore = state.leagueTier } = {}) {
  const start = state.phaseStart;
  const how = [];
  const next = [];
  const notes = [];
  const money = [];
  // A new year straight after the Final has no offseason to sum up.
  let progress = null;
  if (start && start.day !== state.day) progress = progressRows(start);
  const season = state.seasonResults || [];
  const w = season.filter((r) => r.win).length, dr = season.filter((r) => r.draw).length;
  const moveText = (from2, to2) => (to2 === TOP_TIER && from2 !== TOP_TIER ? "✉️ An invitation upstairs" : to2 < from2 ? `⬆️ Promoted to ${lg(to2)}` : to2 > from2 ? `⬇️ Relegated to ${lg(to2)}` : `Staying in ${lg(to2)}`);
  const playedTier = state.lastStandingsTier || tierBefore;
  let icon = "📅", title = "", sub = "";
  let nextMatch = false; // show the next-match preview (drawn live when shown)
  let choice = null; // this preseason's invitational choices, as buttons
  const features = []; // something new, explained right under the title: [[icon, html], …] per box

  if (from === "preseason" && to === "regular") {
    icon = "🏁"; title = "The season starts!"; sub = `Year ${state.year} · ${lg(state.leagueTier)}`;
    const info = getNextMatchInfo();
    next.push(["📅 Season", `${roundsFor(state.leagueTier)} rounds, one match a week`]);
    nextMatch = !!info.opponentName;
    next.push(["🏆 Playoffs", `top ${playoffSizeFor(state.leagueTier)}`]);
    if (state.leagueTier > 1) next.push(["⬆️ Promoted", `champion + next ${BAL.promotionTablePlaces} in table`]);
    if (state.leagueTier !== TOP_TIER && state.leagueTier < BAL.leagueCount) next.push(["⬇️ Relegated", `bottom ${BAL.relegationCount}`]);
    if (state.employment.status !== "unemployed") next.push([`💼 ${state.employment.status === "pro" ? "Pro Duties" : "Work"}`, `back to ${requiredWorkHours()}h/day`]);
    notes.push(inTop() ? "Only the week's focus skills can be trained now — and up here there are no coaches." : "Only the week's focus skills can be trained now — hire their coaches in 🧑‍🏫 Staff. Contracts end after each match.");
  } else if (from === "regular" && to === "playoffs") {
    icon = "🏆"; title = "Through to the playoffs!"; sub = `Year ${state.year} · ${lg(playedTier)}`;
    if (state.trophies && state.trophies.unbeaten.includes(state.year)) notes.push("🛡️ <b>Unbeaten</b> — every regular-season match won. A new trophy!");
    how.push(["📊 Finished", `#${state.lastPlayerPosition} of ${leagueSizeFor(state.lastStandingsTier)}`]);
    how.push(["📋 Record", wdl(w, dr, season.length - w - dr)]);
    if (playedTier > 1 && state.lastPlayerPosition <= BAL.promotionTablePlaces) how.push(["⬆️ Promotion", `secured (top ${BAL.promotionTablePlaces})`]);
    const info = getNextMatchInfo();
    next.push(["🌱 Your seed", `#${state.playoff.playerSeed} of ${playoffSizeFor(state.playoff.tier)}`]);
    nextMatch = !!info.opponentName;
    next.push(["📅 Rounds", playoffFormatText()]);
    next.push(["👑 Champion", `+$${BAL.championCash.toLocaleString()} · +${BAL.championRating} rating${playedTier > 1 ? " · promoted" : ""}`]);
    next.push(["💔 Knocked out", "off-season to the Final (or 🏕️ camp)"]);
    if (playoffSponsored()) notes.push(`🎁 <b>Your employer is sponsoring your playoff run:</b> ${BAL.workHoursRequired - BAL.playoffWorkHours}h a day off work (Work needs ${BAL.playoffWorkHours}h, full pay) while you're still in. Work is down to ${BAL.playoffWorkHours}h in your plan — put the spare hours into training.`);
  } else if (from === "regular" && to === "offseason") {
    icon = "📋"; title = "Regular season over"; sub = `Year ${state.year} · ${lg(playedTier)}`;
    how.push(["📊 Finished", `#${state.lastPlayerPosition} of ${leagueSizeFor(state.lastStandingsTier)}`]);
    how.push(["📋 Record", wdl(w, dr, season.length - w - dr)]);
    how.push(["🏆 Playoffs", `missed (top ${playoffSizeFor(state.lastStandingsTier)} only)`]);
    how.push(["📅 Next season", moveText(playedTier, state.leagueTier)]);
    if (state.leagueTier < playedTier && state.leagueTier !== TOP_TIER) notes.push("⬆️ The slog pays off.");
    next.push(...campAndNextYearRows());
    if (inTop() && state.year === state.topSince) notes.push("Someone's been watching your season.");
  } else if (from === "playoffs" && to === "offseason") {
    const p = state.playoff || {};
    const champ = !!p.champion;
    icon = champ ? "👑" : "💔"; title = champ ? "Champions!" : "Knocked out"; sub = `Year ${state.year} · ${lg(playedTier)} playoffs`;
    how.push(["🏆 Playoff run", champ ? "won the Final" : `out in the ${PLAYOFF_ROUND_NAMES[p.stage] || "playoffs"}`]);
    const c = state.playoffChampions && state.playoffChampions[playedTier];
    if (c && !c.isPlayer) how.push(["👑 League champion", c.name]);
    how.push(["📅 Next season", moveText(playedTier, state.leagueTier)]);
    if (state.leagueTier < playedTier && state.leagueTier !== TOP_TIER) notes.push("⬆️ The slog pays off.");
    next.push(...campAndNextYearRows());
    if (champ && playedTier === 1 && state.leagueTier !== TOP_TIER) notes.push("There's always another level.");
    if (inTop() && playedTier === TOP_TIER && state.year === state.topSince) notes.push("Someone's been watching your season.");
    if (state.finishReveal) {
      state.finishReveal = false;
      icon = "🌟"; title = "Game complete!";
      const done = gameCompleteRows();
      how.length = 0;
      how.push(...done.how);
      notes.push(...done.notes);
    }
  } else if (from === "offseason" && to === "preseason") {
    icon = "🎉"; title = `Year ${state.year} begins`; sub = state.retired ? `🏖️ Retired · ${RETIRED_BLOCKS} invitationals this year` : `${lg(state.leagueTier)} · another year of the slog`;
    if (state.topJoined) {
      notes.push(`🏆 <b>${state.topJoined.join(" and ")}</b> join${state.topJoined.length === 1 ? "s" : ""} the ${TOP_LEAGUE_NAME} — the newest world champion. ${topSize()} players now, so each round one has a 🛌 <b>bye week</b>: ${roundsFor(TOP_TIER)} rounds, ${roundsFor(TOP_TIER) - (BAL.topRoundRobins || 1)} matches each.`);
      state.topJoined = null;
    }
    if (state.topReveal) {
      icon = "🏛️"; title = `Welcome to the ${TOP_LEAGUE_NAME}`;
      state.topReveal = false;
      features.push([
        ["🎟️", `Top of League 1, its champion, all seven skills mastered and every technique learned — all in one season. That earns a seat at the very top: <b>${topSize()} players</b>, including you.`],
        ["🧬", `Your seven case skills are done — held at 100 by their experience. Three new ones: ${TOP_SKILLS.map((k) => `${k.icon} <b>${k.name}</b>`).join(", ")}. No coaches; you start at ${TOP_SKILL_START}. Single-Cell Solutions counts double in the focus-skill edge, and Speed &amp; Shortcuts makes you finish up to 2 minutes sooner.`],
        ["✨", `New techniques here are <b>signature moves</b>: each one you master is a lasting bonus, never a penalty.`],
        ["📅", `${roundsFor(TOP_TIER)} rounds, then a top-${TOP_PLAYOFF_SIZE} playoff. No one is relegated. The goal: <b>${TOP_LEAGUE_NAME} Champion</b>.`],
      ]);
    }
    if (yearSummary) {
      money.push(["💼 Pay earned", `+${fmtMoney(yearSummary.workPay)}`]);
      money.push(["🏆 Match winnings", `+${fmtMoney(yearSummary.matchCash)}`]);
      money.push(["💸 Living & staff", `−${fmtMoney(yearSummary.expenses)}`]);
      money.push(["🧾 Net", `${yearSummary.net < 0 ? "−" : "+"}${fmtMoney(Math.abs(yearSummary.net))}`]);
      money.push(["💰 Cash now", fmtMoney(state.cash)]);
      if (yearSummary.newPayRate != null) money.push(["📈 Annual raise", `now $${fmt(yearSummary.newPayRate)}/day`]);
    }
    if (yearSummary && yearSummary.proEnded) {
      notes.push(`📉 <b>No longer pro.</b> Your sponsorship wasn't renewed: your skills needed to average ${yearSummary.proEnded.bar}+ when the year ended, and they averaged ${yearSummary.proEnded.avg}. You'll have to find a job: the Work slider is now a <b>Job Search</b> (${yearSummary.proEnded.searchHours}h in total). The pro perks go with it: no more 🥤 energy drinks, and Gym and Relax are back to their usual minimums. Get the average back to ${yearSummary.proEnded.bar}+ and you'll go pro again.`);
    } else if (yearSummary && yearSummary.proRenewed) {
      next.push(["🏆 Sponsorship", `renewed (average ${skillAverage()})`]);
    }
    // An invitational's first time: its reveal.
    const evs = state.events && state.events.year === state.year ? state.events : null;
    const revealed = eventRevealedNow(evs);
    if (revealed) {
      if (title === `Year ${state.year} begins`) { icon = EVENTS[revealed].icon; title = `An invitation: the ${EVENTS[revealed].name}`; }
      features.push(eventRevealFeatures(revealed, evs));
    }
    if (state.retired) next.push(["🎟️ Invitationals", `${RETIRED_BLOCKS} this year, one every ${BAL.preseasonDays} days — this is the first`]);
    else next.push(["🏋️ Preseason", `${BAL.preseasonDays} days, no matches`]);
    if (evs && evs.options.length > 1) {
      choice = evs.options.slice();
      next.push(["🎯 Skills", "depends on your choice below"]);
    } else {
      const ev = preseasonEvent();
      next.push(["🎯 Skills", inTop() && ev ? `${EVENTS[ev].icon} ${EVENTS[ev].skill.name} and its course only` : ev ? `all ${playSkillKeys().length}, plus ${EVENTS[ev].icon} ${EVENTS[ev].skill.name} and its course` : `all ${playSkillKeys().length} trainable`]);
      if (ev && !features.length) next.push([`${EVENTS[ev].icon} ${EVENTS[ev].name}`, EVENTS[ev].ko ? `🧩 Knockout vs ${evRivals(ev).map((r) => r.name).join(", ")}, the last 2 days` : EVENTS[ev].tri ? `🔺 Triangle Series vs ${evRivals(ev).map((r) => r.name).join(" & ")}, the last ${PY_GAMES} days` : `best of ${PY_GAMES} vs ${evRival(ev) ? evRival(ev).name : ""}, the last ${PY_GAMES} days`]);
    }
    next.push(state.employment.status === "unemployed" ? ["🔍 Job search", "carries on as normal"] : state.retired ? ["🏖️ Retired", `no Work, paid $${fmt(state.employment.workPay)}/day`] : ["🏖️ Annual leave", "all preseason, paid"]);
    if (!inTop()) {
      next.push(["🧑‍🏫 Skill coaches", "half price"]);
      next.push(["📈 Skill cap", `${leagueSkillCap()} ⭐ · ${leagueSkillCap() - BAL.otherSkillCapGap} others`]);
    }
    const unlockable = [];
    if (SKILL_COACH_LEVELS.some((l, i) => l.unlock === state.peakLeagueTier && i > 0)) unlockable.push(`Coach Lv${SKILL_COACH_LEVELS.findIndex((l) => l.unlock === state.peakLeagueTier) + 1}`);
    const supIdx = SUPPORT_LEVEL_UNLOCK.indexOf(state.peakLeagueTier);
    if (supIdx > 0) unlockable.push(`support staff Lv${supIdx + 1}`);
    // Once, the first year in a new best league.
    if (unlockable.length && state.peakLeagueTier < (state.staffUnlockNoted == null ? 6 : state.staffUnlockNoted)) notes.push(`New in 🧑‍🏫 Staff: ${unlockable.join(" and ")} can now be unlocked.`);
    state.staffUnlockNoted = state.peakLeagueTier;
    if (yearSummary && yearSummary.equipmentExpired) notes.push(`Last year's equipment has worn out: ${yearSummary.equipmentExpired.join(", ")}. Buy again in 🧑‍🏫 Staff &amp; Items if it's worth it.`);
  } else {
    title = `${PHASE_NAMES[to] || to}`;
  }
  // The season's over for you: camp or home, chosen here (the offer stays
  // in the top bar if you can't pay yet).
  let campChoice = false;
  if (to === "offseason" && campOffered()) {
    features.push(campFeaturePoints());
    campChoice = true;
  }
  const moneyTitle = yearSummary ? `Year ${yearSummary.year} money` : "";
  return { icon, title, sub, fromName: PHASE_NAMES[from] || from, how, progress, money, moneyTitle, next, nextMatch, notes, choice, features, campChoice };
}

// What's next once your season is over: training camp to the Final (if any
// days are left), then next year's preseason — annual leave if you work.
function campAndNextYearRows() {
  const rows = [];
  if (state.offseasonDays > 0) {
    rows.push(["🏠 Off-season", `${state.offseasonDays} days, to the Final — or 🏕️ training camp`]);
    rows.push(["🎯 Skills", `all ${playSkillKeys().length} trainable, no matches`]);
  }
  rows.push([`📅 Year ${state.year + 1}`, state.offseasonDays > 0 ? `${BAL.preseasonDays}-day preseason` : "starts now"]);
  if (state.offseasonDays <= 0) rows.push(["🏋️ Preseason", `${BAL.preseasonDays} days`]);
  rows.push(["🏅 League", `${lg(state.leagueTier)}`]);
  if (state.employment.status !== "unemployed") rows.push(["🏖️ Annual leave", "all preseason"]);
  return rows;
}

// Start / Now rows for the progress table: every skill (rust counts too),
// the four condition stats, cash and rating. Older snapshots may lack some.
function progressRows(start) {
  const s = state.stats;
  // The skills that were in play when this stretch started (a stretch that
  // began before a move upstairs still shows the seven).
  const base = playSkillKeys().some((k) => start.skills[k] != null) ? playSkillKeys() : SKILL_KEYS;
  // Plus an invitational's skill if it moved (it trains alongside below the
  // top, and its preseason's over by the time the phase screen shows).
  const keys = base.concat(EVENT_SKILL_KEYS.filter((k) => !base.includes(k) && start.skills[k] != null && (s.skills[k] || 0) !== start.skills[k]));
  const rows = keys.map((k) => [`${skillMeta(k).icon} ${skillMeta(k).name}`, start.skills[k] || 0, s.skills[k] || 0]);
  [["phys", "🏃 Health"], ["rest", "🌙 Rest"], ["composure", "🎮 Calm"], ["nutrition", "🥗 Nutrition"]].forEach(([k, label]) => {
    if (start[k] != null) rows.push([label, start[k], s[k]]);
  });
  if (start.xp != null) {
    // Snapshots keep each skill's XP (older ones only a total).
    const was = typeof start.xp === "number" ? start.xp : keys.reduce((a, k) => a + (start.xp[k] || 0), 0);
    rows.push(["🎓 Experience", was, xpTotal(state, keys)]);
  }
  rows.push(["💰 Cash", start.cash, state.cash, "money"]);
  rows.push(["🏆 Rating", start.rank, state.rank]);
  return rows;
}

// Start / Now / Change — the week summary and every phase splash. Rows are
// [label, start, now] (a 4th "money" entry formats as cash). Small moves (a
// couple of days' rust is ~0.3) get one decimal, on the values too, so they
// never read as "45 → 45 ±0".
function progressTableHtml(rows, firstHead = "Stat") {
  const small = (d) => Math.abs(d) >= 0.05 && Math.abs(d) < 1;
  const rowsHtml = rows
    .map(([label, a, b, kind]) => {
      const d = b - a;
      const money = kind === "money";
      const num = (v) => (money ? fmtMoney(v) : small(d) ? fmt1(v) : fmt(v));
      const cls = Math.abs(d) < 0.05 ? "" : d > 0 ? "wk-up" : "wk-down";
      const ch = Math.abs(d) < 0.05 ? (money ? "+$0" : "±0") : `${d > 0 ? "+" : "−"}${num(Math.abs(d))}`;
      return `<tr><td>${label}</td><td>${num(a)}</td><td>${num(b)}</td><td class="${cls}">${ch}</td></tr>`;
    })
    .join("");
  return `<table class="perf-table week-table"><thead><tr><th>${firstHead}</th><th>Start</th><th>Now</th><th>Change</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
}

function showPhaseSplash(sp, extraHtml = "", onDone = null) {
  const rows = (list) => list.map(([k, v]) => `<div class="kv-row"><span>${k}</span><span>${v}</span></div>`).join("");
  const html = `
    <div class="splash">
      <div class="splash-icon">${sp.icon}</div>
      <div class="splash-title">${sp.title}</div>
      ${sp.sub ? `<div class="splash-sub">${sp.sub}</div>` : ""}
      ${(sp.features || []).map((f) => `<div class="splash-feature">${f.map(([i, t]) => `<div class="feature-point"><span class="feature-icon">${i}</span><span>${t}</span></div>`).join("")}</div>`).join("")}
      ${sp.how.length ? `<div class="modal-section splash-section"><h3>How the ${sp.fromName.toLowerCase()} went</h3>${rows(sp.how)}</div>` : ""}
      ${sp.progress ? `<div class="modal-section splash-section"><h3>Progress over the ${sp.fromName.toLowerCase()}</h3>${progressTableHtml(sp.progress)}</div>` : ""}
      ${sp.skills ? `<div class="modal-section splash-section"><h3>Skills over the ${sp.fromName.toLowerCase()}</h3>${progressTableHtml(sp.skills, "Skill")}</div>` : ""}
      ${sp.money && sp.money.length ? `<div class="modal-section splash-section"><h3>${sp.moneyTitle}</h3>${rows(sp.money)}</div>` : ""}
      ${sp.next.length ? `<div class="modal-section splash-section"><h3>What's next</h3>${rows(sp.next)}</div>` : ""}
      ${sp.nextMatch ? `<div class="splash-section">${nextMatchPreviewHtml()}</div>` : ""}
      ${sp.notes.map((n) => `<div class="callout splash-note">${n}</div>`).join("")}
      ${extraHtml}
      ${sp.choice ? eventChoiceHtml(sp.choice) : sp.campChoice && campOffered() ? campChoiceHtml() : `<button class="primary-btn" id="splashGo">Let's go ▶</button>`}
    </div>`;
  // Dismissing it any way counts as seen — no nagging on the next launch.
  openModal(html, {
    onDismiss: () => {
      const left = [].concat(state.pendingSplash || []).filter((x) => x !== sp);
      state.pendingSplash = left.length ? left : null;
      saveState();
      if (onDone) onDone();
    },
  });
  if (sp.choice) wireEventChoice();
  else if (sp.campChoice && campOffered()) wireCampChoice();
  else $("splashGo").addEventListener("click", closeModal);
  const promoted = (sp.notes || []).some((n) => /The slog pays off/.test(n));
  if (["👑", "🌟", "🏛️"].includes(sp.icon) || promoted) celebrate({ big: true });
  else if (sp.icon === "🏆") celebrate();
}
function wireEventChoice() {
  document.querySelectorAll("[data-event-choice]").forEach((b) =>
    b.addEventListener("click", () => {
      const v = b.dataset.eventChoice;
      chooseEvent(v === "none" ? null : v);
      closeModal();
      renderAll();
    })
  );
}
const eventChoiceLabel = (o) => (o ? `${EVENTS[o].icon} ${EVENTS[o].name}` : "None — a normal preseason");
// What an invitational's first preseason splash says about it.
function eventRevealFeatures(id, evs) {
  const E = EVENTS[id];
  const must = evs && evs.must;
  const sliders = `${inTop() ? "Everything else is set aside for the preseason (your skills are frozen, not rusting). Two sliders instead:" : "Two sliders join your seven skills:"} ${E.skill.icon} <b>${E.skill.name}</b> (it never rusts) and 📚 the <b>course</b> — ${E.course.map((c) => `${c.icon} ${c.name}`).join(" → ")}, each a bonus in the series.`;
  const quiz = !eduOn() ? [] : id === "mob" ? [["📘", `Knowledge mode: before each game, three questions on Excel on mobile, then which function-list category a function is under. Once you've played it, both sets join your general questions (marked 📱).`]] : EDU_BANK_INFO[id] ? [["📘", `Knowledge mode: before each game, a Knowledge check on ${EDU_BANK_INFO[id].what}, its general question from the invitational's own set. Once you've played it, they turn up in your normal checks now and then too, and its general questions join yours (marked ${EVENTS[id].icon}).`]] : [];
  if (id === "py") return [
    ["🆚", `<b>Best of ${PY_GAMES}</b> against <b>${PY_RIVAL.name}</b>, the one player up here who wins with Python in Excel — a game on each of the last ${PY_GAMES} preseason days, all ${PY_GAMES} always played.`],
    ["🎚️", sliders],
    ["✨", `Your first win brings a signature move for the league: <b>Python in Excel</b>. No rating, prize or record at stake.`],
    ...quiz,
    ["🏁", `To finish the game: win it and the next invitational up here (any years), top the table and take the playoffs.`],
    ["📅", `This one's a must. From your fourth year here, each preseason is your choice.`],
  ];
  if (id === "mob") {
    const t = MOB_BY_TIER[mobTierFor()];
    return [
      ["🆚", `<b>Best of ${PY_GAMES}</b> against <b>${MOB_RIVAL_NAME}</b>, who plays Excel on a phone — and wins. A game on each of the last ${PY_GAMES} preseason days, all ${PY_GAMES} always played.`],
      ["📱", `He plays to your league: Mobile Excel <b>${t.mobile}</b> here.`],
      ["🎚️", sliders],
      ...quiz,
      ["🏆", `Win it for <b>$${fmt(t.prize)}</b> and a trophy. A 3–0 is a 🧹 <b>clean sweep</b> — a trophy of its own. No rating or record at stake.`],
      ...(must ? [["📅", `This first one isn't optional. After that it's offered after any season without a promotion — join it or not.`]] : []),
    ];
  }
  const t = TRI_BY_TIER[triTier(id)], [A, B] = evRivals(id);
  if (E.ko) return [
    ["🧩", `A <b>knockout</b> against ${koRivalNames(id)}, seeded by rating (you too): 1 v 4 and 2 v 3. The semi-finals are on the preseason's second-last day; on the last, the winners meet in the final and the losers play for third.`],
    [E.skill.icon, `They play to your league: ${E.skill.name} <b>${t.skill + TRI_SPREAD}</b>, <b>${t.skill}</b> and <b>${t.skill - TRI_SPREAD}</b> here.`],
    ["🎚️", sliders],
    ...quiz,
    ["🏆", `Prizes for the top three: <b>$${fmt(koPrize(id, 1))}</b> and a trophy for the winner, <b>$${fmt(koPrize(id, 2))}</b> for second, <b>$${fmt(koPrize(id, 3))}</b> for third. No rating or record at stake.`],
    ["🏁", `To finish the game: win it and the ${PY_EVENT_NAME} (any years), top the table and take the playoffs.`],
    ...(must ? [["📅", `This first one isn't optional. After this, it's your choice each preseason.`]] : []),
  ];
  return [
    ["🔺", `A <b>Triangle Series</b> against <b>${A.name}</b> and <b>${B.name}</b>, on the last ${PY_GAMES} preseason days: you play each of them (and they play each other), then a final — whoever won both against whoever won one. All 1–1? A <b>three-way final</b>: the highest score wins. Lose both and you watch it.`],
    [E.skill.icon, `They play to your league: ${E.skill.name} <b>${t.skill + TRI_SPREAD}</b> and <b>${t.skill - TRI_SPREAD}</b> here.`],
    ["🎚️", sliders],
    ...quiz,
    ["🏆", `Win the final for <b>$${fmt(t.prize)}</b> and a trophy. Win all three games for a 🧹 <b>clean sweep</b>, or a three-way final for 🔺 <b>Last One Standing</b> — trophies of their own. No rating or record at stake.`],
    ...(id === "lam" ? [["🏁", `To finish the game: win it and the ${PY_EVENT_NAME} (any years), top the table and take the playoffs.`]] : []),
    ...(must ? [["📅", `This first one isn't optional. After this, it's your choice each preseason.`]] : []),
  ];
}
// In the plan until the first game: this preseason's choice, and a way to change it.
function eventChoiceRowHtml() {
  const cur = preseasonEvent();
  return `<div class="event-choice-row callout"><span>${cur ? `${EVENTS[cur].icon} ${EVENTS[cur].name}: <b>in</b>` : `🎟️ Invitational: <b>none</b>`}</span><button class="link-btn" data-event-change="1">Change ›</button></div>`;
}
function openEventChoice() {
  if (!canChooseEvent()) return;
  openModal(`<div class="splash"><div class="splash-icon">🎟️</div><div class="splash-title">This preseason's invitational</div>${eventChoiceHtml(state.events.options)}</div>`);
  wireEventChoice();
}
// Join / decline (or, at the top, which one): one button each.
function eventChoiceHtml(options) {
  const cur = preseasonEvent();
  return `<div class="event-choice">
      <p class="modal-sub">This preseason's invitational — your choice (one, or none). You can change it in your plan until its first game.</p>
      ${options.map((o) => `<button class="${o === cur ? "primary-btn" : "ghost-btn"} event-choice-btn" data-event-choice="${o || "none"}">${eventChoiceLabel(o)}</button>`).join("")}
    </div>`;
}

// Pop-up steps for a list of phase splashes (the first one can carry extra
// html, e.g. End Week's summary).
function splashSteps(list, extraHtml = "") {
  return [].concat(list || []).map((sp, i) => (next) => showPhaseSplash(sp, i === 0 ? extraHtml : "", next));
}
// The splashes still waiting from last time, one after another.
function showPendingSplashes() {
  showSequence([...splashSteps(state.pendingSplash), byeChoiceDue() && ((next) => openByeChoice(next)), proStudyDue() && ((next) => openProStudy(next))]);
}

// Shows pop-ups one after another: each step is (next) => opens a pop-up
// that calls next once it's closed. Falsy steps are skipped.
function showSequence(steps) {
  const list = steps.filter(Boolean);
  const run = (i) => {
    if (i < list.length) list[i](() => run(i + 1));
  };
  run(0);
}

/* ---------------------------------------------------------------------- */
/* Event screens — the things that also stop End Week, shown after any day */
/* ---------------------------------------------------------------------- */
// What changed today that needs a re-plan, compared with a weekSnapshot()
// taken before the day. Each card: { icon, title, body, tip, tone }.
function dayEventCards(before) {
  const emp = state.employment;
  const cards = [];
  if (!before.injured && state.injury.active) {
    const d = state.injury.daysLeft;
    cards.push({
      icon: "🤕", tone: "bad", title: "Injured in the Gym",
      body: `${state.injury.loss ? `−${fmt(state.injury.loss)} Health. ` : ""}The Gym is locked for <b>${d} day${d === 1 ? "" : "s"}</b>, and today's Gym hours have been freed up. Injuries never stop you playing matches.`,
      tip: "Put the spare hours into training or Sleep. A Sports Physio cuts injury risk; a Recovery Program shortens the lay-off.",
    });
  }
  if (before.fridge > 0 && fridgeInUse() && fridgeDrinks() === 0 && (state.allocation.sleep || 0) < BAL.idealSleep) {
    cards.push({
      icon: "🥤", tone: "bad", title: "Out of energy drinks",
      body: `The fridge is empty. <b>To restock all ${BAL.fridgeSize}: put ${proDutyHours() + 1}h on 📱 Pro Duties for a day</b> (an hour past the ${proDutyHours()}h required). Until then Rest needs <b>${BAL.idealSleep}h</b> of sleep — your plan's ${fmt(state.allocation.sleep || 0)}h now drains it.`,
      tip: `Or sleep ${BAL.idealSleep}h until you restock.`,
    });
  }
  if (before.employment !== emp.status) {
    if (emp.status === "unemployed" && emp.endedBy === "renewal") {
      // Sponsorship not renewed at the new year — its own screen says so.
    } else if (emp.status === "unemployed") {
      const wasPro = before.employment === "pro";
      cards.push({
        icon: "🔥", tone: "bad", title: wasPro ? "Dropped by your sponsor" : "You lost your job",
        body: `Out of chances after too many missed ${wasPro ? "Pro Duties" : "Work"} hours.${wasPro ? ` The pro perks go with it: no more 🥤 energy drinks (Rest needs ${BAL.idealSleep}h of sleep), and the minimums are back to Gym ${BAL.detrainThresholdHours}h and Relax ${BAL.relaxComposureThreshold}h.` : ""} Pay has stopped, but the $${BAL.dailyExpenses}/day living costs haven't. The Work slider is now a <b>Job Search</b>: ${jobSearchTarget()}h in total gets you hired again.`,
        tip: `You need at least ${BAL.jobSearchMinHours}h of Job Search a day to end it — the more hours, the sooner you're back on a wage.`,
      });
    } else if (emp.status === "pro") {
      cards.push({
        icon: "🏆", tone: "good", title: "You've gone pro!",
        body: `Sponsorship replaces the day job: <b>${proDutiesText()}</b>${proDutiesWhy()} at $${fmt(emp.proPay)}/day, with the same chances rule. About every ${BAL.techniqueIntervalDays} days a new technique appears. Pro Duties hours beyond what's required go towards mastering it, then win back lost chances (${BAL.proChanceBackPerHour} an hour), then bring the next technique sooner.<br><br><b>A pro's day is different:</b> the sponsor's 🥤 energy drinks mean Rest needs only <b>${BAL.proSleepWithDrinks}h</b> of sleep (a drink a night under ${BAL.idealSleep}h; the fridge holds ${BAL.fridgeSize}, restocked by any day with an hour past what Pro Duties require), and every hour past that boosts training. But the minimums go up: <b>🏃 Gym ${BAL.proGymMin}h</b> (half the injury risk an hour), <b>🎮 Relax ${BAL.proRelaxMin}h</b>, and <b>👪 Support</b> starts match weeks at ${BAL.proSupportStart}% good, with up to ${BAL.proSupportMaxHours}h a day.`,
        tip: `Lose the sponsor and all of this goes straight away. You're pro until Year ${state.year} ends, even if skills dip. To be renewed for next year, your skills must still average ${proAverageBar()}+ when the year ends — or it's back to finding a job. Each unmastered technique costs ${Math.round(BAL.techniquePenaltyPerUnmastered * 100)}% match performance.`,
      });
    } else {
      cards.push({
        icon: "💼", tone: "good", title: "Hired!",
        body: `The job search paid off. Work is back to <b>${requiredWorkHours()}h/day</b> at $${fmt(emp.workPay)}/day${playoffSponsored() ? ` — 🎁 your new employer is sponsoring your playoff run, so it's ${BAL.playoffWorkHours}h instead of ${BAL.workHoursRequired}h, at full pay, until you're out` : ""}, with a full set of ${fmt1(BAL.strikesToFire)} chances.${isOverAllocated() ? ` It's back in your plan, which now uses <b>${totalAssigned()}h</b> of today's ${todayHours()}h.` : ""}`,
        tip: isOverAllocated() ? "Trim training or other hours to fit, then carry on. Missing Work hours costs chances again from tomorrow." : "Missing Work hours costs chances again from tomorrow — check the Work slider fits today's plan.",
      });
    }
  }
  if (!before.burnout && state.burnout.active) {
    cards.push({
      icon: "😵", tone: "bad", title: "Burnout",
      body: `Calm hit ${BAL.burnoutComposureThreshold}. Skill training is only <b>${Math.round(BAL.burnoutEffectivenessMult * 100)}% effective</b> until Calm is back to ${BAL.burnoutRecoverThreshold}.`,
      tip: `Schedule ${relaxMin()}h+ of Relax a day to recover — training hours are mostly wasted until then.`,
    });
  }
  if (emp.techniqueQueue.length > before.techniques) {
    const t = emp.techniqueQueue[emp.techniqueQueue.length - 1];
    const n = emp.techniqueQueue.length;
    cards.push({
      icon: "📘", tone: "neutral", title: "A new technique to master",
      body: `<b>${t.name}</b> needs ${fmt(t.hoursNeeded)}h. Pro Duties hours beyond this week's ${proDutyHours()}h go towards it. You have ${n} unmastered — costing ${Math.round(Math.min(1, n * BAL.techniquePenaltyPerUnmastered) * 100)}% match performance until they're done.`,
      tip: "Add an hour or two to Pro Duties to work through it.",
    });
  }
  // 🏆 Reached League 2 (and not pro): once, what going pro takes.
  if (emp.status !== "pro" && !state.retired && !state.proHintShown && state.peakLeagueTier <= BAL.goProLeagueTier) {
    state.proHintShown = true;
    const bar = proAverageBar(), avg = skillAverage(), low = BAL.goProLeagueTier < state.peakLeagueTier ? 0 : leagueSkillCap() - BAL.otherSkillCapGap;
    const behind = SKILL_KEYS.slice().sort((x, y) => state.stats.skills[x] - state.stats.skills[y]).slice(0, 3).map((k) => `${skillMeta(k).icon} ${skillMeta(k).name} ${fmt(state.stats.skills[k])}`).join(", ");
    cards.push({
      icon: "🏆", tone: "good", title: "Pro in sight",
      body: `You've reached ${lg(state.peakLeagueTier)}: get your <b>7 skills to average ${bar}+</b> and a sponsor signs you. You'd do <b>${proDutiesText()}</b>${proDutiesWhy()} instead of ${BAL.workHoursRequired}h of Work, from $${BAL.proPayMin}/day. Your average now: <b>${avg}</b>${avg >= bar ? " ✓" : ""}. Furthest behind: ${behind}.`,
      tip: `Skills that aren't a ⭐ stop at ${low} in ${lg(state.peakLeagueTier)}, so your ⭐s carry the average. Track it on the Work row (🏆 Pro ${avg}/${bar}).`,
    });
  }
  // 🎓 A ⭐ specialisation just reached XP 100: it earns no more, and its XP
  // now holds it — another skill could use the ⭐ (once per skill: XP never
  // goes back down).
  (state.specialisations || []).forEach((k) => {
    if (!SKILL_KEYS.includes(k) || ((before.xp && before.xp[k]) || 0) >= BAL.xpMax || skillXp(k) < BAL.xpMax) return;
    const others = SKILL_KEYS.filter((o) => !isSpecialisation(o) && skillXp(o) < BAL.xpMax);
    if (!others.length) return; // every other skill has its XP already
    const m = skillMeta(k), lvl = Math.floor(state.stats.skills[k] + 1e-9), top = leagueSkillCap(k), low = top - BAL.otherSkillCapGap;
    cards.push({
      icon: "🎓", tone: "good", title: `${m.name}: XP ${BAL.xpMax}`,
      body: `${m.icon} <b>${m.name}</b> won't earn any more XP, and its XP now holds it at its level. Making another skill a ⭐ instead lets that one earn XP.`,
      tip: lvl >= top
        ? `It's at its cap (<b>${top}</b>) — a good time to swap.`
        : `⚠️ It's at <b>${lvl} of ${top}</b>. Swapping it now stops it there (skills that aren't a ⭐ can't train past ${low}) — best to swap once it's at its cap.`,
      action: { label: "⭐ Change specialisations", run: () => openSpecialisations() },
    });
  });
  const missed = (state.staff && state.staff.missed) || [];
  if (missed.length) {
    cards.push({
      icon: "🔁", tone: "bad", title: "Couldn't rehire staff",
      body: `Not enough cash to keep on ${missed.map((m) => `<b>${m.name}</b> ($${fmt(m.cost)})`).join(" and ")} — they're off this week, and their 🔁 Auto-rehire has been switched off.`,
      tip: "Hire them again in 🧑‍🏫 Staff once you can afford it, and switch auto-rehire back on if you want it.",
    });
  }
  const leaveOver = before.leave && !onLeave() && emp.status !== "unemployed";
  if (isOverAllocated() && leaveOver) {
    const label = emp.status === "pro" ? "Pro Duties" : "Work";
    cards.push({
      icon: "💼", tone: "neutral", title: "Back from annual leave",
      body: `Preseason is over, so ${label} needs <b>${requiredWorkHours()}h a day</b> again — it's back in your plan, which now uses ${totalAssigned()}h of today's ${todayHours()}h.`,
      tip: `Trim training or other hours to fit, then carry on. Missing ${label} hours costs chances again from today.`,
    });
  } else if (isOverAllocated() && !(before.employment !== emp.status && emp.status !== "unemployed")) {
    // Say why the plan no longer fits: the day got shorter (carb hours used
    // up, or low Nutrition) — or the plan itself grew.
    const shorter = before.dayHours != null ? todayHours() < before.dayHours : true;
    const carbGone = shorter && (before.carbHours || 0) > (state.carbHours || 0);
    cards.push(
      !shorter
        ? {
            icon: "🧮", tone: "neutral", title: "Over today's hours",
            body: `Today has <b>${todayHours()}h</b>, but your plan uses ${totalAssigned()}h.`,
            tip: "Trim the plan to carry on.",
          }
        : carbGone
        ? {
            icon: "🍝", tone: "neutral", title: "Carb-load used up",
            body: `Yesterday's extra hours have run out, so today has <b>${todayHours()}h</b> — but your plan uses ${totalAssigned()}h.`,
            tip: "Trim the plan to carry on, or eat 2h+ again to bank more for tomorrow.",
          }
        : {
            icon: "🥗", tone: "bad", title: "A shorter day",
            body: `Nutrition is down to ${fmt(state.stats.nutrition)}, so today only has <b>${todayHours()}h</b> — but your plan uses ${totalAssigned()}h.`,
            tip: "Trim the plan to carry on, and give Food more time so tomorrow's day grows back.",
          }
    );
  }
  return cards;
}

function showEventSplash(cards, extraHtml = "", onDone = null) {
  const one = cards.length === 1;
  const card = (c) => `
    <div class="event-card event-${c.tone}">
      ${one ? "" : `<div class="event-card-title">${c.icon} ${c.title}</div>`}
      <p>${c.body}</p>
      ${c.tip ? `<p class="event-tip">👉 ${c.tip}</p>` : ""}
    </div>`;
  const act = cards.find((c) => c.action);
  const html = `
    <div class="splash">
      <div class="splash-icon">${one ? cards[0].icon : "📣"}</div>
      <div class="splash-title">${one ? cards[0].title : `${cards.length} things happened`}</div>
      <div class="splash-sub">Day ${state.day - 1}</div>
      ${cards.map(card).join("")}
      ${extraHtml}
      ${act ? `<button class="ghost-btn" id="eventAct">${act.action.label}</button>` : ""}
      <button class="primary-btn" id="eventOk">${act ? "Later" : "Got it ▶"}</button>
    </div>`;
  let go = null;
  // The action opens once this closes (it's the last screen of a turn).
  openModal(html, { onDismiss: () => (go ? go() : onDone && onDone()) });
  if (cards.some((c) => c.icon === "🎓")) {
    const icon = $("modalBody").querySelector(".splash-icon");
    if (icon && !reducedMotion()) icon.classList.add("glow-gold");
    celebrate({ colors: ["#ffd166", "#ffe08a", "#f2b52b"] });
  } else if (cards.some((c) => c.title === "You've gone pro!")) celebrate({ big: true });
  $("eventOk").addEventListener("click", closeModal);
  if (act) $("eventAct").addEventListener("click", () => {
    go = act.action.run;
    closeModal();
  });
}

/* ---------------------------------------------------------------------- */
/* Quick tutorial (after naming your player; replayable from the menu)     */
/* ---------------------------------------------------------------------- */
function tutorialPages() {
  return [
    { icon: "👋", title: `Welcome, ${escapeHtml(state.playerName || "rookie")}`, body: `You're an Excel esports rookie starting at the bottom: <b>League ${BAL.leagueCount}</b> of ${BAL.leagueCount}, in a <b>${gameLengthInfo(state.gameLength).name}</b> game (${BAL.leagueSize} per league). Win matches, climb the table and get promoted — all the way to League 1. Welcome to <b>CELLOG</b>, the spreadsheet slog: every cell counts.` },
    { icon: "🗓️", title: "Plan your day", body: `Each day you share out up to 24 hours with the sliders. <b>💼 Work ${BAL.workHoursRequired}h</b> pays the bills — $${BAL.dailyExpenses}/day living costs never stop — but preseason is paid <b>🏖️ annual leave</b>, so it's greyed out for now. Train skills, and keep <b>🏃 Gym</b>, <b>🌙 Sleep</b> (${BAL.idealSleep}h+), <b>🎮 Relax</b> and <b>🥗 Food</b> topped up. The small marker on each slider is the minimum to avoid losing ground; bars preview tomorrow — green up, red down.` },
    { icon: "🏋️", title: `This preseason: ${BAL.preseasonDays} days`, body: `No matches and no Work yet (it's paid 🏖️ annual leave), <b>all 7 skills</b> can be trained, and skill coaches are half price. Once the season starts only 1–3 <b>focus skills</b> a week can be trained — and they're exactly what that week's match tests. Tap <b>End Day ▶</b> for one day, or <b>End Week ▶▶</b> to play the week out.` },
    { icon: "🧑‍🏫", title: "Staff & money", body: `Skills train up to <b>${BAL.skillShopCapBase}</b> on your own. To go higher, hire that skill's <b>Coach</b> in Staff — one week at a time, paid up front. At $${SKILL_COACH_LEVELS[0].wage}/week a coach is a big chunk of your pay, so you can't hire everyone every week: spend where it counts.` },
    { icon: "⚔️", title: "Match day", body: `One match a week. Your stats set your <b>performance</b>, add some luck, and the higher match-day rating wins. Top ${BAL.playoffSize} reach the playoffs. <b>${BAL.relegationCount} are promoted</b>: the playoff champion, plus the next ${BAL.promotionTablePlaces === 1 ? "highest" : `${BAL.promotionTablePlaces} highest`} in the table — so a top-${BAL.promotionTablePlaces} finish always goes up. Every result is explained on its result screen, and ☰ <b>How to Play</b> has the full rules.` },
  ];
}

function openTutorial(i) {
  const pages = tutorialPages();
  const pg = pages[i];
  const last = i === pages.length - 1;
  const html = `
    <div class="splash tutorial">
      <div class="splash-icon">${pg.icon}</div>
      <div class="splash-title">${pg.title}</div>
      <p class="tutorial-body">${pg.body}</p>
      <div class="tutorial-dots">${pages.map((_, j) => `<span class="${j === i ? "on" : ""}"></span>`).join("")}</div>
      <div class="tutorial-nav">
        <button class="ghost-btn" id="tutBack" ${i === 0 ? "disabled" : ""}>◀ Back</button>
        <button class="primary-btn" id="tutNext">${last ? "Start playing ▶" : "Next ▶"}</button>
      </div>
      ${last ? "" : `<button class="link-btn tutorial-skip" id="tutSkip">Skip tutorial</button>`}
    </div>`;
  // Closing it at any page counts as seen.
  openModal(html, {
    onDismiss: () => {
      state.tutorialSeen = true;
      saveState();
    },
  });
  if (i > 0) $("tutBack").addEventListener("click", () => openTutorial(i - 1));
  $("tutNext").addEventListener("click", () => (last ? closeModal() : openTutorial(i + 1)));
  if (!last) $("tutSkip").addEventListener("click", closeModal);
}

function openHowTo() {
  const B = BAL;
  const ul = (items) => `<ul class="howto-list">${items.filter(Boolean).map((i) => `<li>${i}</li>`).join("")}</ul>`;
  const tbl = (head, rows) =>
    `<table class="perf-table howto-table"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
      .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
      .join("")}</tbody></table>`;
  const sections = [];
  const sec = (id, icon, title, body) => sections.push({ id, icon, title, body });
  const pct = (x) => `${+(x * 100).toFixed(1)}%`;
  const itemNow = (it) => [it.rest ? `+${it.rest} Rest` : "", it.composure ? `+${it.composure} Calm` : ""].filter(Boolean).join(", ");
  const itemCrash = (it) => (it.crash ? [it.crash.rest ? `−${it.crash.rest} Rest` : "", it.crash.composure ? `−${it.crash.composure} Calm` : ""].filter(Boolean).join(", ") : "none");

  sec("day", "🗓️", "Your day", `
    <p class="howto-lead">You're an Excel esports rookie. Each day you share out up to 24 hours with the sliders, then press <b>End Day</b>.</p>
    ${tbl(["Slider", "Builds", "Minimum"], [
      ["📈 Skills (7)", "that skill", `${B.skillDecayThresholdHours}h each`],
      ["🏃 Gym", "Physical Health", `${B.skillDecayThresholdHours}h`],
      ["🥗 Food", "Nutrition", `${B.skillDecayThresholdHours}h`],
      ["🌙 Sleep", "Rest", `${B.idealSleep}h`],
      ["🎮 Relax", "Calm", `${B.relaxComposureThreshold}h`],
      ["💼 Work", "pay, keeps the job", `${B.workHoursRequired}h (none on leave)`],
    ])}
    ${ul([
      `<b>🏆 As a pro</b> some minimums change: 🌙 Sleep <b>${B.proSleepWithDrinks}h</b> with a 🥤 energy drink in the fridge (else ${B.idealSleep}h), 🏃 Gym <b>${B.proGymMin}h</b>, 🎮 Relax <b>${B.proRelaxMin}h</b>, and 📱 Pro Duties replace Work (see 💼 Work & money).`,
      "Below its <b>minimum</b> (the tick on each slider) a stat slips instead of growing. The slider track turns green when you've met it, red when you haven't.",
      "Short on screen? <b>⚙️ Settings → 📐 Compact plan</b> swaps every slider for <b>− 2h +</b> beside its bar, so the whole day fits on one screen. Hold − or + to keep going. The hours turn <b>green</b> once they meet the minimum, <b>red</b> when they don't, <b>blue</b> for hours on a row with no minimum (👪 Support, a course) and stay grey otherwise (including when 🛡️ means it won't rust anyway).",
      "Each bar previews <b>tomorrow</b>: green for a gain, red for a loss.",
      `Preseason and the off-season: all 7 skills can be trained. In the season only that week's <b>1–3 focus skills</b> can (1 skill ${Math.round(B.focusSkillOdds[1] * 100)}% of weeks, 2 skills ${Math.round(B.focusSkillOdds[2] * 100)}%, 3 skills ${Math.round(B.focusSkillOdds[3] * 100)}%) — and they're exactly what the week's match tests.`,
    ])}`);

  sec("buttons", "▶️", "End Day & End Week", ul([
    "<b>End Day ▶</b> plays one day.",
    "Before it does, it warns you about hours that won't do anything today: a skill already at its cap (beyond the 1h that stops rust, or all of them when 🛡️ a coach or its XP holds it anyway), 📱 Pro Duties with nowhere to go, 👪 Support past what fills its bar, or 🌙 Sleep, 🎮 Relax, 🥗 Food and 🏃 Gym past the fewest hours that give exactly the same day (say, Sleep past 8h with nothing training — the Sleep row then reads \"nothing training\" instead of its ×training).",
    "<b>To Match ▶▶</b> repeats today's plan up to and including the next match, then shows the result plus a week summary. Outside the season it's <b>End Week ▶▶</b> (up to 7 days).",
    "It stops early so you can re-plan on an injury, losing or finding a job, going pro, burnout, a new technique, a pro running out of 🥤 energy drinks, or Nutrition shrinking the day below your plan. Each of those also gets its own screen.",
    "Hours you haven't assigned are lost — they never carry over. If any are left when you press either button, it asks first.",
  ]));

  sec("rest", "🌙", "Rest & training speed", `
    ${ul([
      `${B.idealSleep}h sleep holds Rest. Each hour short costs 1.3 a day; each hour over adds 1.4 (up to 3 extra hours).`,
      "Rest sets how fast <b>skills and Gym</b> train:",
    ])}
    ${tbl(["Rest", "Training"], [[`${B.restTrainingBoostFloor} or less`, "×1"], ["85", "×1.5"], ["100", "×2"]])}
    ${ul([`<b>⚡ Overcharge:</b> with Rest already at 100, every hour of sleep past what Rest needs pushes that day's training higher:`])}
    ${tbl(["Sleep at Rest 100", "Training", "🏆 Pro with a 🥤 drink"], [4, 5, 6, 7, 8, 9, 10, 11, 12].map((h) => [`${h}h`, h < B.idealSleep ? "—" : `×${+restTrainingMultiplier(100, h, B.idealSleep).toFixed(2)}`, `×${+restTrainingMultiplier(100, h, B.proSleepWithDrinks).toFixed(2)}`]))}
    ${ul([`<b>🥤 A pro's energy drinks:</b> with a drink in the fridge, Rest needs only <b>${B.proSleepWithDrinks}h</b> of sleep (the Calm bonus still needs ${B.idealSleep}h / ${B.idealSleep + 1}h). Each night under ${B.idealSleep}h uses a drink. The fridge holds <b>${B.fridgeSize}</b>, and any day with an hour past what Pro Duties require restocks it — the thin blue strip along the top of the 🌙 Sleep bar, and 🥤 5/8 on its row (🥤 5/8 → 8 when today's plan restocks it, → 4 when it uses one). None on annual leave or at camp (Rest needs ${B.idealSleep}h there); the sponsor restocks it when the season starts. To Match / End Week stops if it runs out.`])}
    ${ul([`Rest below <b>${B.restDragThreshold}</b> wears down Physical Health and Calm — more the lower it goes.`])}`);

  sec("calm", "🎮", "Calm & Chill", `
    ${ul([
      `${B.relaxComposureThreshold}h Relax holds Calm (${B.proRelaxMin}h as a pro). Each hour short costs ${B.relaxComposureRelief} a day; each extra hour adds ${B.relaxComposureRelief}. Training doesn't touch it.`,
      `Sleep adds a bonus: <b>+${B.sleepComposureBonusIdeal}</b> at ${B.idealSleep}h, <b>+${B.sleepComposureBonusLong}</b> at ${B.idealSleep + 1}h or more.`,
      `<b>😎 Chill:</b> Calm past 100 becomes a reserve — it builds at half rate up to +${B.calmBankCap - 100}, fades ${B.calmBankFade} a day, and is used up first on short-Relax days. Matches count Calm as 100 at most.`,
      `<b>Burnout:</b> hit 0 Calm and skill training drops to ${Math.round(B.burnoutEffectivenessMult * 100)}% until Calm is back to ${B.burnoutRecoverThreshold}.`,
    ])}
    ${tbl(["Calm on match day", "Your skills count"], [[`${B.composureMatchMid}+`, "100%"], [`${B.composureMatchLow}–${B.composureMatchMid - 1}`, "75%"], [`under ${B.composureMatchLow}`, "50%"]])}`);

  sec("support", "👪", "Support", ul([
    `Family & friends back you whatever happens — but their support is pressure too. In weeks with a match of yours (the regular season, your playoffs, and the whole preseason leading into an invitational) the <b>👪 Support</b> bar starts <b>50% good</b> (pink), <b>50% bad</b> (grey) — the number on the row is the good part.`,
    `<b>🏆 As a pro</b> the stakes are higher: the bar starts match weeks at <b>${B.proSupportStart}% good</b> (the psychologist and tickets add to that), and you can give it up to <b>${B.proSupportMaxHours}h</b> a day.`,
    `Each hour (up to ${B.supportMaxHours} a day, no minimum) turns <b>${B.supportPerHour}%</b> of it good, down to a <b>pressure floor</b> of bad (the hatched end) that grows with the stakes: <b>${B.supportFloors.regular}%</b> in the regular season, <b>${B.supportFloors.playoffs}%</b> in the playoffs, <b>${B.supportFloors.final}%</b> in a Final, and <b>${B.supportFloors.event.join("% / ")}%</b> in an invitational's games 1 / 2 / 3 (the bar builds all preseason and carries through all three).`,
    `On match day it's rolled: a <b>good day</b> adds <b>+${B.supportEffect}</b> to your match-day rating, a <b>bad day</b> takes ${B.supportEffect} off. Head to Head shows it under Luck, which adds the random draw and Support together. The bar starts again at 50/50 after each league or playoff match.`,
    `<b>🧠 Sports Psychologist</b> (Staff): while hired, the bar starts match weeks at <b>${UPGRADES.psych.levels.map((l) => l.supportStart).join(" / ")}%</b> good (Lv1 / 2 / 3) instead of 50%.`,
    `<b>${FAMILY_TICKETS.icon} ${FAMILY_TICKETS.name}</b> (Items, $${FAMILY_TICKETS.price}): <b>+${FAMILY_TICKETS.good}%</b> good for your next match — once per match, each invitational game too. Neither goes past the pressure floor.`,
  ]))

  sec("nutrition", "🥗", "Nutrition & day length", ul([
    `Nutrition sets how many hours tomorrow has: <b>${B.dailyHoursFloor}h</b> at ${B.nutritionHoursCapLow} or below, rising to the full <b>${B.dailyHoursCeiling}h</b> at ${B.nutritionHoursCapHigh}+.`,
    `Under ${B.skillDecayThresholdHours}h of Food a day, Nutrition drops.`,
    `<b>🍝 Carb loading:</b> once Nutrition is already at 100, each Food hour past ${B.skillDecayThresholdHours}h banks one extra hour for <b>tomorrow only</b> (up to +${B.carbLoadMaxHours}h). It moves hours between days rather than adding any. The thin orange strip along the top of the 🥗 Food bar shows today's carb-loaded hours, with tomorrow's from your plan faint (or red if fewer). End Week / To Match carry on with your plan as it is, so extra hours you haven't assigned go unused (the summary says how many).`,
  ]));

  sec("health", "🏃", "Health & injuries", ul([
    "Low Physical Health caps how much your skill training helps (the <b>×0.86 skill</b> on the Gym row).",
    `Health caps at <b>${B.statCapBase}</b> unless a Sports Physio is hired. Under ${B.skillDecayThresholdHours}h of Gym (${B.proGymMin}h as a pro) it slowly detrains — even at its cap, whatever the training boost.`,
    `Every Gym hour adds <b>${pct(B.injuryChancePerHour)}</b> injury chance that day (${B.gymMaxHours}h = ${pct(B.gymMaxHours * B.injuryChancePerHour)}); the Gym row shows it as <b>#% 🤕</b>. A pro's sponsored sessions are more for show: half the risk an hour.`,
    `An injury costs ${B.injuryPhysLoss[0]}–${B.injuryPhysLoss[1]} Health and locks the Gym for ${B.injuryDaysRange[0]}–${B.injuryDaysRange[1]} days. A hired 🧊 Recovery Program takes 1–3 days off — even hired after you're hurt (at least 1 day left; once per injury). It never stops you playing matches.`,
  ]));

  sec("rust", "📉", "Skill rust", ul([
    `A skill trained under ${B.skillDecayThresholdHours}h a day — or locked because it's not in focus — slowly rusts (about half a point a week).`,
    "A hired <b>Coach</b> stops their skill rusting at all, trained or not. Under 1h, a skill that won't rust (coached, or at its XP) shows <b>🛡️</b> after its number and a blue-grey slider instead of red. <b>🧑‍🏫 –</b> means no coach (tap it for Staff).",
    "Above its ceiling a skill is never cut down: 1h a day holds it.",
    "<b>🎓 Experience is a floor:</b> a skill never rusts below its XP.",
  ]));

  sec("specs", "⭐", "Specialisations", ul([
    `Pick <b>${B.specialisationCount} specialisations</b>. They can reach your best league's skill cap; the other ${7 - B.specialisationCount} skills stop <b>${B.otherSkillCapGap} lower</b>:`,
    `League 5: ${LEAGUE_SKILL_CAP[5]} / ${LEAGUE_SKILL_CAP[5] - B.otherSkillCapGap} · League 4: ${LEAGUE_SKILL_CAP[4]} / ${LEAGUE_SKILL_CAP[4] - B.otherSkillCapGap} · League 3: ${LEAGUE_SKILL_CAP[3]} / ${LEAGUE_SKILL_CAP[3] - B.otherSkillCapGap} · League 2: ${LEAGUE_SKILL_CAP[2]} / ${LEAGUE_SKILL_CAP[2] - B.otherSkillCapGap} · League 1: ${LEAGUE_SKILL_CAP[1]} / ${LEAGUE_SKILL_CAP[1] - B.otherSkillCapGap}. A coach still sets each skill's own ceiling.`,
    `Change them any time (Career → ⭐ Specialisations), but a skill that stops being one <b>drops to the lower cap</b> straight away — or only to its <b>XP</b>, if that's higher.`,
    `Every rival has 3 specialisations too — fixed for good. A mid-table rival's ⭐ skills sit ${B.rivalBelowCap} under their league's cap, higher or lower with their rating. Tap a rival to see them.`,
  ]));

  sec("xp", "🎓", "Experience", ul([
    `Every match a <b>⭐ specialisation</b> is in focus earns it <b>+${B.xpPerMatch * B.xpSpecMult} XP</b>, win or lose — <b>+${B.xpPerMatch * B.xpSpecMult * B.xpPlayoffMult}</b> in a playoff match. A focus skill that isn't a ⭐ earns nothing in the league, and <b>+${B.xpPerMatch}</b> in a playoff. Up to ${B.xpMax} per skill, and it never rusts.`,
    `When a ⭐ reaches <b>XP ${B.xpMax}</b> (its bar's strip turns gold) you're told — and its ⭐ turns <span class="star-maxed">⭐</span> red while another skill could still use it (tap it to change your specialisations): it earns no more, and its XP holds it, so another skill could use the ⭐. Best once it's at its cap — a skill that stops being a ⭐ can't train past the lower cap.`,
    `Only earned while you play in <b>League ${B.xpFromTier} or higher</b> — in League 5 there's none yet, and a relegation back there pauses it.`,
    `<b>XP is a floor:</b> a skill never rusts below its XP, and if it stops being a ⭐ specialisation it only drops to its XP (when that's above the lower cap). Max a skill's XP and it stays at 100 whichever skills are your ⭐ — so you can swap them around.`,
    `A ⭐ fills in about 3–5 seasons. To fill all seven, <b>rotate your ⭐s</b> (Career) — swap one out once its XP is high (it only drops to its XP), and a new one starts earning. Done well, all seven take about 10–13 seasons. It shows as the violet strip along the top of each skill bar (<b>XP</b> beside the number), with the next match's gain faint after it.`,
    `Experience makes you <b>finish faster</b>: a minute per ${B.xpPerMinute} XP across the week's focus skills. The faster finish settles a dead heat (see Match day).`,
  ]));

  sec("match", "⚔️", "Match day", ul([
    `Each side's <b>match-day rating</b> = performance × ${B.perfWeight} + focus-skill edge + luck. Higher wins. Rating isn't part of it — it rises and falls with your results as a record.`,
    `Performance comes from your stats (skills ${Math.round(PERF_WEIGHTS.skill * 100)}%, Health ${Math.round(PERF_WEIGHTS.phys * 100)}%, Calm ${Math.round(PERF_WEIGHTS.composure * 100)}%, Rest ${Math.round(PERF_WEIGHTS.rest * 100)}%). Skills means all 7, averaged — the week's focus skills count separately, in the edge. A rival's comes from their 7 skills, with Health, Calm and Rest at ${B.rivalCondition}.`,
    `<b>🎯 Focus-skill edge:</b> whoever has the better average in the week's focus skills gets <b>${B.skillEdgeWeight}</b> match-day rating for every point they're ahead.`,
    `<b>⏱ Dead heats:</b> if the two match-day totals end up level, the <b>faster finish</b> wins — about 1 even game in 4. No draws, league or playoffs.`,
    `<b>Finish time:</b> nobody takes longer than ${B.finishLimit}:00. Every ${B.xpPerMinute} XP (your focus skills' average) finishes a minute sooner, and the day's form takes off another 0–${B.finishFormSpread} minutes. Rivals' experience comes with their league (League 5: ${B.rivalXpByTier[5]}, 4: ${B.rivalXpByTier[4]}, 3: ${B.rivalXpByTier[3]}, 2: ${B.rivalXpByTier[2]}, 1: ${B.rivalXpByTier[1]}).`,
    "Luck is random for both sides and is drawn so you win exactly as often as the win chance says. It's usually a small nudge; upsets always stay possible. A win by just a point or two means it was only just clear of a dead heat.",
    "The result screen explains every number; the next-match preview shows both sides' focus skills.",
  ]));

  // Only once you're there.
  if (inTop()) sec("top", "🏛️", TOP_LEAGUE_NAME, ul([
    `<b>${topSize()} players</b>, you included. ${roundsFor(TOP_TIER)} rounds (the round robin ${BAL.topRoundRobins === 1 ? "once" : `${BAL.topRoundRobins} times over`}), then a top-${TOP_PLAYOFF_SIZE} playoff. Nobody is relegated. The goal: <b>${TOP_LEAGUE_NAME} Champion</b>.`,
    ...(topSize() % 2 ? [`🛌 <b>Bye weeks:</b> with ${topSize()} players, each round one sits out — you once per round robin. No match that week and no Knowledge check; you choose how to use it: <b>🏋️ Train</b> (every skill trainable that week), <b>🔍 Scout</b> (+${B.byeScoutEdge} focus-skill edge in your next match) or <b>🧘 Recover</b> (Rest, Calm and Health recover ${B.byeRecoverMult}× as fast). 👪 Support keeps building to your next match; staff contracts still end on day 7.`] : []),
    `Your seven case skills are mastered and held at 100 by their XP. Matches here are about three skills: ${TOP_SKILLS.map((k) => `${k.icon} ${k.name}`).join(", ")} — no coaches, no caps. They earn XP like any other.`,
    `<b>🧬 Single-Cell Solutions</b> counts double in the focus-skill edge. <b>⌨️ Speed &amp; Shortcuts</b> makes you finish up to ${TOP_SPEED_MAX_SECONDS / 60} minutes sooner (at 100).`,
    `<b>✨ Signature moves</b> arrive like techniques (Pro Duties hours past the week's required hours master them), but each is a lasting bonus, never a penalty: ${TOP_TECHNIQUES.filter((t) => !t.granted).map((t) => `${t.name} (${t.desc})`).join("; ")}.`,
    `<b>🛡️ Unbeaten trophy:</b> win every regular-season match of a ${TOP_LEAGUE_NAME} season.`,
  ]));

  if (pyUnlocked() && state.python && state.python.revealed) sec("py", "🐍", PY_EVENT_NAME, ul([
    `At the end of a preseason you join — a must in your second year at the top, your choice from the fourth: <b>best of ${PY_GAMES}</b> against <b>${PY_RIVAL.name}</b> (Python ${PY_RIVAL.python}), a game on each of the last ${PY_GAMES} days — all ${PY_GAMES} are always played. An exhibition — no rating, prize or record at stake.`,
    `Python stands in for the focus skills: it's the skill part of performance and the focus-skill edge. Health, Calm, Rest, luck and finish time count as usual (${PY_RIVAL.name}'s condition is ${PY_RIVAL.condition}). Each game earns its skill <b>+${B.xpEventPerGame} XP</b>, win or lose (it sets your finish time).`,
    `During the preseason your ${TOP_LEAGUE_NAME} skills are set aside (frozen). Two sliders: 🐍 Python (never rusts) and 📚 the course, its parts in order: ${PY_COURSE.map((t, i) => `${t.icon} ${t.name} (${pyCourseHours(i)}h — ${t.desc})`).join(", ")}.`,
    `Your first win brings a signature move for the league: <b>Python in Excel</b> — +2 on every focus skill in the edge, finish 30s sooner.`,
    `<b>Finishing the game:</b> top of the ${TOP_LEAGUE_NAME} table, its playoffs, the ${PY_EVENT_NAME} and the invitational that follows it — each at least once, in any years.`,
    `<b>🧹 Clean sweep trophy:</b> win all ${PY_GAMES} games (3–0). Any year — not needed to finish the game.`,
    ...(eduOn() ? [`📘 Knowledge mode: each game's Knowledge check is on Python in Excel and pandas, its general question from the invitational's own set. Once you've played it, those join your general questions (marked 🐍).`] : []),
  ]));

  if (mobRevealed()) sec("mob", "📱", MOB_EVENT_NAME, ul([
    `At the end of a preseason you join: <b>best of ${PY_GAMES}</b> against <b>${MOB_RIVAL_NAME}</b>, a game on each of the last ${PY_GAMES} days — all ${PY_GAMES} are always played. It's offered from League 4 up in a preseason after a season <b>without a promotion</b> (you stayed put or went down)${inTop() ? ", and any year at the top from your fourth" : ""}. The first one is a must; after that you can join or not.`,
    `He plays to your league: 📱 Mobile Excel ${[4, 3, 2, 1].map((t) => `${MOB_BY_TIER[t].mobile} in League ${t}`).join(", ")}${inTop() ? `, ${MOB_BY_TIER[0].mobile} at the top` : ""}. Mobile Excel stands in for the focus skills in the series; Health, Calm, Rest, luck and finish time count as usual. Each game earns its skill <b>+${B.xpEventPerGame} XP</b>, win or lose (it sets your finish time).`,
    `Two sliders${inTop() ? " (instead of everything else at the top)" : ", alongside your seven skills"}: 📱 Mobile Excel (never rusts) and 📚 the course, its parts in order: ${MOB_COURSE.map((t, i) => `${t.icon} ${t.name} (${evCourseHours("mob", i)}h — ${t.desc})`).join(", ")}.`,
    `No rating or record at stake. Win the series for a prize — ${[4, 3, 2, 1].map((t) => `$${fmt(MOB_BY_TIER[t].prize)} in League ${t}`).join(", ")}${inTop() ? `, $${fmt(MOB_BY_TIER[0].prize)} at the top` : ""} — and a 🏆 trophy. A 3–0 is a 🧹 clean sweep: a trophy of its own.`,
    ...(eduOn() ? [`📘 Knowledge mode: each game's Knowledge check is ${EDU.phoneQs} questions on Excel on mobile (in place of a function), then which function-list category a function is under (in place of the general question). Once you've played it, both sets join your general questions (marked 📱).`] : []),
  ]));

  // Each Triangle Series, once revealed.
  TRI_IDS.filter((id) => evRevealed(id)).forEach((id) => {
    const E = EVENTS[id], [A, B] = evRivals(id);
    if (E.ko) {
      const t0 = TRI_BY_TIER[TOP_TIER];
      sec(id, E.icon, E.name, ul([
        `A 🧩 <b>knockout</b> against ${koRivalNames(id)} at the end of a preseason you join (the first is a must). All four are seeded by rating, you included: 1 v 4 and 2 v 3 in the semi-finals, on the preseason's second-last day. On the last day the winners play the final and the losers play for third.`,
        `They play to your level: ${E.skill.name} ${t0.skill + TRI_SPREAD}, ${t0.skill} and ${t0.skill - TRI_SPREAD}. ${E.skill.name} stands in for the focus skills; Health, Calm, Rest, luck and finish time count as usual. Each game earns its skill <b>+${BAL.xpEventPerGame} XP</b>, win or lose (it sets your finish time).`,
        `Two sliders (instead of everything else at the top): ${E.skill.icon} ${E.skill.name} (never rusts) and 📚 the course, its parts in order: ${E.course.map((t, i) => `${t.icon} ${t.name} (${evCourseHours(id, i)}h — ${t.desc})`).join(", ")}.`,
        `No rating or record at stake. Prizes for the top three: $${fmt(Math.round(t0.prize * KO_PRIZE_SHARE[0]))}, $${fmt(Math.round(t0.prize * KO_PRIZE_SHARE[1]))} and $${fmt(Math.round(t0.prize * KO_PRIZE_SHARE[2]))} — and a 🏆 trophy for the winner.`,
        ...(eduOn() ? [`📘 Knowledge mode: each game's Knowledge check is on ${EDU_BANK_INFO[id].what}, its general question from the invitational's own set. Once you've played it, they also turn up in your normal checks now and then, and its general questions join yours (marked ${E.icon}).`] : []),
      ]));
      return;
    }
    sec(id, E.icon, E.name, ul([
      `A 🔺 <b>Triangle Series</b> against <b>${A.name}</b> and <b>${B.name}</b> at the end of a preseason you join (the first is a must). Day 1 you play ${A.name}, day 2 ${B.name} — and they play each other. Day 3 is the final: whoever won both against whoever won one. All three 1–1? A <b>three-way final</b>, where you have to beat both. Lose both group games and you watch the final.`,
      `They play to your league: ${E.skill.name} ${Object.keys(TRI_BY_TIER).map(Number).filter((t) => t >= E.firstTier || id === "lam").reverse().map((t) => `${TRI_BY_TIER[t].skill + TRI_SPREAD}/${TRI_BY_TIER[t].skill - TRI_SPREAD} ${t === TOP_TIER ? "at the top" : `in League ${t}`}`).join(", ")}. ${E.skill.name} stands in for the focus skills; Health, Calm, Rest, luck and finish time count as usual. Each game earns its skill <b>+${BAL.xpEventPerGame} XP</b>, win or lose (it sets your finish time).`,
      `Two sliders${E.firstTier === TOP_TIER || inTop() ? " (instead of everything else at the top)" : ", alongside your seven skills"}: ${E.skill.icon} ${E.skill.name} (never rusts) and 📚 the course, its parts in order: ${E.course.map((t, i) => `${t.icon} ${t.name} (${evCourseHours(id, i)}h — ${t.desc})`).join(", ")}.`,
      `No rating or record at stake. Win the final for a prize and a 🏆 trophy. Win all three games for a 🧹 <b>clean sweep</b>; win a three-way final for 🔺 <b>Last One Standing</b>.`,
      ...(eduOn() ? [`📘 Knowledge mode: each game's Knowledge check is on ${EDU_BANK_INFO[id].what}, its general question from the invitational's own set. Once you've played it, they also turn up in your normal checks now and then, and its general questions join yours (marked ${E.icon}).`] : []),
    ]));
  });

  sec("season", "📅", "Season & leagues", `
    ${ul([
      `<b>Game length:</b> this is a <b>${gameLengthInfo(state.gameLength).name}</b> game — ${gameLengthSummary(state.gameLength)}. Each length (Short, Half, Full) has its own save: ☰ → ⚙️ Settings → 🎮 Games.`,
      `<b>Preseason:</b> ${B.preseasonDays} days of training. <b>Regular season:</b> ${B.seasonRounds} rounds, one match a week, all scheduled in advance.`,
      `Top <b>${B.playoffSize}</b> of ${B.leagueSize} reach the knockout playoffs (${playoffFormatText()}).`,
      `Miss the playoffs: a ${B.trainingCampDays}-day <b>off-season</b>; knocked out: off-season for the rest of the playoff window. Either way it runs to the day of the Final — the year's last day. Reach the Final and the new year starts straight after it.`,
      `<b>🏕️ Training camp:</b> spend the off-season at an all-inclusive camp instead of at home — <b>$${CAMP.dayCost} a day</b> for the days left, paid up front (it covers living costs). Camp life takes ${CAMP.activityHours}h a day and runs Sleep, Relax, Food and Gym for you (as if you'd planned an hour over each one's minimum; no injuries — if you're already injured, rehab replaces the Gym session and holds Health); the other ${24 - CAMP.activityHours}h are all for skills, with 8h sleep's usual training boost (${campTrainingText()} once Rest is full), every support role at the best level your league allows and a coach on every skill at the best level you've unlocked. Work stops: unpaid leave (pros keep their pay — it counts as Pro Duties); a job search waits; hired staff are paused, and there's no hiring until it's over. Choose it when your season ends, or later from the top bar — the price drops each day. Either way, every skill slider goes back to 0h when the season ends, so the off-season starts with a fresh plan.`,
      `${B.leagueCount} leagues — you start in League ${B.leagueCount}. <b>${B.relegationCount} go up</b> from each: the playoff champion plus the next ${B.promotionTablePlaces} highest in the table. Bottom ${B.relegationCount} go down.`,
      "Every rival plays real simulated matches — all tables are live. Tap a name to see their season.",
      `<b>Rating</b> (🏆) is a record of your results: it sets prize money and breaks table ties, but isn't part of a match. <b>Table position</b>: most wins first; players level are split by their games against each other, then by rating.`,
      "<b>Match History</b> shows your <b>upcoming</b> matches (the rest of the season, then your playoff path), your past matches, and every league result for this season and last.",
    ])}`);

  sec("edu", "📘", "Knowledge mode", ul([
    `On for new games — change it any time in ☰ → ⚙️ Settings → 📘 Knowledge mode. It's <b>${eduModeLabel()}</b> for this game.`,
    `It asks about the ${EDU_CORE.length} functions that matter in Excel esports. Switch on <b>📚 Completionist</b> to add Excel's other ${EDU_LIST.length - EDU_CORE.length} (finance, deep statistics, cube and web functions…) — they don't count towards Completion, but mastering everything earns a trophy of its own. Switch the questions off for pure management.`,
    "Before every match there's a <b>Knowledge check</b> on one real Excel function (from Microsoft's reference): how many <b>mandatory</b> and <b>optional</b> arguments it has, <b>each argument in order</b>, then <b>what it does</b>. Four choices each, no timer.",
    `<b>📘 Knowledge</b> (in the Menu, once you've mastered something): every function and question you've mastered, with its answers — one card each. Filter by type, search, sort A–Z or newest, and tap ☆ to keep favourites (saved with this game) — or tap <b>☆ Favourite</b> on a check's review the moment you master something.`,
    `<b>🆕 New Features</b> (when you're pro): each pro week starts with ${B.proStudyQs} questions on Excel features still in preview (${eduNewOpen(EDU_NEW_QS).length} questions${EDU_NEW_RAW.asOf ? `, as of ${EDU_NEW_RAW.asOf}` : ""}). Each one right takes 1h a day off that week's Pro Duties (${B.proDutyHoursMax}h → ${B.proDutyHoursMax - B.proStudyQs}h). Once they're all mastered, your unmastered general questions fill in. If Microsoft removes a feature, its questions go — mastery and favourites too; once it reaches everyone's Excel, its questions join the general ones. They don't count towards Completion.`,
    `Every check ends with one 💡 <b>general question</b> — Windows keyboard shortcuts, PivotTables, tables, charts, formats, references, errors and more (${EDU_GEN.length} in all; a shortcut is asked either way round — which keys, or what they do). It's a quarter of Knowledge's share of the match, and is mastered on its own: answer it right once. New ones come before repeats: the week's focus skills, then any skill at your level, then the next league's. Getting it wrong never stops the function being mastered.`,
    `<b>⚖️ Share of match performance:</b> a slider from 0% to ${Math.round(EDU.maxShare * 100)}% (${Math.round(EDU.defaultShare * 100)}% to start; this game: ${Math.round(eduShare() * 100)}%), taken from Skill, Health, Calm and Rest in proportion — three quarters for the function questions, one for the general one. Rivals answer too — about ${Math.round(EDU_RIVAL_ACC[5] * 100)}% right in League 5, up to ${Math.round(EDU_RIVAL_ACC[TOP_TIER] * 100)}% at the top — so turning it up pays when you get more right than your league's rivals, and costs you when you get fewer. At 0% it's practice only: questions are still asked and mastered, but your answers don't affect matches.`,
    "Functions follow the week's focus skills, and your league sets the hardest you can be asked — simple ones like SUM and TODAY in League 5, rarer ones as you climb. The wrong answers get closer to the right one as you climb too.",
    "Get every question right in one go and that function is <b>🏅 mastered</b>: it isn't asked again until you've mastered the rest. Ones you got wrong come back sooner. Career and Completion count how many you've mastered.",
    "The check comes on match day itself: End Day asks before playing it, and End Week runs the days up to it, then pauses to ask (a week cut short — by an injury, say — never asks early). It opens with a lead-in — what's coming and what it's worth — and starts when you tap <b>Start</b>, so a quick second tap can't answer the first question. Once started, a Knowledge check has to be finished — there's no ✕, and an answer given stays given (even if you close the app).",
    ...(EVENT_IDS.some((id) => evRevealed(id)) ? [`<b>📘 Training checks:</b> in an invitational's preseason, each full week before its games ends with ${EDU.trainFns} functions from the invitational's own set${evRevealed("pq") ? ` (⚡ Power Query: ${EDU.trainGroups} groups)` : ""}${mobRevealed() ? ` (📱 Mobile: ${EDU.trainFns * EDU.phoneQs} phone questions)` : ""} (two checks in a Full game, one in a Half, none in a Short). No match — the share you get right goes straight into the invitational's skill (up to +${EDU.trainSkill}) and its course (up to +${EDU.trainCourse}h), and mastery counts as usual.`] : []),
  ]));

  if (state.gameComplete) sec("retire", "🏖️", "Retirement", ul([
    `Once you've finished the game you can <b>retire from the league</b> (Career → 🏖️ Retirement). It starts with the next year, and you can come back to the ${TOP_LEAGUE_NAME} the same way.`,
    `Retired, a year is <b>${RETIRED_BLOCKS} invitationals</b>, one every ${BAL.preseasonDays} days: before each you pick which (each at most once a year) or none, and its sliders replace everything else, as at the top. No league matches.`,
    `No Work or Pro Duties — you're paid your work rate every day (no sponsorship).`,
    ...(eduOn() ? [`📘 Each day brings an optional <b>practice Knowledge check</b>, from Excel and every invitational you've played — no match at stake, just mastery.`] : []),
  ]));

  sec("completion", "📈", "Completion", ul([
    `<b>Completion</b> (in Career) is how much of CELLOG you've done: every goal listed there counts — partly done counts partly. It never goes back down while a goal slips (rust, a lost title); each goal keeps its best.`,
    `Each pro technique${inTop() ? " and signature move" : ""} counts half a goal.`,
  ]));

  sec("money", "💼", "Work & money", `
    ${ul([
      `Work <b>${B.workHoursRequired}h/day</b>, except on annual leave (below). Pay starts at $${B.workPayMin}/day and rises $${B.payRaisePerYear} at each year end, up to $${workPayCap()}/day. Pay never drops: losing a job keeps your rate for the next one. Living costs are <b>$${B.dailyExpenses}/day</b>, always.`,
      `<b>🏖️ Annual leave:</b> the ${B.preseasonDays}-day preseason is paid time off — no Work or Pro Duties, full pay, no chances at risk, and used chances still come back on time. A job search carries on as normal. Skill coaches are half price.`,
      `<b>Overtime:</b> up to ${B.overtimeMaxHours}h extra at half your hourly rate ($${Math.round(B.workPayMin / B.workHoursRequired / 2)}/h at $${B.workPayMin}/day).`,
      `<b>🎁 Playoff sponsorship:</b> while you're in the playoffs your employer gives you ${B.workHoursRequired - B.playoffWorkHours}h a day off — Work needs only <b>${B.playoffWorkHours}h</b>, still at full pay, until you're knocked out or the Final's played. Work drops to ${B.playoffWorkHours}h in your plan by itself; hours from ${B.playoffWorkHours}h to ${B.workHoursRequired}h earn nothing extra (overtime still starts above ${B.workHoursRequired}h), and End Day asks before spending them.`,
      `Short on Work hours? You keep your pay but lose part of a <b>chance</b> (back after ${B.strikeWindowDays} days). Lose all ${fmt1(B.strikesToFire)} and you're fired.`,
      `Fired: the Work slider becomes <b>Job Search</b> — ${B.jobSearchHoursRange[0]}–${B.jobSearchHoursRange[1]}h in total gets you hired, at least ${B.jobSearchMinHours}h a day. Your pay rate carries over to the new job.`,
      `<b>Go pro</b> automatically once you've reached League ${B.goProLeagueTier} (ever) and your 7 skills average ${B.goProAverage[2]}+ (${B.goProAverage[1]}+ once you've reached League 1). You stay pro to the end of the year whatever your skills do; it's renewed only if they still average that when the year ends — if not, you're back to finding a job. Pro: ${proDutiesText()}${proDutiesWhy()}, from $${B.proPayMin}/day (or your work pay, if that's higher), +$${B.payRaisePerYear} at each year end with no limit. Losing the sponsor never lowers your pay: the next job pays your pro rate, up to a day job's $${workPayCap()}.`,
      `<b>🏆 A pro's day:</b> the sponsor's 🥤 energy drinks cut the sleep Rest needs to ${B.proSleepWithDrinks}h (see 🌙 Rest), and every hour past that boosts training — but 🏃 Gym needs ${B.proGymMin}h (half the injury risk an hour), 🎮 Relax ${B.proRelaxMin}h, and 👪 Support starts match weeks at ${B.proSupportStart}% (up to ${B.proSupportMaxHours}h a day). Lose the sponsor and it all goes straight away.`,
    ])}
    ${tbl(["Prize money", ""], [
      ["Win", `$${B.prizeWinBase} + rating ÷ ${B.prizeRatingDiv}`],
      ["Loss", B.prizeLoss ? `$${B.prizeLoss}` : "nothing"],
      ["Playoff champion", `+$${B.championCash.toLocaleString()}, +${B.championRating} rating`],
    ])}
    ${ul(["The new-year screen sums up the year's money: pay, prizes and spending."])}`);

  sec("staff", "🧑‍🏫", "Staff", `
    ${ul([
      `Skills train to <b>${B.skillShopCapBase}</b> on your own. A hired <b>Coach</b> raises that skill's ceiling (Lv1 60 … Lv5 100), trains it faster and stops it rusting — never past your <b>league cap</b> (see ⭐ Specialisations).`,
      "<b>Support staff</b> (Physio, Nutritionist, Manager, Sleep App, Meditation, Recovery, Psychologist) help only while hired.",
      `<b>🏖️ Preseason:</b> every skill coach is <b>half price</b>.`,
      "Staff are hired <b>a week at a time</b>, paid up front (pro-rated mid-week). A week ends after each match. Unlock a higher level mid-week and you can upgrade whoever's hired for just the extra wages.",
      "<b>🔁 Auto-rehire</b> keeps someone on at the same level each new week — it switches itself off if you can't pay.",
      "Higher levels cost a <b>one-off fee</b> to unlock, once your league allows it, and pay more per week.",
    ])}
    ${tbl(["Unlocks", "Coaches", "Support"], [["League 5", "Lv1", "Lv1"], ["League 4", "Lv2", "—"], ["League 3", "Lv3", "Lv2"], ["League 2", "Lv4", "—"], ["League 1", "Lv5", "Lv3"]])}`);

  sec("items", "⚡", "Items & equipment", `
    ${ul(["<b>Energy items</b> — an instant top-up, each once a week, never past 100:"])}
    ${tbl(["Item", "Now", "Next day"], ENERGY_ITEMS.map((it) => [`${it.icon} ${it.name} $${it.price}`, itemNow(it), itemCrash(it)]))}
    ${ul(["<b>Equipment</b> — works until the current year ends, full price whenever you buy:"])}
    ${tbl(["Item", "Effect"], EQUIPMENT.map((e) => [`${e.icon} ${e.name} $${fmt(e.price)}`, e.desc]))}
    ${ul([`<b>${FAMILY_TICKETS.icon} ${FAMILY_TICKETS.name}</b> $${FAMILY_TICKETS.price} — +${FAMILY_TICKETS.good}% good on 👪 Support for one match (see Support).`])}`);

  sec("pro", "📘", "Pro techniques", ul([
    `About every ${B.techniqueIntervalDays} days a new technique appears (one you haven't mastered — ${EXCEL_TECHNIQUES.length} in all), needing ${B.techniqueMinHours}–${B.techniqueMaxHours}h. Pro Duties hours beyond what's required go towards it. Pros get no overtime: once the technique's done, spare hours win back lost chances (${B.proChanceBackPerHour} a chance an hour, the most recent loss first), and with every chance kept they bring the next technique sooner (${B.proSpareTechniqueDaysPerHour} of a day an hour). Once you've mastered all ${EXCEL_TECHNIQUES.length}, no more arrive, and hours with nowhere to go are wasted.`,
    `The thin white strip along the top of the 📱 Pro Duties bar shows the technique you're mastering (📘 10/30h — its name is in Career), or — caught up (📘 next in 28d) — the days towards the next one (greyer). Its faint end is what today's spare hours add.`,
    `Each one still unmastered costs <b>${Math.round(B.techniquePenaltyPerUnmastered * 100)}%</b> match performance, stacking.`,
  ]));

  const nav = `<div class="howto-nav">${sections.map((s) => `<button class="howto-chip" data-jump="${s.id}">${s.icon} ${s.title}</button>`).join("")}</div>`;
  const body = sections
    .map((s) => `<div class="modal-section howto-section" id="howto-${s.id}"><h3>${s.icon} ${s.title}</h3>${s.body}</div>`)
    .join("");
  openModal(`${stickyHeadHtml("How to Play")}<p class="brand-tagline">CELLOG — <i>the spreadsheet slog</i>. Cell + slog: a career built one hour, one cell at a time.</p>${nav}${body}`, { ownClose: true, page: { key: "howto", reopen: openHowTo } });
  document.querySelectorAll("[data-jump]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const target = $(`howto-${btn.dataset.jump}`);
      const head = document.querySelector(".modal-sticky-head");
      const modal = $("modal");
      modal.scrollTop = target.offsetTop - (head ? head.offsetHeight : 0) - 8;
    })
  );
}

function openInstall() {
  const html = `
    <h2>Add to Home Screen</h2>
    <div class="modal-section">
      <p>To install CELLOG as an app icon on your iPhone:</p>
      <p>1. Open this page in <b>Safari</b>.<br>
      2. Tap the <b>Share</b> icon (square with an arrow).<br>
      3. Scroll down and tap <b>Add to Home Screen</b>.<br>
      4. Tap <b>Add</b>.</p>
      <p>It'll launch full-screen from your home screen, and your progress is saved on this device.</p>
      <p>Already have a career in Safari? The Home Screen app keeps its own separate save — use <b>💾 Export / Import Save</b> in the menu to move it across.</p>
    </div>`;
  openModal(html, { page: { key: "install", reopen: openInstall } });
}

/* ---------------------------------------------------------------------- */
/* Export / import save                                                   */
/* ---------------------------------------------------------------------- */
// A save code is the JSON state, gzipped where the browser supports it
// (~85KB -> ~16KB), then base64'd so it survives copy/paste and Notes.
// "CG1z:" = gzipped, "CG1j:" = plain JSON fallback. Raw JSON is accepted too.
const SAVE_CODE_GZ = "CG1z:";
const SAVE_CODE_PLAIN = "CG1j:";

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// A save code for a game's JSON (default: the game being played).
async function encodeSaveCode(json = null) {
  if (json == null) {
    if (state.logEntries.length > LOG_KEEP) state.logEntries = state.logEntries.slice(-LOG_KEEP);
    json = JSON.stringify(state);
  }
  if (typeof CompressionStream === "function") {
    try {
      const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
      const gz = new Uint8Array(await new Response(stream).arrayBuffer());
      return SAVE_CODE_GZ + bytesToBase64(gz);
    } catch (e) {
      // fall through to the uncompressed form
    }
  }
  return SAVE_CODE_PLAIN + bytesToBase64(new TextEncoder().encode(json));
}

// Errors whose message is written for the player; anything else thrown while
// decoding (bad base64, cut-off gzip, bad JSON) means a damaged code.
class SaveCodeError extends Error {}

// Pasted text on iOS often isn't just the code: the share sheet / Notes can
// put a "CELLOG save" title in front, a URL or line breaks can ride
// along, and invisible characters sneak in. So find the code wherever it
// is rather than requiring the paste to start with it. Every gzip stream
// begins with the same bytes, which base64 always renders as "H4sI" — that
// finds a compressed code even if its "CG1z:" prefix got lost.
function extractSaveCode(text) {
  const raw = (text || "").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "");
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) return { kind: "json", body: trimmed };
  // Rejoin a code wrapped over several lines: from where it starts, keep
  // taking whitespace-separated pieces while they're pure base64, so a
  // title before it or a link after it is left out.
  const tokens = raw.split(/\s+/).filter(Boolean);
  const isB64 = (t) => /^[A-Za-z0-9+/=_-]+$/.test(t);
  const runFrom = (i, offset) => {
    let body = tokens[i].slice(offset);
    for (let j = i + 1; j < tokens.length && isB64(tokens[j]); j++) body += tokens[j];
    return body;
  };
  // Prefixes first: a plain code's base64 can happen to contain "H4sI".
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].toUpperCase();
    const plain = t.indexOf(SAVE_CODE_PLAIN.toUpperCase());
    if (plain !== -1) return { kind: "plain", body: runFrom(i, plain + SAVE_CODE_PLAIN.length) };
    const gzp = t.indexOf(SAVE_CODE_GZ.toUpperCase());
    if (gzp !== -1) return { kind: "gz", body: runFrom(i, gzp + SAVE_CODE_GZ.length) };
  }
  for (let i = 0; i < tokens.length; i++) {
    const gz = tokens[i].indexOf("H4sI");
    if (gz !== -1 && isB64(tokens[i].slice(gz))) return { kind: "gz", body: runFrom(i, gz) };
  }
  const flat = tokens.join("");
  if (/^[A-Za-z0-9+/=_-]{200,}$/.test(flat)) return { kind: "plain", body: flat };
  return null;
}

async function decodeSaveCode(text) {
  if (!(text || "").trim()) throw new SaveCodeError("Paste a save code first.");
  const found = extractSaveCode(text);
  if (!found) {
    const peek = text.replace(/\s+/g, " ").trim().slice(0, 16);
    throw new SaveCodeError(`That doesn't look like a CELLOG save code (it starts “${peek}…”). Make sure you copied the whole code, from the very start.`);
  }
  // Tolerate URL-safe base64 and lost "=" padding.
  const b64 = (body) => {
    const std = body.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
    return base64ToBytes(std + "===".slice((std.length + 3) % 4));
  };
  let json;
  if (found.kind === "json") {
    json = found.body;
  } else if (found.kind === "gz") {
    if (typeof DecompressionStream !== "function") throw new SaveCodeError("This browser can't read compressed save codes — update iOS / your browser and try again.");
    const stream = new Blob([b64(found.body)]).stream().pipeThrough(new DecompressionStream("gzip"));
    json = await new Response(stream).text();
  } else {
    json = new TextDecoder().decode(b64(found.body));
  }
  const parsed = JSON.parse(json);
  const looksValid =
    parsed && typeof parsed === "object" &&
    typeof parsed.day === "number" &&
    parsed.stats && typeof parsed.stats === "object" &&
    Array.isArray(parsed.rivals);
  if (!looksValid) throw new SaveCodeError("That save code is incomplete or from something else.");
  return parsed;
}

function saveFileName(g = state) {
  const who = (g.playerName || "career").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "career";
  return `cellog-${g.gameLength || "full"}-${who}-day${g.day}.txt`;
}

// One tab per game length: export that game, or import a code into it.
let saveTransferTab = null;
function openSaveTransfer(tab = saveTransferTab || state.gameLength) {
  saveTransferTab = tab;
  const g = gameLengthInfo(tab);
  const current = tab === state.gameLength;
  if (current) saveState();
  let raw = null;
  try {
    raw = localStorage.getItem(slotKey(tab));
  } catch (e) {
    raw = null;
  }
  // An unreadable slot counts as empty here, so Import can still replace it.
  let saved = current ? state : null;
  if (!current && raw) {
    try {
      saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object" || saved.year == null) saved = null;
    } catch (e) {
      saved = null;
    }
  }
  const canShare = typeof navigator.share === "function";
  const tabs = `<div class="league-tabs">${GAME_LENGTH_KEYS.map((k) => `<button class="league-tab ${k === tab ? "active" : ""}" data-xfer-tab="${k}">${gameLengthInfo(k).icon} ${gameLengthInfo(k).name}${k === state.gameLength ? " (playing)" : ""}</button>`).join("")}</div>`;
  const exportHtml = saved
    ? `<p class="save-transfer-note">${saved.playerName ? escapeHtml(saved.playerName) + " · " : ""}Year ${saved.year} · ${lg(saved.leagueTier)} · Day ${saved.day} · ${fmtMoney(saved.cash)} · Rating ${saved.rank}</p>
      <button class="primary-btn" id="saveExportCopy">📋 Copy ${g.name} save code</button>
      ${canShare ? `<button class="ghost-btn" id="saveExportShare">📤 Share / Save to Files</button>` : `<button class="ghost-btn" id="saveExportDownload">⬇️ Download save file</button>`}
      <div class="save-transfer-status" id="saveExportStatus"></div>`
    : `<p class="save-transfer-note">No ${g.name} game on this device yet.</p>`;
  const html = `
    ${stickyHeadHtml("💾 Export / Import Save")}
    <div class="modal-section">
      <p class="save-transfer-note">Each game length has its own save, stored on this device only — and Safari and the Home Screen app each keep their own. To move a game, export it in one place and import it in the other.</p>
      ${tabs}
    </div>
    <div class="modal-section">
      <h3>Export ${g.icon} ${g.name} game</h3>
      ${exportHtml}
    </div>
    <div class="modal-section">
      <h3>Import ${g.icon} ${g.name} game</h3>
      <textarea id="saveImportText" class="name-input save-code-input" rows="4" placeholder="Paste a ${g.name} save code here" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></textarea>
      <button class="primary-btn" id="saveImportBtn">Load pasted code</button>
      <label class="ghost-btn save-file-btn">📂 Load from file<input type="file" id="saveImportFile" accept=".txt,.json,text/plain,application/json" hidden /></label>
      <div class="save-transfer-status" id="saveImportStatus"></div>
      <p class="save-transfer-note">Importing replaces your ${g.name} game on this device${current ? "" : " — you keep playing your " + gameLengthInfo(state.gameLength).name + " game"}. Your other games are kept.</p>
    </div>`;
  openModal(html, { ownClose: true, page: { key: "save", reopen: () => openSaveTransfer(tab) } });
  document.querySelectorAll("[data-xfer-tab]").forEach((btn) =>
    btn.addEventListener("click", () => btn.dataset.xferTab !== tab && openSaveTransfer(btn.dataset.xferTab))
  );

  const exportStatus = (msg, bad) => {
    const el = $("saveExportStatus");
    el.textContent = msg;
    el.classList.toggle("bad", !!bad);
  };
  const importStatus = (msg, good = false) => {
    const el = $("saveImportStatus");
    el.textContent = msg;
    el.classList.toggle("bad", !good);
  };

  if (saved) {
    // Encode up front so the copy/share happens inside the tap itself —
    // iOS refuses clipboard writes and share sheets that come after an await.
    let code = null;
    encodeSaveCode(current ? null : raw).then((c) => {
      code = c;
    });
    const ready = () => {
      if (code) return true;
      exportStatus("Still preparing the save code — tap again in a moment.", true);
      return false;
    };

    $("saveExportCopy").addEventListener("click", () => {
      if (!ready()) return;
      const fallback = () => {
        // Clipboard API blocked: drop the code into the box so it can be
        // selected and copied by hand.
        const box = $("saveImportText");
        box.value = code;
        box.focus();
        box.select();
        box.setSelectionRange(0, code.length); // iOS ignores select() alone
        exportStatus("Couldn't copy automatically — the code is selected in the box below; copy it from there.", true);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => exportStatus(`✓ Copied (${Math.ceil(code.length / 1024)} KB). Paste it into Notes or straight into Import on your other device.`), fallback);
      } else {
        fallback();
      }
    });

    if (canShare) {
      $("saveExportShare").addEventListener("click", () => {
        if (!ready()) return;
        const file = new File([code], saveFileName(saved), { type: "text/plain" });
        // Just the file: with a title too, Save to Files also writes the
        // title as a separate little text file.
        const data = navigator.canShare && navigator.canShare({ files: [file] }) ? { files: [file] } : { text: code, title: `CELLOG ${g.name} save` };
        navigator.share(data).catch((e) => {
          if (e && e.name !== "AbortError") exportStatus("Sharing didn't work here — use Copy save code instead.", true);
        });
      });
    } else {
      $("saveExportDownload").addEventListener("click", () => {
        if (!ready()) return;
        const url = URL.createObjectURL(new Blob([code], { type: "text/plain" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = saveFileName(saved);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        exportStatus("✓ Save file downloaded.");
      });
    }
  }

  const importFrom = async (text) => {
    let parsed;
    try {
      parsed = await decodeSaveCode(text);
    } catch (e) {
      importStatus(e instanceof SaveCodeError ? e.message : "That save code is damaged or cut off — make sure you copied all of it, from the very first character to the last.");
      return;
    }
    const codeLen = gameLengthInfo(parsed.gameLength);
    if (codeLen.key !== tab) {
      importStatus(`That's a ${codeLen.name} game's save code — open the ${codeLen.icon} ${codeLen.name} tab above to import it.`);
      return;
    }
    const who = parsed.playerName ? `${parsed.playerName}, ` : "";
    if (!confirm(`Load ${who}Day ${parsed.day} as your ${g.name} game? This replaces the ${g.name} game on this device; your other games are kept.`)) return;
    let loaded;
    try {
      loaded = migrateSave(parsed);
    } catch (e) {
      applyGameLength(state.gameLength); // migrateSave may have switched it
      importStatus("That save couldn't be loaded — it's from an older version of the game.");
      return;
    }
    loaded.logEntries.push({ html: `💾 Save imported — resumed from Day ${loaded.day}.`, cls: "event-good" });
    if (!current) {
      // Another length: store it in its slot and carry on with this game.
      applyGameLength(state.gameLength);
      try {
        localStorage.setItem(slotKey(tab), JSON.stringify(loaded));
      } catch (e) {
        importStatus("Couldn't save it on this device — storage may be full.");
        return;
      }
      openSaveTransfer(tab);
      importStatus(`✓ ${g.name} game imported. Play it from ☰ → ⚙️ Settings → 🎮 Games.`, true);
      return;
    }
    state = loaded;
    lastLoadedFromSave = false;
    const ok = saveState();
    closeModal();
    renderAll();
    showSaveToast(ok);
    resumeGameScreens();
  };

  $("saveImportBtn").addEventListener("click", () => importFrom($("saveImportText").value));
  $("saveImportFile").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    file.text().then(importFrom, () => importStatus("Couldn't read that file."));
    e.target.value = "";
  });
}

/* ---------------------------------------------------------------------- */
/* End day flow                                                           */
/* ---------------------------------------------------------------------- */
function isOverAllocated() {
  return todayHours() - totalAssigned() < 0;
}

// Why today's plan can't be played yet (null = it can). Shared by both
// buttons and both actions, and shown as a hint under the buttons.
function endDayBlocker() {
  if (isOverAllocated()) return "Over today's hours budget — trim your plan to end the day.";
  if (state.employment.status === "unemployed" && !inCamp() && (state.allocation.work || 0) < BAL.jobSearchMinHours) {
    return `🔍 Put at least ${BAL.jobSearchMinHours}h into Job Search to end the day.`;
  }
  return null;
}

// Resolves one day with the current plan and logs it. Shared by End Day and
// End Week; saving, re-rendering and modals are left to the caller.
function runDay() {
  // Staff contracts run to the end of the week (match day in season).
  const weekEndsToday = daysLeftInCalendarWeek() === 1;
  const phaseBefore = state.seasonPhase;
  const tierBefore = state.leagueTier;
  const leaveBefore = onLeave();
  const statusBefore = state.employment.status;
  const sponsoredBefore = playoffSponsored();
  if (!state.phaseStart) state.phaseStart = phaseSnapshot();
  const dayHeaderHtml = `Day ${state.day} — Results`;
  logEvent(dayHeaderHtml, "day-header");

  const events = resolveDay();
  events.forEach((ev) => {
    const cls = ev.type === "good" ? "event-good" : ev.type === "bad" ? "event-bad" : "";
    const e = { html: ev.text, cls };
    state.logEntries.push(e);
    appendLog(e.html, e.cls);
  });

  const employmentEvents = resolveEmploymentDay();
  employmentEvents.forEach((ev) => {
    const cls = ev.type === "good" ? "event-good" : ev.type === "bad" ? "event-bad" : "";
    const e = { html: ev.text, cls };
    state.logEntries.push(e);
    appendLog(e.html, e.cls);
  });

  // Snapshot before processDayEnd() can flip seasonPhase (e.g. preseason ->
  // regular right on this call) out from under advanceSkillCycle()'s own
  // preseason check below.
  const wasInSeason = inSeason();

  // Resolve this week's match (if today's the day) before the skill focus
  // rerolls — the match grades the skills actually trained this week, not
  // whatever gets revealed for the week ahead.
  const dayEnd = processDayEnd();
  updateCompletion();
  const { matchResult, phaseEvent, newYearNow } = dayEnd;
  let { yearSummary } = dayEnd;
  if (matchResult) delete matchResult.raw;
  if (matchResult) {
    // Rating after everything this match did (incl. a champion bonus), so a
    // replay of the result screen shows the same numbers later on.
    matchResult.ratingAfter = state.rank;
    recordMyMatch(matchResult);
  }

  // An invitational game's own line (with the series score) says it all.
  if (matchResult && !(matchResult.exhibition && phaseEvent)) {
    const oppText = matchResult.opponentName ? ` vs ${matchResult.opponentName}` : "";
    const label = matchResult.roundLabel || "Match";
    const summary = matchResult.exhibition
      ? `${label}${oppText} — ${matchResult.win ? "WON" : "LOST"}.`
      : `🏆 ${label}${oppText} (${matchResult.opponentRating}) — ${matchResult.win ? "WON" : matchResult.draw ? "DREW" : "LOST"}. Rating ${fmt(matchResult.rankBefore)} → ${fmt(state.rank)}. +$${matchResult.cashReward}.`;
    logEvent(summary, "event-match");
  }

  if (phaseEvent) {
    logEvent(phaseEvent, "event-season");
  }

  // A new phase: build its splash screen (summary of the phase just played,
  // preview of the next) and start a fresh snapshot for the next one. They're
  // kept on the state until dismissed, so closing the app doesn't lose them.
  const splashes = [];
  if (dayEnd.eventSplash) splashes.push(...[].concat(dayEnd.eventSplash));
  if (state.seasonPhase !== phaseBefore) {
    splashes.push(buildPhaseSplash(phaseBefore, state.seasonPhase, { yearSummary, tierBefore }));
    state.phaseStart = phaseSnapshot();
  }
  // The season ended on the Final's day, the year's last: the new year
  // starts now, with its own screen after the season's.
  if (newYearNow) {
    const ny = startNewYear();
    yearSummary = ny.yearSummary;
    logEvent(ny.phaseEvent, "event-season");
    splashes.push(buildPhaseSplash("offseason", "preseason", { yearSummary, tierBefore }));
    state.phaseStart = phaseSnapshot();
  }
  if (splashes.length) state.pendingSplash = splashes;

  // Annual leave is preseason: Work goes to 0h as it starts, and back to the
  // required hours when the season does (the plan may need trimming).
  if (onLeave()) state.allocation.work = 0;
  else if (leaveBefore && state.employment.status !== "unemployed") state.allocation.work = requiredWorkHours();
  // Hired on leave's last day (found while still off, so Work stayed 0h):
  // the season starts today, so Work goes to the required hours too.
  else if (statusBefore === "unemployed" && state.employment.status !== "unemployed" && !state.allocation.work) state.allocation.work = requiredWorkHours();
  // 👪 A new phase is a new week for Support; out of match weeks it's off.
  if (state.seasonPhase !== phaseBefore) state.support = { good: 50 };
  if (!supportActive()) state.allocation.support = 0;
  // 🎁 The playoff sponsorship: Work drops to its hours as the playoffs
  // start (an overtime plan is left alone), and back up when they end.
  if (!sponsoredBefore && playoffSponsored() && state.allocation.work > BAL.playoffWorkHours && state.allocation.work <= BAL.workHoursRequired) state.allocation.work = BAL.playoffWorkHours;
  else if (sponsoredBefore && !playoffSponsored() && state.employment.status === "employed" && !onLeave() && state.allocation.work < BAL.workHoursRequired) state.allocation.work = BAL.workHoursRequired;

  const skillCycleEvent = advanceSkillCycle(wasInSeason);
  if (skillCycleEvent) {
    logEvent(skillCycleEvent, "event-season");
  }

  if (yearSummary) {
    const raiseText = yearSummary.newPayRate != null ? ` 📈 Pay is now $${fmt(yearSummary.newPayRate)}/day.` : "";
    const summary = `💰 Year ${yearSummary.year} cash flow: +$${fmt(yearSummary.workPay)} work, +$${fmt(yearSummary.matchCash)} matches, -$${fmt(yearSummary.expenses)} expenses → net ${fmtSigned(yearSummary.net, 0)}.${raiseText}`;
    logEvent(summary, "event-season");
  }

  // Energy items can be bought again once the week is over.
  if (weekEndsToday && state.items) state.items.used = {};
  let endedHires = {};
  if (weekEndsToday && state.staff && Object.keys(state.staff.hired).length) {
    endedHires = state.staff.hired;
    state.staff.hired = {};
  }

  state.day += 1;
  // After the day ticks over, so the new week's wage is pro-rated for it.
  state.staff.missed = [];
  // Back from camp: staff paused there are picked up again (auto-rehire) —
  // with the week's ended contracts in one go, so one message covers both.
  const paused = (state.staff && state.staff.paused) || {};
  let rehire = endedHires;
  if (!inCamp() && Object.keys(paused).length) {
    state.staff.paused = {};
    rehire = { ...paused, ...endedHires };
  }
  if (Object.keys(rehire).length) staffWeekEnded(rehire);
  return { matchResult, phaseEvent, yearSummary, splashes };
}

function finishTurn() {
  const saved = saveState();
  showSaveToast(saved);
  renderTopbar();
  renderStats();
  renderPlanner();
  $("log").scrollTop = $("log").scrollHeight;
}

// Hours left out of the plan are lost (they never carry over): ask before
// End Day / End Week uses them up.
// 🎁 A sponsored playoff day with Work over its hours but not into overtime:
// those hours earn nothing — ask before they're spent.
function confirmSponsoredWork(kind, go) {
  if (endDayBlocker()) return;
  const w = state.allocation.work || 0;
  if (!playoffSponsored() || w <= BAL.playoffWorkHours || w > BAL.workHoursRequired) return go();
  const extra = w - BAL.playoffWorkHours;
  const week = kind === "week";
  const label = week ? $("endWeekBtn").textContent.replace(/\s*\d+d\s*$/, "").trim() : "End Day ▶";
  openModal(`
    <div class="splash">
      <div class="splash-icon">🎁</div>
      <div class="splash-title">${extra}h of unpaid work</div>
      <p class="modal-sub">Your playoff sponsorship only needs <b>${BAL.playoffWorkHours}h</b> of Work, at full pay. Hours from ${BAL.playoffWorkHours}h to ${BAL.workHoursRequired}h earn nothing extra (overtime starts above ${BAL.workHoursRequired}h) — they could go into training instead.</p>
      <button class="ghost-btn" id="sponsorBack">Change my plan</button>
      <button class="primary-btn" id="sponsorGo">${label} anyway</button>
    </div>`);
  $("sponsorBack").addEventListener("click", closeModal);
  $("sponsorGo").addEventListener("click", () => {
    closeModal();
    go();
  });
}
// Hours that change nothing today: a skill already at its cap (the hours
// past what stops it rusting — all of them when a coach or its XP holds it
// anyway), and Support hours past what fills the bar to its floor.
function wastedHours() {
  const a = state.allocation, out = [];
  const tol = 0.005;
  const skillAfter = (k, h) => computeDayResult({ ...a, skills: { ...a.skills, [k]: h } }, state.stats, state.injury.active, state.burnout.active).skills[k];
  trainableSkills().forEach((k) => {
    const h = a.skills[k] || 0;
    if (h <= 0) return;
    const full = skillAfter(k, h);
    if (full > state.stats.skills[k] + tol) return; // still climbing
    let need = 0;
    while (need < h && Math.abs(skillAfter(k, need) - full) > tol) need++;
    if (need < h) {
      const meta = skillMeta(k);
      out.push({ icon: meta.icon, name: meta.name, hours: h - need, of: h, why: need ? `at its cap — ${need}h is enough to stop it rusting` : "at its cap, and it won't rust anyway 🛡️" });
    }
  });
  // Pro Duties past what's required go to techniques: any past what the
  // queue still needs (all of them when it's empty) do nothing.
  const emp = state.employment;
  if (emp.status === "pro" && !onLeave() && !inCamp()) {
    const req = proDutyHours(), extra = Math.max(0, (a.work || 0) - req);
    const r = proSpareHours(extra);
    // 🥤 The first hour past what's required restocks a fridge that isn't
    // full — not wasted, even with nothing else for it to go into.
    const useful = extra - r.wasted;
    const fridgeHour = fridgeInUse() && extra >= 1 && useful < 1 && fridgeTomorrow(req, req) < BAL.fridgeSize ? 1 - useful : 0;
    r.wasted = Math.max(0, Math.round((r.wasted - fridgeHour) * 10) / 10);
    if (r.wasted > 0) out.push({ icon: "📱", name: "Pro Duties", hours: r.wasted, of: a.work, why: fridgeHour ? `${req}h is required and ${req + 1}h restocks the 🥤 fridge — every chance is kept and there's no technique left to learn` : r.technique || r.chances || r.soonerDays ? `${req}h is required and the rest only has ${fmt(extra - r.wasted)}h to go into (technique, chances back, next technique sooner)` : `${req}h is required, every chance is kept and there's no technique left to learn — no overtime for pros` });
  }
  // 🌙🎮🥗🏃 Sleep, Relax, Food and Gym: hours past the fewest that give
  // exactly the same day — every stat, plus tomorrow's 🥤 fridge (Sleep)
  // and carb-loaded hours (Food). Camp runs these for you.
  if (!inCamp()) {
    const proReq = proDutyHours();
    const dayOf = (key, h) => {
      const alloc = { ...a, [key]: h };
      const r = computeDayResult(alloc, state.stats, state.injury.active, state.burnout.active);
      const v = [r.phys, r.rest, r.composure, r.nutrition, ...allSkillKeys().map((k) => r.skills[k])];
      if (key === "sleep") v.push(fridgeTomorrow(a.work || 0, proReq, h));
      if (key === "nutrition") v.push(carbHoursFrom(h, state.stats.nutrition));
      return v;
    };
    const same = (x, y) => x.every((v, i) => Math.abs(v - y[i]) <= tol);
    const training = trainableSkills().some((k) => (a.skills[k] || 0) > 0);
    const rows = [
      // [row, icon, name, notes, the row's minimum (never suggest going under its marker)]
      ["sleep", "🌙", "Sleep", (need) => [!training && "nothing's training", need === BAL.idealSleep + 1 && `the Calm bonus stops at ${BAL.idealSleep + 1}h`], sleepMin()],
      ["relax", "🎮", "Relax", () => [state.stats.composure >= BAL.calmBankCap - tol && `😎 Chill is at its most (+${BAL.calmBankCap - 100})`], relaxMin()],
      ["nutrition", "🥗", "Food", () => [state.stats.nutrition >= 100 - tol && `Nutrition's at 100 and carb loading stops at +${BAL.carbLoadMaxHours}h`], BAL.skillDecayThresholdHours],
      ["exercise", "🏃", "Gym", () => [state.stats.phys >= physCap() - tol && `Health is at its cap (${physCap()})`], gymMin()],
    ];
    rows.forEach(([key, icon, name, why, min]) => {
      const h = a[key] || 0;
      if (h <= min || (key === "exercise" && state.injury.active)) return;
      const full = dayOf(key, h);
      let need = min;
      while (need < h && !same(dayOf(key, need), full)) need++;
      if (need < h) {
        const notes = why(need).filter(Boolean);
        out.push({ icon, name, hours: h - need, of: h, why: `${need}h gives exactly the same day${notes.length ? ` — ${notes.join(", ")}` : ""}` });
      }
    });
  }
  if (supportActive() && (a.support || 0) > 0) {
    const max = 100 - supportFloor(), need = Math.max(0, Math.ceil((max - supportGood()) / BAL.supportPerHour));
    if (a.support > need) out.push({ icon: "👪", name: "Support", hours: a.support - need, of: a.support, why: need ? `${need}h fills the bar to its most (${max}%)` : `the bar is already at its most (${max}%)` });
  }
  return out;
}
function confirmWasted(kind, go) {
  if (endDayBlocker()) return;
  const list = wastedHours();
  if (!list.length) return go();
  const total = list.reduce((t, x) => t + x.hours, 0);
  const week = kind === "week";
  const label = week ? $("endWeekBtn").textContent.replace(/\s*\d+d\s*$/, "").trim() : "End Day ▶";
  openModal(`
    <div class="splash">
      <div class="splash-icon">🛡️</div>
      <div class="splash-title">${total}h won't do anything${week ? " today" : ""}</div>
      <ul class="wasted-list">${list.map((x) => `<li>${x.icon} <b>${x.name}</b>: ${x.hours === x.of ? `all ${x.hours}h` : `${x.hours}h of ${x.of}h`} — ${x.why}</li>`).join("")}</ul>
      <p class="modal-sub">They could go into a skill that's still climbing instead.</p>
      <button class="ghost-btn" id="wasteBack">Change my plan</button>
      <button class="primary-btn" id="wasteGo">${label} anyway</button>
    </div>`);
  $("wasteBack").addEventListener("click", closeModal);
  $("wasteGo").addEventListener("click", () => {
    closeModal();
    go();
  });
}
function confirmUnassigned(kind, go) {
  if (endDayBlocker()) return;
  const spare = todayHours() - totalAssigned();
  if (spare <= 0) return go();
  const week = kind === "week";
  const label = week ? $("endWeekBtn").textContent.replace(/\s*\d+d\s*$/, "").trim() : "End Day ▶";
  openModal(`
    <div class="splash">
      <div class="splash-icon">⏳</div>
      <div class="splash-title">${spare}h unassigned</div>
      <p class="modal-sub">${week ? `Your plan repeats as it is, so that's <b>${spare}h a day</b> going unused.` : "Hours you don't assign today are lost — they don't carry over to tomorrow."}</p>
      <button class="ghost-btn" id="spareBack">Assign them</button>
      <button class="primary-btn" id="spareGo">${label} anyway</button>
    </div>`);
  $("spareBack").addEventListener("click", closeModal);
  $("spareGo").addEventListener("click", () => {
    closeModal();
    go();
  });
}

function endDay() {
  // Defensive: the button is disabled whenever this is true, but guard the
  // action itself too in case it's ever reachable another way.
  if (endDayBlocker()) return;
  if (byeChoiceDue()) return openByeChoice();
  if (proStudyDue()) return openProStudy();
  // 📘 A match as today ends: its quiz first.
  const quiz = eduQuizDue(1);
  if (quiz) return openEduQuiz(quiz, endDay);
  const training = eduTrainingDue(1);
  if (training) return openEduTraining(training, endDay);
  const practice = eduPracticeDue();
  if (practice) return openEduPractice(practice, endDay);
  const before = weekSnapshot();
  const { matchResult, splashes } = runDay();
  finishTurn();
  const cards = dayEventCards(before);
  // The match result comes first, then the phase change, then anything
  // else that happened — each opens once the one before is closed.
  showSequence([
    matchResult && ((next) => showMatchModal(matchResult, "", { onDone: next, showNext: true })),
    ...splashSteps(splashes),
    cards.length && ((next) => showEventSplash(cards, "", next)),
    byeChoiceDue() && ((next) => openByeChoice(next)),
    proStudyDue() && ((next) => openProStudy(next)),
  ]);
}

/* ---------------------------------------------------------------------- */
/* End Week — repeat today's plan up to the end of the week               */
/* ---------------------------------------------------------------------- */
// Days left in the current week, today included: in season that's up to and
// including match day; otherwise the end of this 7-day block of the phase
// (never past the phase's own end, nor past an invitational game's day).
// Days to the end of the week (what weekly contracts and items go by).
function daysLeftInCalendarWeek() {
  const week = BAL.roundIntervalDays;
  if (state.seasonPhase === "regular" || state.seasonPhase === "playoffs") return Math.max(1, week - state.phaseDay);
  const phaseLength = state.seasonPhase === "preseason" ? BAL.preseasonDays : state.offseasonDays;
  return Math.max(1, Math.min(week - (state.phaseDay % week), phaseLength - state.phaseDay));
}
// …and how far End Week runs: also stops at an invitational's next game.
function daysLeftInWeek() {
  const game = state.seasonPhase === "preseason" ? nextEventGame() : null;
  return Math.max(1, Math.min(daysLeftInCalendarWeek(), game ? game.daysUntil : Infinity));
}

function weekSnapshot() {
  const s = state.stats;
  return {
    skills: { ...s.skills },
    xp: { ...s.xp },
    phys: s.phys,
    rest: s.rest,
    composure: s.composure,
    nutrition: s.nutrition,
    cash: state.cash,
    rank: state.rank,
    injured: state.injury.active,
    burnout: state.burnout.active,
    employment: state.employment.status,
    techniques: state.employment.techniqueQueue.length,
    dayHours: todayHours(),
    carbHours: state.carbHours || 0,
    leave: onLeave(),
    fridge: fridgeDrinks(),
  };
}

// Anything that changes what today's plan means stops End Week so the
// player can re-plan before the next day runs. Several can land on the same
// day (an injury and a shrinking day, say) — report them all.
// run: the week so far, when it paused on a check's day (see below).
function endWeek(run) {
  if (!run) {
    if (endDayBlocker()) return;
    if (byeChoiceDue()) return openByeChoice();
    if (proStudyDue()) return openProStudy();
    // Retired: today's practice check, before anything runs.
    const practice = eduPracticeDue();
    if (practice) return openEduPractice(practice, () => endWeek());
    // unassigned: hours the repeated plan left unused (a carb-loaded day's extra ones, say)
    run = { planned: daysLeftInWeek(), start: weekSnapshot(), startPhase: state.seasonPhase, daysRun: 0, unassigned: 0 };
  }
  const { planned, start, startPhase } = run;
  let stopReason = null;
  let matchResult = null;
  let yearSummary = null;
  let splashes = [];
  let cards = [];
  while (run.daysRun < planned) {
    // 📘 A Knowledge check (or a training check) belongs to its own day:
    // the week runs up to it, pauses to ask, then carries on — so a week cut
    // short (an injury, say) never asks for one early.
    const quiz = eduQuizDue(1);
    if (quiz) return openEduQuiz(quiz, () => endWeek(run));
    const training = eduTrainingDue(1);
    if (training) return openEduTraining(training, () => endWeek(run));
    const before = weekSnapshot();
    run.unassigned += Math.max(0, todayHours() - totalAssigned());
    const result = runDay();
    run.daysRun += 1;
    matchResult = result.matchResult;
    yearSummary = result.yearSummary;
    if (result.splashes.length) splashes = result.splashes;
    cards = dayEventCards(before);
    stopReason = cards.length ? cards.map((c) => `${c.icon} ${c.title}`).join(" · ") : null;
    if (stopReason || matchResult || yearSummary || state.seasonPhase !== startPhase) break;
  }
  const { daysRun, unassigned } = run;
  if (stopReason) {
    logEvent(`⏸️ End Week stopped after ${daysRun} of ${planned} day${planned === 1 ? "" : "s"}: ${stopReason}`, "event-bad");
  }
  finishTurn();
  const summaryHtml = weekSummaryHtml({ start, daysRun, planned, stopReason, unassigned });
  // The week summary rides on the first screen shown.
  if (!matchResult && !splashes.length && !cards.length && !byeChoiceDue() && !proStudyDue()) return showWeekSummaryModal(summaryHtml, daysRun);
  showSequence([
    matchResult && ((next) => showMatchModal(matchResult, summaryHtml, { onDone: next, showNext: true })),
    // A phase splash with its own progress table doesn't need the week's too.
    ...splashSteps(splashes, matchResult || (splashes[0] && splashes[0].progress) ? "" : summaryHtml),
    cards.length && ((next) => showEventSplash(cards, matchResult || splashes.length ? "" : summaryHtml, next)),
    byeChoiceDue() && ((next) => openByeChoice(next)),
    proStudyDue() && ((next) => openProStudy(next)),
  ]);
}

function weekSummaryHtml({ start, daysRun, planned, stopReason, unassigned = 0 }) {
  return `
    <div class="modal-section splash-section week-summary">
      <h3 class="week-summary-title">📈 ${daysRun === 1 ? "Progress today" : `Progress over ${daysRun} days`}</h3>
      ${stopReason ? `<div class="week-stop">⏸️ Stopped after ${daysRun} of ${planned} days — ${stopReason}</div>` : ""}
      ${progressTableHtml(progressRows(start))}
      ${unassigned > 0 ? `<div class="match-sub perf-note">⏳ <b>${fmt(unassigned)}h</b> went unassigned${daysRun === 1 ? "" : ` over these ${daysRun} days`} — the plan repeats as it is, so give spare hours (a carb-loaded day's, say) a slider to use them.</div>` : ""}
      <div class="match-sub perf-note">Day-by-day detail is in the log.</div>
    </div>`;
}

function showWeekSummaryModal(summaryHtml, daysRun) {
  const html = `
    <div class="splash">
      <div class="splash-icon">📅</div>
      <div class="splash-title">${daysRun === 1 ? "Day complete" : "Week complete"}</div>
      <div class="splash-sub">Year ${state.year} · ${phaseLabelText()}</div>
      ${summaryHtml}
      <button class="primary-btn" id="weekOk">Continue ▶</button>
    </div>`;
  openModal(html);
  $("weekOk").addEventListener("click", closeModal);
}

/* ---------------------------------------------------------------------- */
/* Input wiring                                                           */
/* ---------------------------------------------------------------------- */
function isSkillKey(key) {
  return SKILL_KEYS.includes(key) || isTopSkill(key) || isEventSkill(key);
}
function getAllocHours(key) {
  return isSkillKey(key) ? state.allocation.skills[key] || 0 : state.allocation[key];
}
function setAllocHoursRaw(key, val) {
  if (isSkillKey(key)) state.allocation.skills[key] = val;
  else state.allocation[key] = val;
}
function setAllocation(key, val) {
  const maxForKey = isSkillKey(key) ? SKILL_MAX_HOURS : key === "work" ? workMaxHours() : ACT_MAX[key];
  const others = totalAssigned() - getAllocHours(key);
  const maxAllowed = Math.min(maxForKey, todayHours() - others);
  setAllocHoursRaw(key, clamp(val, 0, Math.max(0, maxAllowed)));
  renderPlanner();
}

function wireInputs() {
  // A red ⭐ (a specialisation at XP 100), anywhere: ⭐ Specialisations.
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-spec-change]")) return;
    e.preventDefault();
    e.stopPropagation();
    openSpecialisations();
  });
  // Every row (skills and exercise/sleep/relax alike) is rebuilt on every
  // renderPlanner() call, so all inputs are wired via delegation on the
  // stable container rather than direct listeners that would go stale.
  const container = $("plannerRows");
  container.addEventListener("input", (e) => {
    if (!e.target.matches("input[type=range]")) return;
    const key = e.target.getAttribute("data-key");
    if (key) setAllocation(key, Number(e.target.value));
  });
  // Sliders are dragged here, not natively: only a sideways drag moves one,
  // so a swipe up or down that starts on a slider scrolls the page instead
  // (touch-action: pan-y). It moves relative to the finger, never past the
  // hours left; a mouse click on the track still jumps there.
  let drag = null;
  const thumb = 22; // the slider thumb's width (style.css)
  const stepPx = (input) => Math.max(1, (input.getBoundingClientRect().width - thumb) / Math.max(1, Number(input.max)));
  const nudge = (key, val) => { if (val !== getAllocHours(key)) setAllocation(key, val); };
  container.addEventListener("pointerdown", (e) => {
    const wrap = e.target.closest(".slider-wrap");
    const input = wrap && wrap.querySelector("input[type=range]");
    if (!input || input.disabled) return;
    const key = input.dataset.key;
    if ((key === "exercise" && state.injury.active) || (key === "work" && onLeave())) return;
    const mouse = e.pointerType === "mouse";
    if (mouse) {
      e.preventDefault();
      const r = input.getBoundingClientRect();
      nudge(key, Math.round((e.clientX - r.left - thumb / 2) / stepPx(input)));
    }
    drag = { key, id: e.pointerId, x: e.clientX, y: e.clientY, from: getAllocHours(key), moving: mouse };
  });
  window.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const input = $(`hours_${drag.key}`);
    if (!input) return;
    const dx = e.clientX - drag.x;
    if (!drag.moving) {
      if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(e.clientY - drag.y)) return;
      drag.moving = true;
    }
    const want = drag.from + Math.round(dx / stepPx(input));
    nudge(drag.key, want);
    // Held at 0 or the hours left: re-anchor, so dragging back responds at once.
    const got = getAllocHours(drag.key);
    if (got !== want) Object.assign(drag, { from: got, x: e.clientX });
  });
  const HOLD_DELAY_MS = 400, HOLD_REPEAT_MS = 110;
  let hold = null, skipClick = false;
  const stopHold = () => {
    if (!hold) return;
    clearTimeout(hold.timer);
    clearInterval(hold.rep);
    hold = null;
  };
  const stepOk = (key) => !((key === "exercise" && state.injury.active) || (key === "work" && onLeave()));
  container.addEventListener("pointerdown", (e) => {
    const btn = e.target.closest(".step-btn");
    if (!btn || btn.disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
    stopHold();
    skipClick = false;
    const key = btn.dataset.key, dir = Number(btn.dataset.dir);
    if (!stepOk(key)) return;
    hold = { id: e.pointerId, x: e.clientX, y: e.clientY };
    hold.timer = setTimeout(() => {
      if (!hold) return;
      skipClick = true;
      const step = () => setAllocation(key, getAllocHours(key) + dir);
      step();
      hold.rep = setInterval(step, HOLD_REPEAT_MS);
    }, HOLD_DELAY_MS);
  });
  // A scroll that starts on a button isn't a hold.
  window.addEventListener("pointermove", (e) => {
    if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) stopHold();
  });
  const endHold = (e) => {
    if (!hold || e.pointerId !== hold.id) return;
    stopHold();
    // The click that follows a hold isn't one more step.
    if (skipClick) setTimeout(() => (skipClick = false), 400);
  };
  window.addEventListener("pointerup", endHold);
  window.addEventListener("pointercancel", endHold);
  window.addEventListener("blur", stopHold);
  container.addEventListener("contextmenu", (e) => { if (e.target.closest(".step-btn")) e.preventDefault(); });
  const endDrag = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  container.addEventListener("click", (e) => {
    if (e.target.closest("[data-event-change]")) return openEventChoice();
    const coach = e.target.closest("[data-coach]");
    if (coach) return openShop({ tab: "staff", coach: coachKey(coach.dataset.coach) });
    const btn = e.target.closest(".step-btn");
    if (!btn) return;
    if (skipClick) {
      skipClick = false;
      return;
    }
    const key = btn.getAttribute("data-key");
    if (key === "exercise" && state.injury.active) return;
    if (key === "work" && onLeave()) return;
    const dir = Number(btn.getAttribute("data-dir"));
    setAllocation(key, getAllocHours(key) + dir);
  });

  $("endDayBtn").addEventListener("click", () => confirmSponsoredWork("day", () => confirmUnassigned("day", () => confirmWasted("day", endDay))));
  $("endWeekBtn").addEventListener("click", () => confirmSponsoredWork("week", () => confirmUnassigned("week", () => confirmWasted("week", endWeek))));
  $("menuBtn").addEventListener("click", openMenu);
  $("cashChip").addEventListener("click", openShop);
  $("rankChip").addEventListener("click", openCareer);
  // In the playoffs it opens the playoffs; otherwise the league tables.
  $("leaguesBtn").addEventListener("click", () => (playoffsLive() ? openPlayoffs() : openLeagues(state.leagueTier)));
  $("matchCounter").addEventListener("click", openNextMatch);
  $("matchCounter2").addEventListener("click", openNextMatch);
  $("historyLink").addEventListener("click", () => openHistory());
}

/* ---------------------------------------------------------------------- */
/* Init                                                                   */
/* ---------------------------------------------------------------------- */
function renderAll() {
  renderTopbar();
  renderStats();
  renderPlanner();
  renderFullLog();
  if (state.logEntries.length === 0) {
    const welcome = {
      html: "Welcome to CELLOG. Plan your first day, then tap <b>End Day</b>.",
      cls: "",
    };
    state.logEntries.push(welcome);
    appendLog(welcome.html, welcome.cls);
  } else if (lastLoadedFromSave) {
    logEvent(`Welcome back — resumed from Day ${state.day}.`, "event-good");
    lastLoadedFromSave = false; // once per load, not on every re-render
  }

  if (loadFailed) {
    appendLog("⚠️ Your saved career couldn't be read, so a new one has started. The old save is kept on this device as a backup.", "event-bad");
    loadFailed = false;
  }
  if (!STORAGE_OK) {
    appendLog(
      "⚠️ This browser isn't allowing saves (private/incognito mode, or storage is blocked). You can still play, but progress won't persist after you close this tab.",
      "event-bad"
    );
  }
}

/* ---------------------------------------------------------------------- */
/* 📘 Knowledge mode: real Excel functions, quizzed before every match    */
/* ---------------------------------------------------------------------- */
// Optional, per game. Before each match you're asked about one function
// (edu-functions.js, from Microsoft's reference): how many mandatory and
// optional arguments, each argument in order, then what it does. The
// share you get right is 15% of match performance — taken 10% from Skill
// and 5% from Health — scaled so guessing (1 in 4) scores exactly what
// those would have, and knowing them is an edge.
const EDU = {
  trainFns: 3, // functions in a preseason training check
  trainGroups: 2, // …or Power Query groups (each is several questions)
  trainSkill: 5, // its most to the invitational's skill (all right)…
  trainCourse: 4, // …and hours to its course
  defaultShare: 0.2, // Knowledge's share of match performance, to start with…
  maxShare: 0.8, // …and at most (the Games slider)
  quizPart: 0.75, // of which the function questions (the rest: the general one)
  genGoalWeight: 3, // completion weight of "Knowledge mastered"
  setGoalWeight: 1, // …and of each invitational's own question set
  phoneQs: 3, // 📱 Mobile: phone questions per check (in place of a function)
  sprinkle: 0.25, // share of normal checks drawn from a played invitational's bank
  guess: 0.25, // four options a question
  masteryWeight: 7, // completion weight of "Formulas mastered"
  pandasWeight: 2, // …and of the Python Invitational's set
};
// How often rivals get them right, by league (5 … 1, 0 = the top tier).
const EDU_RIVAL_ACC = { 5: 0.45, 4: 0.5, 3: 0.55, 2: 0.6, 1: 0.65, 0: 0.75 };
const EDU_EVENT_ACC = 0.7;
const EDU_SKILL_NAMES = { lambda: "LAMBDA Craft", single: "Single-Cell Solutions", speed: "Speed & Shortcuts" };

function eduParseArgs(spec) {
  return (spec ? spec.split("|").map((x) => x.trim()).filter(Boolean) : []).map((label) => ({ label, rep: label === "...", opt: label === "..." || label.startsWith("["), n: label.replace(/[[\]]/g, "") }));
}
const EDU_LIST = (typeof EDU_FUNCS === "undefined" ? [] : EDU_FUNCS).map(([name, skill, titan, tier, desc, args, cat, extra]) => ({ name, skill, titan, tier, desc, cat, extra: !!extra, args: eduParseArgs(args) }));
// The esports set: everything but the 📚 Completionist extras.
const EDU_CORE = EDU_LIST.filter((f) => !f.extra);
const EDU_PY = (typeof EDU_PANDAS === "undefined" ? [] : EDU_PANDAS).map(([name, desc, args]) => ({ name, bank: "py", skill: "python", titan: "python", tier: 0, desc, cat: "Python", args: eduParseArgs(args), py: true }));
// The invitationals' banks (edu-banks.js). pri: asked first while lower —
// Power Query's common functions, VBA's common ones, the commands that are
// hard in plain Excel.
const EDU_RAW_BANKS = typeof EDU_BANKS === "undefined" ? {} : EDU_BANKS;
const EDU_BANK = {
  py: EDU_PY,
  // ⚡ Power Query in groups of look-alikes (edu-pqgroups.js): a group is
  // asked and mastered as one, like a function.
  pq: typeof EDU_PQ_GROUPS !== "undefined"
    ? EDU_PQ_GROUPS.map(([name, desc, takes, extra, level, members]) => ({ name, bank: "pq", skill: "pq", tier: 0, pri: level, grp: true, desc, takes, extra: !!extra, args: [], members: members.map(([fn, t]) => ({ name: fn, t })) }))
    : (EDU_RAW_BANKS.pq || []).map(([name, level, cat, desc, args, extra]) => ({ name, bank: "pq", skill: "pq", tier: 0, pri: level, cat, desc, extra: !!extra, args: eduParseArgs(args) })),
  vba: (EDU_RAW_BANKS.vba || []).map(([name, level, cat, desc, args, extra]) => ({ name, bank: "vba", skill: "vba", tier: 0, pri: level, cat, desc, extra: !!extra, args: eduParseArgs(args) })),
  robot: (EDU_RAW_BANKS.robot || []).map(([name, hard, group, src, desc, extra, code]) => ({ name, bank: "robot", skill: "robot", tier: 0, pri: hard ? 1 : 2, group, src, desc, code: code || "", extra: !!extra, args: [], cmd: true })),
  lam: (EDU_RAW_BANKS.lam || []).map(([name, desc, args, extra]) => ({ name, bank: "lam", skill: "lam", tier: 0, desc, extra: !!extra, args: eduParseArgs(args) })),
};
const EDU_BANK_INFO = {
  py: { name: "Python functions", icon: "🐍", what: "Python in Excel and pandas", weight: 1 },
  pq: { name: "Power Query groups", icon: "⚡", what: "a group of look-alike Power Query (M) functions — what they do, what arguments they take, then which one is which", weight: 2 },
  vba: { name: "VBA functions", icon: "💾", what: "a VBA function", weight: 1 },
  robot: { name: "OA Robot commands", icon: "🤖", what: "an OA Robot command", weight: 1 },
  lam: { name: "Lambda library", icon: "🧩", what: "a LAMBDA from the OA Robot libraries", weight: 1 },
};
// Each bank's esports set (what counts towards Completion).
function eduBankCore(id) {
  return EDU_BANK[id].filter((f) => !f.extra);
}
// What the setting asks from a bank.
function eduBankList(id) {
  return eduCompletionist() ? EDU_BANK[id] : eduBankCore(id);
}
const eduRecKey = (f) => (f.bank ? `${f.bank}:${f.name}` : f.name);
// 💡 General knowledge (edu-general.js): one question per Knowledge check,
// mastered on its own (answer it right once).
const EDU_GEN_ALL = (typeof EDU_GENERAL === "undefined" ? [] : EDU_GENERAL).map(([id, skill, titan, tier, topic, text, a, ...wrong]) => ({ id, skill, titan, tier, topic, text, a, wrong }));
// A shortcut is one question asked either way round: "Which shortcut: go to
// A1?" (its id) or, half the time, "What does Ctrl+Home do?" (alt).
// altOf maps the other way round's id to the question's (altFor: back).
// A function, not a const: saves are migrated while the page is loading.
function eduGenPairs() {
  if (eduGenPairs.cache) return eduGenPairs.cache;
  const rows = typeof EDU_GENERAL === "undefined" ? [] : EDU_GENERAL; // [id, skill, titan, tier, topic, text, a, …]
  const lowerFirst = (x) => x.charAt(0).toLowerCase() + x.slice(1);
  const whatDoes = new Map();
  rows.forEach((r) => {
    const m = r[4] === "Keyboard shortcuts" && r[5].match(/^What does (.+) do\?$/);
    if (m) whatDoes.set(`${m[1]}|${lowerFirst(r[6])}`, r[0]);
  });
  const altOf = {}, altFor = {};
  rows.forEach((r) => {
    const m = r[4] === "Keyboard shortcuts" && r[5].match(/^Which shortcut: (.+)\?$/);
    const alt = m && whatDoes.get(`${r[6]}|${m[1]}`);
    if (alt) {
      altOf[alt] = r[0];
      altFor[r[0]] = alt;
    }
  });
  return (eduGenPairs.cache = { altOf, altFor });
}
const EDU_GEN = (() => {
  const { altOf, altFor } = eduGenPairs();
  const byId = new Map(EDU_GEN_ALL.map((g) => [g.id, g]));
  return EDU_GEN_ALL.filter((g) => !altOf[g.id]).map((g) => {
    const alt = altFor[g.id] && byId.get(altFor[g.id]);
    return alt ? { ...g, alt: { id: alt.id, text: alt.text, a: alt.a, wrong: alt.wrong } } : g;
  });
})();
// A save from before: a shortcut mastered (or a favourite) either way round
// counts for the one question.
function eduGenCarryOver(s) {
  if (!s.edu || !s.edu.gen) return;
  const gen = s.edu.gen, favs = s.edu.favs || {};
  Object.entries(eduGenPairs().altOf).forEach(([alt, main]) => {
    const a = gen[alt];
    if (a) {
      const m = gen[main];
      if (!m) gen[main] = { ...a };
      else {
        m.seen = (m.seen || 0) + (a.seen || 0);
        m.mastered = !!(m.mastered || a.mastered);
        m.last = Math.max(m.last || 0, a.last || 0);
      }
      delete gen[alt];
    }
    if (favs[`g:${alt}`]) {
      favs[`g:${main}`] = true;
      delete favs[`g:${alt}`];
    }
  });
}
// The invitationals' own sets (edu-inv.js): an invitational's general
// question comes from its set — Mobile's from the function picker, with
// three "Excel on mobile" questions in place of a function. Once you've
// played it, its sets join the general questions, marked with its icon.
const EDU_SET_INFO = {
  pq: { event: "pq", name: "Power Query knowledge" },
  vba: { event: "vba", name: "VBA knowledge" },
  robot: { event: "robot", name: "OA Robot knowledge" },
  lam: { event: "lam", name: "Lambda knowledge" },
  py: { event: "py", name: "Python knowledge" },
  phone: { event: "mob", name: "Excel on mobile" },
  pick: { event: "mob", name: "Function picker" },
};
const EDU_RAW_SETS = typeof EDU_INV === "undefined" ? {} : EDU_INV;
const EDU_SETS = Object.fromEntries(Object.keys(EDU_SET_INFO).map((id) => [id, (EDU_RAW_SETS[id] || []).map(([gid, skill, titan, tier, topic, text, a, ...wrong]) => ({ id: gid, set: id, skill, titan, tier, topic, text, a, wrong }))]));
const eduSetIcon = (id) => EVENTS[EDU_SET_INFO[id].event].icon;
// An invitational you've played (Python and Mobile: a series started).
function eduEventPlayed(id) {
  const es = state[EVENTS[id].stateKey];
  return !!es && !!(es.played || es.wonYears.length || (!EVENTS[id].tri && es.series));
}
// The sets that have joined the general questions.
function eduMergedSets() {
  return Object.keys(EDU_SETS).filter((id) => EDU_SETS[id].length && eduEventPlayed(EDU_SET_INFO[id].event));
}
// An invitational's own general set (Mobile: the function picker).
function eduEventGenSet(ev) {
  return EDU_SETS[ev === "mob" ? "pick" : ev] || [];
}
function eduGenAvailable(tier = state.peakLeagueTier) {
  return EDU_GEN.filter((g) => g.tier >= tier);
}
function eduGenMasteredCount(list) {
  const rec = state.edu.gen || {};
  return list.filter((g) => rec[g.id] && rec[g.id].mastered).length;
}
// The week's focus skills (the top tier: its own three) up to your
// league's level; an invitational's or a practice check draws on any skill.
// Not yet mastered first (those got wrong before, half the time).
// An invitational's check asks from its own set (all of it) until every
// question there is mastered, then from the general questions.
function eduPickGeneral(m) {
  const own = m.event ? eduEventGenSet(m.event) : [];
  const rec = state.edu.gen || {};
  if (own.some((g) => !(rec[g.id] && rec[g.id].mastered))) return eduPickQuestion(own);
  // 🆕 Features now in everyone's Excel are standard questions too.
  const all = [...EDU_GEN, ...eduNewOpen(EDU_NEW_GA), ...eduMergedSets().flatMap((id) => EDU_SETS[id])];
  const upTo = all.filter((g) => g.tier >= state.leagueTier);
  let pool = upTo;
  if (!m.event && !m.practice) {
    const keys = state.activeSkills || [];
    const mine = upTo.filter((g) => (inTop() ? keys.includes(g.titan) : keys.includes(g.skill)));
    if (mine.length) pool = mine;
  }
  // Something new before a repeat: the week's focus skills, then any skill
  // at your level, then one league up. Only then the longest-ago mastered.
  const open = (list) => list.filter((g) => !(rec[g.id] && rec[g.id].mastered));
  if (open(pool).length) return eduPickQuestion(pool);
  if (open(upTo).length) return eduPickQuestion(upTo);
  const ahead = open(all.filter((g) => g.tier >= state.leagueTier - 1));
  if (ahead.length) return eduPickQuestion(ahead);
  return eduPickQuestion(pool);
}
function eduPickQuestion(pool) {
  if (!pool.length) return null;
  const rec = state.edu.gen || {};
  const r = (g) => rec[g.id];
  const open = pool.filter((g) => !(r(g) && r(g).mastered));
  if (!open.length) {
    const oldest = pool.slice().sort((a, b) => ((r(a) && r(a).last) || 0) - ((r(b) && r(b).last) || 0)).slice(0, 5);
    return oldest[randInt(0, oldest.length - 1)];
  }
  const wrong = open.filter((g) => r(g) && r(g).seen);
  const fresh = open.filter((g) => !(r(g) && r(g).seen));
  let cand = wrong.length && (!fresh.length || Math.random() < 0.5) ? wrong : fresh;
  const own = cand.filter((g) => g.tier === state.leagueTier);
  if (own.length && Math.random() < 0.6) cand = own;
  return cand[randInt(0, cand.length - 1)];
}
// Adds the general question as a Knowledge check's last.
function eduAddGeneral(quiz, m) {
  if (m.train) return quiz; // training checks are the invitational's own set only
  const g = eduPickGeneral(m);
  // A shortcut: either way round, at random (one question, one record).
  const q = g && g.alt && Math.random() < 0.5 ? g.alt : g;
  if (g) quiz.qs.push({ k: "gen", gid: g.id, set: g.set, t: q.text, a: q.a, o: eduShuffle([q.a, ...q.wrong]) });
  return quiz;
}
// 📱 The Mobile Invitational's check: three questions on Excel on mobile
// (three per function slot of a training check too — nine in all), then
// the picker question. Once all are mastered, the longest-ago come back.
function eduBuildPhoneQuiz(m) {
  const qs = [];
  for (let i = 0; i < EDU.phoneQs; i++) {
    const g = eduPickQuestion(EDU_SETS.phone.filter((x) => !qs.some((q) => q.gid === x.id) && !(m.exclude || []).includes(x.id)));
    if (g) qs.push({ k: "ph", gid: g.id, t: g.text, a: g.a, o: eduShuffle([g.a, ...g.wrong]) });
  }
  return eduAddGeneral({ key: m.key, fn: null, event: m.event, qs, i: 0, picks: [] }, m);
}
// A general or phone question's record: mastered once it's answered right.
// True if that's just happened.
function eduGenMark(gid, right) {
  gid = eduGenPairs().altOf[gid] || gid; // a check started before the merge
  const g = (state.edu.gen = state.edu.gen || {});
  const r = (g[gid] = g[gid] || { seen: 0, mastered: false, last: 0 });
  r.seen += 1;
  r.last = state.day;
  const newly = right && !r.mastered;
  if (right) r.mastered = true;
  return newly;
}

function eduOn(s) {
  s = s || liveState();
  return !!(s && s.edu && s.edu.on);
}
// The two sets: 📘 Esports (the default) and 📚 Completionist (plus extras).
function eduCompletionist(s) {
  s = s || liveState();
  return eduOn(s) && s.edu.set === "completionist";
}
function eduModeLabel() {
  return !eduOn() ? "off" : `${eduCompletionist() ? "📚 Completionist" : "Esports"} · ${Math.round(eduShare() * 100)}%`;
}
// Every function the setting asks about.
function eduList() {
  return eduCompletionist() ? EDU_LIST : EDU_CORE;
}
// Esports-set functions you can be asked about at a stage of your career:
// everything up to your best league's level (the top tier: all of them).
function eduAvailable(tier = state.peakLeagueTier) {
  return EDU_CORE.filter((f) => f.tier >= tier);
}
// The extras so far (📚 Completionist).
function eduExtrasAvailable(tier = state.peakLeagueTier) {
  return EDU_LIST.filter((f) => f.extra && f.tier >= tier);
}
function eduMasteredCount(list) {
  const rec = state.edu.fns;
  return list.filter((f) => rec[eduRecKey(f)] && rec[eduRecKey(f)].mastered).length;
}

// The next match, if there is one within `days` days (today included).
function eduNextMatch(days) {
  const info = getNextMatchInfo();
  if (!["event", "fixture", "playoff"].includes(info.kind) || info.daysUntil > days) return null;
  const ev = info.kind === "event" ? nextEventGame() : null;
  return { info, event: ev ? ev.id : null, key: `${state.year}·${state.seasonPhase}·${ev ? ev.id + ev.n : state.seasonPhase === "playoffs" ? state.playoff.stage : state.roundIndex}` };
}
// A quiz is due before running `days` days if a match falls in them and
// this match's quiz hasn't been taken yet.
function eduQuizDue(days) {
  if (!eduOn()) return null;
  const m = eduNextMatch(days);
  if (!m) return null;
  const q = state.edu.quiz;
  return q && q.key === m.key ? null : m;
}

// What you can be asked before a match: the week's focus skills, up to
// your league's level (the top tier: its own three skills, every
// function). An invitational asks its own set (Mobile: eduBuildPhoneQuiz).
function eduPool(m) {
  if (m.practice) return eduPracticePool();
  if (m.event && EDU_BANK[m.event]) return eduBankList(m.event);
  // Once you've played an invitational, its bank turns up in normal checks
  // now and then (Power Query twice as often).
  if (!m.event) {
    const banks = eduPlayedBanks();
    if (banks.length && Math.random() < EDU.sprinkle) {
      const total = banks.reduce((a, id) => a + EDU_BANK_INFO[id].weight, 0);
      let r = Math.random() * total;
      const id = banks.find((b) => (r -= EDU_BANK_INFO[b].weight) < 0) || banks[0];
      return eduBankList(id);
    }
  }
  const tier = state.leagueTier;
  const upTo = eduList().filter((f) => f.tier >= tier);
  const keys = state.activeSkills || [];
  const pool = upTo.filter((f) => (inTop() ? keys.includes(f.titan) : keys.includes(f.skill)));
  return pool.length ? pool : upTo;
}
// Not yet mastered first (those you got wrong before, half the time), and
// your own league's newer functions more often; once all are mastered,
// the ones asked longest ago.
function eduPickFunction(pool) {
  const rec = state.edu.fns;
  const r = (f) => rec[eduRecKey(f)];
  const open = pool.filter((f) => !(r(f) && r(f).mastered));
  if (!open.length) {
    const oldest = pool.slice().sort((a, b) => ((r(a) && r(a).last) || 0) - ((r(b) && r(b).last) || 0)).slice(0, 5);
    return oldest[randInt(0, oldest.length - 1)];
  }
  const wrong = open.filter((f) => r(f) && r(f).seen);
  const fresh = open.filter((f) => !(r(f) && r(f).seen));
  let cand = wrong.length && (!fresh.length || Math.random() < 0.5) ? wrong : fresh;
  if (cand[0] && cand[0].bank) {
    // A bank: its commoner items first (most of the time).
    const best = Math.min(...cand.map((f) => f.pri || 1));
    const first = cand.filter((f) => (f.pri || 1) === best);
    if (Math.random() < 0.8) cand = first;
  } else {
    const own = cand.filter((f) => f.tier === state.leagueTier);
    if (own.length && Math.random() < 0.6) cand = own;
  }
  return cand[randInt(0, cand.length - 1)];
}
// 🏖️ Retired: a practice check each day (skippable) — from Excel and every
// bank you've played, Power Query twice as often. Mastery only, no match.
function eduPracticeDue() {
  if (!eduOn() || !state.retired || state.edu.practiceDay === state.day) return null;
  return { practice: true, event: null, key: `practice·${state.day}`, info: { kind: "practice", daysUntil: 1 } };
}
function eduPracticePool() {
  const banks = ["excel", ...eduPlayedBanks()];
  const weight = (id) => (id === "excel" ? 1 : EDU_BANK_INFO[id].weight);
  let r = Math.random() * banks.reduce((a, id) => a + weight(id), 0);
  const id = banks.find((b) => (r -= weight(b)) < 0) || "excel";
  return id === "excel" ? eduList() : eduBankList(id);
}
// Offers today's practice check (or picks one up that was started).
function openEduPractice(m, onDone) {
  if (state.edu.current && state.edu.current.key === m.key) return openEduQuiz(m, onDone);
  openModal(`
    <div class="edu-quiz">
      <div class="edu-head"><span>📘 Today's practice check</span><span>🏖️ Retired</span></div>
      <p class="modal-sub">One function or command from Excel or an invitational you've played — mastery only, nothing at stake. Once started, it has to be finished.</p>
      <button class="primary-btn" id="eduPracticeGo">Start ▶</button>
      <button class="ghost-btn" id="eduPracticeSkip">Skip today</button>
    </div>`, { ownClose: true, onDismiss: () => {} });
  $("eduPracticeGo").addEventListener("click", () => openEduQuiz(m, onDone));
  $("eduPracticeSkip").addEventListener("click", () => {
    state.edu.practiceDay = state.day;
    saveState();
    closeModal();
    if (onDone) onDone();
  });
}
// 📘 Training checks: at the end of each full week of an invitational's
// preseason (not on its game days — so two in a Full game, one in a Half,
// none in a Short), EDU.trainFns full functions from its own set. Mastery
// counts as usual; the share right goes straight into the invitational's
// skill (up to +EDU.trainSkill) and course (up to +EDU.trainCourse hours).
// How many functions (or Power Query groups) a training check asks.
function eduTrainCount(ev) {
  return ev === "pq" && EDU_BANK.pq.length && EDU_BANK.pq[0].grp ? EDU.trainGroups : EDU.trainFns;
}
function eduTrainDays() {
  const out = [];
  for (let d = BAL.roundIntervalDays; d <= BAL.preseasonDays - PY_GAMES; d += BAL.roundIntervalDays) out.push(d);
  return out;
}
// Due before running `days` days if one of them ends such a week.
function eduTrainingDue(days) {
  if (!eduOn() || !isPreseason()) return null;
  const ev = preseasonEvent();
  if (!ev) return null;
  const d = eduTrainDays().find((x) => x > state.phaseDay && x <= state.phaseDay + days);
  if (d == null) return null;
  const key = `${state.year}·${state.retired ? state.retired.block : 0}·train·${d}`;
  if ((state.edu.trainDone || []).includes(key)) return null;
  return { train: true, event: ev, key, info: { kind: "train", daysUntil: d - state.phaseDay } };
}
// Runs (or picks up) a training check: its functions one after another,
// then the bonus.
function openEduTraining(m, onDone) {
  // Keyed by the day and the invitational: switching invitational part-way
  // starts the new one's check afresh rather than carrying a score over.
  if (!state.edu.train || state.edu.train.key !== m.key || (state.edu.train.event && state.edu.train.event !== m.event)) state.edu.train = { key: m.key, event: m.event, i: 0, right: 0, total: 0, fns: [] };
  const t = state.edu.train;
  if (t.i >= eduTrainCount(m.event)) return eduTrainingSummary(m, onDone);
  const sub = { ...m, key: `${m.key}#${t.i}`, trainKey: m.key, trainIdx: t.i, exclude: t.fns || [] };
  openEduQuiz(sub, () => openEduTraining(m, onDone));
}
// The bonus for the share right, applied once.
function eduTrainingSummary(m, onDone) {
  const t = state.edu.train, E = EVENTS[m.event], es = evState(m.event);
  const acc = t.total ? t.right / t.total : 0;
  const key = E.skill.key, before = state.stats.skills[key] || 0;
  state.stats.skills[key] = Math.min(skillCap(key), before + EDU.trainSkill * acc);
  const gain = state.stats.skills[key] - before;
  let hours = EDU.trainCourse * acc;
  const done = [];
  while (hours > 1e-9 && evCurrent(m.event) != null) {
    const i = evCurrent(m.event), need = evCourseHours(m.event, i);
    const used = Math.min(hours, need - es.course[i]);
    es.course[i] += used;
    hours -= used;
    if (es.course[i] >= need - 1e-9) {
      es.course[i] = need;
      es.mastered.push(E.course[i].name);
      done.push(E.course[i]);
    }
  }
  const courseGain = EDU.trainCourse * acc - hours;
  state.edu.trainDone = [...(state.edu.trainDone || []), m.key].slice(-12);
  state.edu.train = null;
  const pct = Math.round(100 * acc);
  logEvent(`📘 Training check: ${t.right}/${t.total} right (${pct}%) — ${E.skill.icon} ${E.skill.name} +${fmt1(gain)}${courseGain > 0 ? `, 📚 course +${fmt1(courseGain)}h` : ""}.${done.map((c) => ` ${c.icon} Mastered ${c.name}!`).join("")}`, "event-good");
  saveState();
  const i = evCurrent(m.event);
  openModal(`
    <div class="edu-quiz">
      <div class="edu-head"><span>📘 Training check · ${E.icon} ${E.name}</span><span class="edu-qn">${t.right}/${t.total}</span></div>
      <div class="edu-prompt">${pct}% right</div>
      <div class="kv-row"><span>${E.skill.icon} ${E.skill.name}</span><span>+${fmt1(gain)} <span class="kv-dim">(now ${fmt(state.stats.skills[key])})</span></span></div>
      <div class="kv-row"><span>📚 Course</span><span>${courseGain > 0 ? `+${fmt1(courseGain)}h` : "—"} <span class="kv-dim">${i == null ? "(all 3 mastered)" : `(${E.course[i].name} ${fmt(es.course[i])}/${evCourseHours(m.event, i)}h)`}</span></span></div>
      ${done.map((c) => `<div class="callout edu-mastered">${c.icon} Mastered ${escapeHtml(c.name)}! ${escapeHtml(c.desc)} in the ${escapeHtml(E.name)}.</div>`).join("")}
      <p class="modal-sub">A week of preparation: the share right is worth up to +${EDU.trainSkill} ${E.skill.name} and +${EDU.trainCourse}h of course.</p>
      <button class="primary-btn" id="eduTrainGo">Carry on ▶</button>
    </div>`, {
    ownClose: true,
    onDismiss: () => {
      renderAll();
      if (onDone) onDone();
    },
  });
  $("eduTrainGo").addEventListener("click", closeModal);
}
// Banks you've played the invitational for (Python: revealed and played).
function eduPlayedBanks() {
  return Object.keys(EDU_BANK).filter((id) => eduEventPlayed(id) && EDU_BANK[id].length);
}

function eduShuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(0, i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// Three wrong answers from a candidate list: never the right one (or
// anything that reads the same), never twice.
function eduPickWrong(right, candidates, norm = (x) => x.toLowerCase()) {
  const seen = new Set([norm(right)]);
  const out = [];
  for (const c of eduShuffle(candidates.slice())) {
    if (out.length === 3) break;
    if (seen.has(norm(c))) continue;
    seen.add(norm(c));
    out.push(c);
  }
  return out;
}
const eduArgNorm = (x) => x.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const EDU_REPEAT = "… (repeats)";
function eduCountOptions(right, max) {
  const near = [];
  for (let d = 1; near.length < 8 && d < 10; d++) [right - d, right + d].forEach((v) => v >= 0 && v <= Math.max(max, 3) && near.push(v));
  return eduShuffle([right, ...near.slice(0, 5).sort(() => Math.random() - 0.5).slice(0, 3)].map(String));
}
// The optional count: a number, or "N + repeats" when a group repeats.
function eduOptLabel(n, rep) {
  return rep ? `${n} + repeats` : String(n);
}

// One function's questions. Wrong answers get closer to the right one as
// you climb: random at League 5–4, the same skill at 3–2, the same
// function's other arguments and look-alikes at League 1 and the top.
function eduBuildQuiz(f, m) {
  if (f.cmd) return eduBuildCommandQuiz(f, m);
  if (f.grp) return eduBuildGroupQuiz(f, m);
  const tier = f.bank ? 1 : state.leagueTier;
  const hard = tier <= 1, mid = tier <= 3;
  const source = f.bank ? eduBankList(f.bank) : eduList();
  const near = mid ? source.filter((g) => g.skill === f.skill && g !== f) : source.filter((g) => g !== f);
  const pool = near.length >= 8 ? near : source.filter((g) => g !== f);
  const mand = f.args.filter((a) => !a.opt).length;
  const opt = f.args.filter((a) => a.opt && !a.rep).length;
  const rep = f.args.some((a) => a.rep);
  const qs = [];
  qs.push({ k: "mand", a: String(mand), o: eduCountOptions(mand, 6) });
  const optRight = eduOptLabel(opt, rep);
  const nearOpt = [];
  for (let n = Math.max(0, opt - 2); n <= opt + 2; n++) nearOpt.push(String(n), eduOptLabel(n, true));
  const optWrong = eduPickWrong(optRight, nearOpt);
  qs.push({ k: "opt", a: optRight, o: eduShuffle([optRight, ...optWrong]) });
  const allArgs = [...new Set(pool.flatMap((g) => g.args.filter((a) => !a.rep).map((a) => a.label)))];
  f.args.forEach((arg, i) => {
    const shown = f.args.slice(0, i).map((a) => a.label);
    const right = arg.rep ? EDU_REPEAT : arg.label;
    let cands = allArgs.filter((x) => !shown.some((s) => eduArgNorm(s) === eduArgNorm(x)));
    if (hard) {
      // The function's own later arguments, then names sharing a word.
      const own = f.args.slice(i + 1).filter((a) => !a.rep).map((a) => a.label);
      const words = arg.n.split(/[_\d]+/).filter((w) => w.length > 2);
      const alike = cands.filter((x) => words.some((w) => x.toLowerCase().includes(w)));
      cands = [...eduShuffle(own), ...eduShuffle(alike), ...eduShuffle(cands)];
      if (rep && !arg.rep) cands.unshift(EDU_REPEAT);
    }
    const wrong = hard ? eduPickWrongOrdered(right, cands) : eduPickWrong(right, cands, eduArgNorm);
    qs.push({ k: "arg", i, a: right, o: eduShuffle([right, ...wrong]) });
  });
  const alike = !hard ? [] : eduLookalikes(f).map((n) => source.find((g) => g.name === n)).filter(Boolean).map((g) => g.desc);
  const descs = [...eduShuffle(alike), ...eduShuffle(pool.map((g) => g.desc))];
  qs.push({ k: "desc", a: f.desc, o: eduShuffle([f.desc, ...eduPickWrongOrdered(f.desc, descs)]) });
  return eduAddGeneral({ key: m.key, fn: eduRecKey(f), event: m.event, qs, i: 0, picks: [] }, m);
}
// Look-alikes (by bank; "excel" = the core list): never in the same check,
// and when one is asked what it does, the others' descriptions are the
// first wrong answers, so the question tests the difference.
const EDU_LOOKALIKES = {
  excel: [["CHISQ.DIST", "CHISQ.DIST.RT", "CHISQ.INV", "CHISQ.INV.RT"], ["F.DIST", "F.DIST.RT"], ["F.INV", "F.INV.RT"], ["T.DIST", "T.DIST.2T", "T.DIST.RT"], ["T.INV", "T.INV.2T"], ["RANK.AVG", "RANK.EQ"], ["GAMMALN", "GAMMALN.PRECISE"], ["ERF", "ERF.PRECISE"], ["ERFC", "ERFC.PRECISE"], ["LEFT", "RIGHT", "MID"], ["TRIM", "CLEAN"]],
  vba: [["LTrim", "RTrim", "Trim"], ["Int", "Fix"], ["Spc", "Tab"], ["Left", "Right", "Mid"], ["InStr", "InStrRev"], ["UBound", "LBound"]],
  robot: [["Save Answers To Left", "Save Game Answers To Left"]],
};
function eduLookalikes(f) {
  if (!f) return [];
  const fam = (EDU_LOOKALIKES[f.bank || "excel"] || []).find((g) => g.includes(f.name));
  return fam ? fam.filter((n) => n !== f.name) : [];
}
// Like eduPickWrong, but keeps the candidates' order (best look-alikes first).
function eduPickWrongOrdered(right, candidates) {
  const seen = new Set([eduArgNorm(right)]);
  const out = [];
  for (const c of candidates) {
    if (out.length === 3) break;
    if (seen.has(eduArgNorm(c))) continue;
    seen.add(eduArgNorm(c));
    out.push(c);
  }
  return out;
}
// ⚡ A Power Query group's questions: what they do and what arguments they
// take (wrong answers: other groups', the same area's first), then "Which
// one …?" for each function, in any order (wrong answers: the others in the
// group, then look-alikes from the same namespace).
function eduBuildGroupQuiz(f, m) {
  const all = EDU_BANK.pq, area = (g) => g.name.split(":")[0], ns = (n) => n.split(".")[0];
  const near = (get) => [...eduShuffle(all.filter((g) => g !== f && area(g) === area(f)).map(get)), ...eduShuffle(all.filter((g) => g !== f && area(g) !== area(f)).map(get))];
  const qs = [
    { k: "gp", a: f.desc, o: eduShuffle([f.desc, ...eduPickWrongOrdered(f.desc, near((g) => g.desc))]) },
    { k: "ga", a: f.takes, o: eduShuffle([f.takes, ...eduPickWrongOrdered(f.takes, near((g) => g.takes))]) },
  ];
  const others = all.filter((g) => g !== f).flatMap((g) => g.members.map((x) => x.name));
  eduShuffle(f.members.slice()).forEach((x) => {
    const cands = [...eduShuffle(f.members.filter((y) => y !== x).map((y) => y.name)), ...eduShuffle(others.filter((n) => ns(n) === ns(x.name))), ...eduShuffle(others.slice())];
    qs.push({ k: "gw", fn: x.name, t: x.t, a: x.name, o: eduShuffle([x.name, ...eduPickWrongOrdered(x.name, cands)]) });
  });
  return eduAddGeneral({ key: m.key, fn: eduRecKey(f), event: m.event, qs, i: 0, picks: [] }, m);
}
function eduFnByKey(key) {
  const m = key.match(/^([a-z]+):(.*)$/);
  return m && EDU_BANK[m[1]] ? EDU_BANK[m[1]].find((f) => f.name === m[2]) : EDU_LIST.find((f) => f.name === key);
}
// An OA Robot command's questions, the way a match asks them: here's a job,
// which command does it? Then its launch code (when it has one). (Which
// add-in or group it's in isn't asked: knowing that doesn't help you play.)
// A command's codes, one by one ("BS, CBS, S" → BS, CBS, S).
function eduRobotCodes(code) {
  return String(code || "").split(/[,·]/).map((c) => c.trim().toLowerCase()).filter(Boolean);
}
function eduBuildCommandQuiz(f, m) {
  const qs = [];
  // Wrong commands: the same group first, then the same add-in, then any —
  // never one that does the very same job.
  const same = (g) => g.desc.toLowerCase() === f.desc.toLowerCase();
  const pool = EDU_BANK.robot.filter((g) => g !== f && !same(g));
  const wrongCmds = [
    ...eduShuffle(pool.filter((g) => f.group && g.group === f.group)),
    ...eduShuffle(pool.filter((g) => g.src === f.src && !(f.group && g.group === f.group))),
    ...eduShuffle(pool.filter((g) => g.src !== f.src)),
  ].map((g) => g.name);
  qs.push({ k: "task", a: f.name, o: eduShuffle([f.name, ...eduPickWrongOrdered(f.name, wrongCmds)]) });
  if (f.code) {
    // Wrong answers: other commands' codes sharing none of these, closest in length first.
    const mine = eduRobotCodes(f.code), seen = new Set([f.code.toLowerCase()]);
    const cands = eduShuffle(EDU_BANK.robot.filter((g) => g !== f && g.code && !eduRobotCodes(g.code).some((c) => mine.includes(c))).map((g) => g.code))
      .filter((c) => !seen.has(c.toLowerCase()) && seen.add(c.toLowerCase()))
      .sort((a, b) => Math.abs(a.length - f.code.length) - Math.abs(b.length - f.code.length));
    if (cands.length >= 3) qs.push({ k: "code", a: f.code, o: eduShuffle([f.code, ...cands.slice(0, 3)]) });
  }
  return eduAddGeneral({ key: m.key, fn: eduRecKey(f), event: m.event, qs, i: 0, picks: [] }, m);
}

// 📚 Completionist: every function — extras and Python included — and
// every question mastered.
function eduAllMastered() {
  return eduMasteredCount(EDU_LIST) === EDU_LIST.length && Object.values(EDU_BANK).every((list) => eduMasteredCount(list) === list.length) && [EDU_GEN, ...Object.values(EDU_SETS)].every((list) => eduGenMasteredCount(list) === list.length);
}
function eduCheckCompletionist() {
  if (!eduCompletionist() || (state.trophies && state.trophies.completionist) || !eduAllMastered()) return;
  state.trophies.completionist = state.year;
  logEvent(`📚 <b>Completionist!</b> Every one of Excel's ${EDU_LIST.length} functions, every invitational's set and every question mastered — a trophy for the cabinet.`, "event-good");
}

// A finished quiz: its score for the match, and the function's record —
// mastered once every question is right in one go (a phone question: once
// it's right).
function eduFinishQuiz(cur) {
  // The general question is scored and mastered on its own.
  const gi = cur.qs.findIndex((q) => q.k === "gen");
  let gen = null, genNewly = false;
  if (gi >= 0) {
    const gq = cur.qs[gi];
    gen = cur.picks[gi] === gq.a;
    genNewly = eduGenMark(gq.gid, gen);
    state.edu.genAsked = (state.edu.genAsked || 0) + 1;
    state.edu.genCorrect = (state.edu.genCorrect || 0) + (gen ? 1 : 0);
  }
  const fq = cur.qs.map((q, i) => i).filter((i) => i !== gi);
  const right = fq.filter((i) => cur.picks[i] === cur.qs[i].a).length;
  const total = fq.length;
  let newly = false;
  if (cur.fn) {
    const rec = (state.edu.fns[cur.fn] = state.edu.fns[cur.fn] || { seen: 0, right: 0, mastered: false, last: 0 });
    rec.seen += 1;
    rec.last = state.day;
    const full = right === total;
    newly = full && !rec.mastered;
    if (full) rec.mastered = true;
    if (full) rec.right += 1;
  } else fq.forEach((i) => eduGenMark(cur.qs[i].gid, cur.picks[i] === cur.qs[i].a) && (newly = true));
  // A group's functions keep their own records too (not shown).
  cur.qs.forEach((q, i) => {
    if (q.k !== "gw") return;
    const r = (state.edu.fns[`pq:${q.fn}`] = state.edu.fns[`pq:${q.fn}`] || { seen: 0, right: 0, mastered: false, last: 0 });
    r.seen += 1;
    r.last = state.day;
    if (cur.picks[i] === q.a) {
      r.right += 1;
      r.mastered = true;
    }
  });
  state.edu.asked = (state.edu.asked || 0) + total;
  state.edu.correct = (state.edu.correct || 0) + right;
  state.edu.quiz = { key: cur.key, fn: cur.fn, right, total, acc: right / total, newly, gen, genNewly };
  state.edu.current = null;
  if (newly || genNewly) eduCheckCompletionist();
  return state.edu.quiz;
}

// The quiz's points for a match: guessing (1 in 4) is worth what the 10%
// Skill and 5% Health it replaces would have been — `neutral` — and every
// right answer above that moves it towards 100 (below it, towards 0).
function eduValue(acc, neutral) {
  if (acc == null) return neutral;
  return acc >= EDU.guess ? neutral + (100 - neutral) * ((acc - EDU.guess) / (1 - EDU.guess)) : neutral * (acc / EDU.guess);
}
// What the Knowledge share replaced is worth: performance on the other
// four alone (Calm and Rest default to Health, as for rivals).
function eduNeutral(skill, phys, composure = phys, rest = phys) {
  const W = PERF_WEIGHTS;
  return (W.skill * skill + W.phys * phys + W.composure * composure + W.rest * rest) / (W.skill + W.phys + W.composure + W.rest);
}
// This match's quiz, if you've taken it (otherwise it counts as a guess).
function eduMatchAcc() {
  const q = state.edu && state.edu.quiz;
  return q && !q.used ? q.acc : null;
}
// A rival's knowledge: their league's rate, a little more or less with
// their rating; invitational opponents know their own material well.
function eduRivalAcc(r) {
  if (!r) return EDU_RIVAL_ACC[5];
  if (rivalEvent(r)) return EDU_EVENT_ACC;
  const tier = r.top ? TOP_TIER : r.league;
  const base = EDU_RIVAL_ACC[tier] != null ? EDU_RIVAL_ACC[tier] : EDU_RIVAL_ACC[5];
  return clamp(base + (r.rating - leagueRatingMid(r.top ? TOP_TIER : r.league)) * 0.0003, 0.2, 0.95);
}
// 📘 Knowledge's share of match performance (0–80%, the Games slider; 20%
// to start): 3/4 the function questions, 1/4 the general one, taken from
// Skill, Health, Calm and Rest in proportion. 0% = practice only — asked
// and mastered, no effect on matches.
function eduShare(s) {
  s = s || liveState();
  const v = s && s.edu ? s.edu.share : null;
  return v == null ? EDU.defaultShare : clamp(v, 0, EDU.maxShare);
}
// Performance weights in play.
function perfWeights() {
  const T = eduOn() ? eduShare() : 0;
  if (!T) return PERF_WEIGHTS;
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const W = Object.fromEntries(Object.entries(PERF_WEIGHTS).map(([k, w]) => [k, r3(w * (1 - T))]));
  return { ...W, quiz: r3(T * EDU.quizPart), gen: r3(T * (1 - EDU.quizPart)) };
}
// The general question: right is worth 100; wrong is set so that guessing
// (1 in 4) is worth exactly what it replaces — `neutral`.
function eduGenValue(right, neutral) {
  if (right == null) return neutral;
  return right ? 100 : Math.max(0, (neutral - 100 * EDU.guess) / (1 - EDU.guess));
}
function eduGenExpected(acc, neutral) {
  return acc * 100 + (1 - acc) * eduGenValue(false, neutral);
}
// This match's general question, if you've answered it.
function eduMatchGen() {
  const q = state.edu && state.edu.quiz;
  return q && !q.used && q.gen != null ? q.gen : null;
}

// An OA Robot command's description as a task: "Links the active cell…,
// goes there and copies it" → "You need to link the active cell…, go there
// and copy it." Ones that don't start with a verb are left as they are.
const EDU_TASK_BASE = new Set("Apply Autofit Choose Compact Convert Copy Create Enable Fill Filter Format Generate Get Group Make Paste Remove Select Show Split Start Translate Wrap".split(" "));
const EDU_TASK_THIRD = new Set("Aligns Applies Brings Builds Clears Copies Counts Creates Deletes Enables Ends Fills Filters Folds Forgets Goes Hides Keeps Links Lists Loads Looks Makes Mirrors Names Numbers Opens Pastes Points Reduces Removes Renames Replaces Returns Reverses Reverts Saves Searches Selects Sets Shortens Shows Splits Stacks Swaps Switches Toggles Trims Turns Unmerges Unpivots Updates Uses Wraps".split(" "));
function eduVerbBase(w) {
  return /ies$/.test(w) ? w.slice(0, -3) + "y" : /(oes|sses|shes|ches|xes|zes)$/.test(w) ? w.slice(0, -2) : w.slice(0, -1);
}
function eduTaskText(desc) {
  let d = String(desc || "").trim().replace(/,$/, "");
  const first = d.split(" ")[0];
  const end = /[.!?)]$/.test(d) ? "" : ".";
  if (!EDU_TASK_BASE.has(first) && !EDU_TASK_THIRD.has(first)) return d + end;
  const verb = EDU_TASK_THIRD.has(first) ? eduVerbBase(first) : first;
  // The verbs that follow on in the same task ("…, goes there and copies it").
  d = d.slice(first.length).replace(/(^|[,;:(] |\band |\bthen |\bor )(goes|copies|turns|saves|backs|creates|imports|applies|sums|lands|finds|expands|fills|restores|returns|reports|trims|writes|places|sets|aggregates|marks)\b/g, (m, pre, w) => pre + eduVerbBase(w)).replace(/; names\b/g, "; name");
  return `You need to ${verb.toLowerCase()}${d}${end}`;
}

// A question and its answer, one under the other — long answers get the
// whole width. you: what you picked, when it was wrong.
function eduQaRowHtml(qHtml, answer, you, extra) {
  return `<div class="edu-qa"><div class="edu-qa-q">${qHtml}</div><div class="edu-qa-a"><span><b>${escapeHtml(answer)}</b>${you != null ? ` <span class="kv-dim">(you: ${escapeHtml(you)})</span>` : ""}</span>${extra || ""}</div></div>`;
}

/* ---- The quiz screen ---- */
function eduPrompt(f, q) {
  if (q.k === "gen") return `${q.set ? eduSetIcon(q.set) : "💡"} <b>${q.set ? EDU_SET_INFO[q.set].name : "General knowledge"}</b><div class="edu-gen">${escapeHtml(q.t)}</div>`;
  if (q.k === "ph") return `📱 <b>Excel on mobile</b><div class="edu-gen">${escapeHtml(q.t)}</div>`;
  if (q.k === "gp" || q.k === "ga") return `⚡ ${q.k === "gp" ? "What do these do?" : "What arguments do these take?"}<div class="edu-members">${f.members.map((x) => `<code>${escapeHtml(x.name)}</code>`).join(" ")}</div>`;
  if (q.k === "gw") return `⚡ ${escapeHtml(q.t)}`;
  if (q.k === "cat") return `📱 In the function picker, which category is <code>${escapeHtml(f.name)}</code> in?`;
  if (q.k === "src") return `🤖 Which OA Robot add-in has the <b>${escapeHtml(f.name)}</b> command?`;
  if (q.k === "code") return `🤖 What's the launch code for <b>${escapeHtml(f.name)}</b>?`;
  if (q.k === "task") return `🤖 ${escapeHtml(eduTaskText(f.desc))} <b>Which command?</b>`;
  if (q.k === "group") return `🤖 Which group is <b>${escapeHtml(f.name)}</b> in?`;
  if (q.k === "desc" && f.cmd) return `What does the <b>${escapeHtml(f.name)}</b> command do?`;
  if (q.k === "mand") return `How many <b>mandatory</b> arguments does <code>${escapeHtml(f.name)}</code> have?`;
  if (q.k === "opt") return `How many <b>optional</b> arguments does <code>${escapeHtml(f.name)}</code> have?`;
  if (q.k === "desc") return `What does <code>${escapeHtml(f.name)}</code> do?`;
  const shown = f.args.slice(0, q.i).map((a) => (a.rep ? "…" : a.label));
  const nth = q.i + 1;
  const ord = nth === 1 ? "1st" : nth === 2 ? "2nd" : nth === 3 ? "3rd" : `${nth}th`;
  return `What's the <b>${ord}</b> argument?<div class="edu-syntax"><code>${escapeHtml(f.name)}(${shown.map(escapeHtml).join(", ")}${shown.length ? ", " : ""}<span class="edu-blank">?</span>)</code></div>`;
}
function eduSyntaxHtml(f, picks, qs) {
  if (f.grp) {
    const ok = {};
    qs.forEach((q, i) => q.k === "gw" && (ok[q.fn] = picks[i] === q.a));
    return `<div class="edu-members">${f.members.map((x) => `<code class="${ok[x.name] === false ? "edu-wrong" : "edu-right"}">${escapeHtml(x.name)}</code>`).join(" ")}</div>`;
  }
  if (f.cmd) return `<code>🤖 ${escapeHtml(f.name)}</code>${f.code ? ` <code>${escapeHtml(f.code)}</code>` : ""} <span class="kv-dim">${escapeHtml(f.src)}${f.group ? ` · ${escapeHtml(f.group)}` : ""}</span>`;
  const marks = {};
  qs.forEach((q, i) => q.k === "arg" && (marks[q.i] = picks[i] === q.a));
  return `<code>${escapeHtml(f.name)}(${f.args.map((a, i) => `<span class="${marks[i] === false ? "edu-wrong" : "edu-right"}">${escapeHtml(a.rep ? "…" : a.label)}</span>`).join(", ")})</code>`;
}
// Opens (or picks up) the quiz for the match `m`, then runs onDone. Once
// started it has to be finished: no ✕, and tapping outside just brings the
// same question back (an answer given stays given).
function openEduQuiz(m, onDone) {
  let cur = state.edu.current;
  // One started on a single Power Query function (before groups): start again.
  if (cur && cur.key === m.key && cur.fn && !eduFnByKey(cur.fn)) cur = null;
  if (!cur || cur.key !== m.key) {
    // A training check's functions are all different.
    if (m.event === "mob" && EDU_SETS.phone.length) cur = eduBuildPhoneQuiz(m);
    else {
      // …and no two look-alikes (LTrim, RTrim) in one check.
      const pool = eduPool(m);
      const asked = m.exclude ? pool.filter((g) => m.exclude.includes(eduRecKey(g))) : [];
      const alike = new Set(asked.flatMap((g) => eduLookalikes(g)));
      const fresh = m.exclude ? pool.filter((g) => !m.exclude.includes(eduRecKey(g)) && !alike.has(g.name)) : pool;
      cur = eduBuildQuiz(eduPickFunction(fresh.length ? fresh : pool), m);
    }
    state.edu.current = cur;
    saveState();
  }
  const f = cur.fn ? eduFnByKey(cur.fn) : null;
  const who = m.info.opponentName || m.info.eventName || "";
  const head = `<div class="edu-head"><span>📘 ${m.train ? `Training check · ${m.trainIdx + 1} of ${eduTrainCount(m.event)}` : m.practice ? "Practice check" : `Knowledge check${who ? ` · vs ${escapeHtml(who)}` : ""}`}</span><span class="edu-qn">Q${Math.min(cur.i + 1, cur.qs.length)}</span></div>`;
  // No total and no progress bar: how many questions there are would give
  // away how many arguments the function has.
  if (cur.i >= cur.qs.length) return eduReview(m, cur, f, onDone);
  // A lead-in you tap to start, so a quick second tap (End Week, say) can't
  // land on the first question's answers. Not for a practice check (it has
  // its own) or a training check's later parts.
  if (!cur.started && cur.i === 0 && !cur.picks.length && !m.practice && !(m.train && m.trainIdx > 0)) return eduLeadIn(m, cur, f, who, onDone);
  const guardUntil = cur.startedAt && Date.now() - cur.startedAt < 600 ? cur.startedAt + 600 : 0;
  const q = cur.qs[cur.i];
  openModal(`
    <div class="edu-quiz">
      ${head}
      <div class="edu-prompt">${eduPrompt(f, q)}</div>
      <div class="edu-options">${q.o.map((o, i) => `<button class="edu-opt${q.k === "arg" || q.k === "gw" ? " edu-mono" : ""}" data-edu-opt="${i}">${escapeHtml(o)}</button>`).join("")}</div>
      <div class="edu-feedback" id="eduFeedback"></div>
      <button class="primary-btn" id="eduNext" hidden>Next ▶</button>
    </div>`, { ownClose: true, onDismiss: () => openEduQuiz(m, onDone) });
  const buttons = [...document.querySelectorAll("[data-edu-opt]")];
  const showAnswer = (pick) => {
    buttons.forEach((x) => {
      x.disabled = true;
      const o = q.o[Number(x.dataset.eduOpt)];
      if (o === q.a) x.classList.add("edu-correct");
      else if (o === pick) x.classList.add("edu-incorrect");
    });
    $("eduFeedback").innerHTML = pick === q.a ? "✅ Right!" : `❌ It's <b>${escapeHtml(q.a)}</b>.`;
    const next = $("eduNext");
    next.hidden = false;
    next.textContent = cur.i + 1 >= cur.qs.length ? "See how you did ▶" : "Next ▶";
  };
  // Already answered (the app was closed, say): show it, ready for Next.
  if (cur.picks.length > cur.i) showAnswer(cur.picks[cur.i]);
  buttons.forEach((b) =>
    b.addEventListener("click", () => {
      if (cur.picks.length > cur.i || Date.now() < guardUntil) return;
      const pick = q.o[Number(b.dataset.eduOpt)];
      cur.picks.push(pick);
      showAnswer(pick);
      saveState();
    })
  );
  $("eduNext").addEventListener("click", () => {
    cur.i += 1;
    openEduQuiz(m, onDone);
  });
}
// What a check is about and what it's worth, before its first question.
function eduLeadIn(m, cur, f, who, onDone) {
  const gq = cur.qs.find((q) => q.k === "gen");
  const what = !f ? `${cur.qs.filter((q) => q.k === "ph").length} questions on 📱 Excel on mobile` : f.grp ? "⚡ a group of look-alike Power Query functions — what they do, their arguments, then which one is which" : f.bank ? `${EDU_BANK_INFO[f.bank].icon} ${EDU_BANK_INFO[f.bank].what}` : "one Excel function — its arguments and what it does";
  const then = !gq ? "" : gq.set ? `, then one ${eduSetIcon(gq.set)} ${EDU_SET_INFO[gq.set].name} question` : ", then one 💡 general question";
  const pct = Math.round((eduOn() ? eduShare() : 0) * 100);
  const worth = m.train
    ? `Your share right goes into ${EVENTS[m.event].skill.icon} ${EVENTS[m.event].skill.name} and its course.${eduTrainCount(m.event) > 1 ? ` This is part 1 of ${eduTrainCount(m.event)}.` : ""}`
    : pct ? `Your answers count for <b>${pct}%</b> of this match.` : "🎓 Practice: your answers don't affect the match.";
  openModal(`
    <div class="edu-quiz edu-leadin">
      <div class="edu-head"><span>📘 ${m.train ? "Training check" : `Knowledge check${who ? ` · vs ${escapeHtml(who)}` : ""}`}</span></div>
      <p class="edu-leadin-what">Questions on ${what}${then}.</p>
      <p class="modal-sub">${worth} Once started, it has to be finished.</p>
      <button class="primary-btn" id="eduStart">Start ▶</button>
    </div>`, { ownClose: true, onDismiss: () => openEduQuiz(m, onDone) });
  $("eduStart").addEventListener("click", () => {
    cur.started = true;
    cur.startedAt = Date.now();
    saveState();
    openEduQuiz(m, onDone);
  });
}
// The settings (the name screen and Games): questions on or off, the
// 📚 Completionist set, and Knowledge's share of match performance.
function eduModeChoiceHtml({ intro = false } = {}) {
  const on = eduOn(), pct = Math.round(eduShare() * 100);
  const sw = (id, checked, label) => `<label class="staff-auto edu-switch"><input type="checkbox" id="${id}" ${checked ? "checked" : ""} /><span class="staff-auto-switch"></span><span>${label}</span></label>`;
  return `<div class="edu-mode-choice">
      ${intro ? `<div class="callout-label">📘 Knowledge mode — a quick Excel question set before every match</div>` : ""}
      ${sw("eduOnSw", on, "📘 Questions before every match")}
      <div class="edu-mode-more" id="eduMore" ${on ? "" : "hidden"}>
        ${sw("eduCompSw", eduCompletionist(), `📚 Completionist <span class="kv-dim">— all ${EDU_LIST.length} of Excel's functions, not just the ${EDU_CORE.length} for esports</span>`)}
        <div class="edu-share">
          <div class="kv-row"><span>⚖️ How much your answers count in matches</span><b id="eduShareVal">${pct}%</b></div>
          <input type="range" id="eduShare" min="0" max="${Math.round(EDU.maxShare * 100)}" step="5" value="${pct}" aria-label="How much your answers count in matches" />
          <div class="edu-share-ends kv-dim"><span>0% 🎓 Practice</span><span>${Math.round(EDU.maxShare * 100)}% 🧠 Excel expert</span></div>
          <div class="kv-dim" id="eduShareNote">${eduShareNote(pct)}</div>
        </div>
      </div>
      ${intro ? `<p class="modal-sub">You can change these any time in ☰ → ⚙️ Settings → 📘 Knowledge mode.</p>` : ""}
    </div>`;
}
// What the slider's value means, with the league's bar to beat (rivals
// answer too: get more right than they do and a higher share helps you).
function eduShareNote(pct) {
  if (!pct) return "🎓 Practice: questions are still asked and mastered, but your answers don't affect your matches.";
  const tier = state.leagueTier, bar = Math.round(EDU_RIVAL_ACC[tier] * 100);
  const who = pct >= 60 ? " Best if you know Excel well." : pct === Math.round(EDU.defaultShare * 100) ? " (The default.)" : "";
  return `Your answers decide ${pct}% of each match (Skill, Health, Calm and Rest the other ${100 - pct}%). ${lg(tier)}'s rivals get about ${bar}% right: beat that and turning this up helps you; fall short and it costs you.${who}`;
}
function eduModeChoiceWire() {
  const on = $("eduOnSw"), more = $("eduMore"), r = $("eduShare");
  if (!on) return;
  on.addEventListener("change", () => (more.hidden = !on.checked));
  r.addEventListener("input", () => {
    $("eduShareVal").textContent = `${r.value}%`;
    $("eduShareNote").textContent = eduShareNote(Number(r.value));
  });
}
function eduModeChoiceSave() {
  if (!$("eduOnSw")) return;
  state.edu.on = $("eduOnSw").checked;
  state.edu.set = $("eduCompSw").checked ? "completionist" : "esports";
  state.edu.share = clamp(Number($("eduShare").value) / 100, 0, EDU.maxShare);
}
// Changing the setting (per game, any time).
function openEduModeInfo({ back = openGames } = {}) {
  openModal(`
    ${stickyHeadHtml("📘 Knowledge mode")}
    <p class="modal-sub">Before every match there's a <b>Knowledge check</b> on one real Excel function: how many mandatory and optional arguments it has, each argument in order, and what it does — then one 💡 <b>general question</b> (shortcuts, PivotTables, formats…). The slider sets how much your answers count in the match (3/4 the function questions, 1/4 the general one) — from 0%, practice only, to 80% for Excel experts. Questions follow the week's focus skills and get harder as you climb.</p>
    ${eduModeChoiceHtml()}
    <p class="modal-sub">What you've mastered is kept whatever you switch to. Completionist extras don't count towards Completion — mastering everything earns a 📚 trophy instead.</p>
    <button class="primary-btn" id="eduSwitch">Save</button>`, { ownClose: true });
  eduModeChoiceWire();
  $("eduSwitch").addEventListener("click", () => {
    eduModeChoiceSave();
    saveState();
    closeModal();
    renderAll();
    back();
  });
}
// Career: how you're doing, while it's on.
function eduCareerHtml() {
  if (!eduOn()) return "";
  const avail = eduAvailable();
  const e = state.edu;
  const extras = eduCompletionist() ? eduExtrasAvailable() : null;
  return `<div class="modal-section">
      <h3>📘 Knowledge mode · ${eduModeLabel()}</h3>
      <div class="kv-row"><span>🏅 Formulas mastered</span><span>${eduMasteredCount(avail)} of ${avail.length}</span></div>
      ${extras ? `<div class="kv-row"><span>📚 Extras mastered</span><span>${eduMasteredCount(extras)} of ${extras.length}</span></div>` : ""}
      <div class="kv-row"><span>💡 General knowledge mastered</span><span>${eduGenMasteredCount(eduGenAvailable())} of ${eduGenAvailable().length}</span></div>
      ${eduPlayedBanks().map((id) => { const list = eduBankList(id); return `<div class="kv-row"><span>${EDU_BANK_INFO[id].icon} ${EDU_BANK_INFO[id].name} mastered</span><span>${eduMasteredCount(list)} of ${list.length}</span></div>`; }).join("")}
      ${eduMergedSets().map((id) => `<div class="kv-row"><span>${eduSetIcon(id)} ${EDU_SET_INFO[id].name} mastered</span><span>${eduGenMasteredCount(EDU_SETS[id])} of ${EDU_SETS[id].length}</span></div>`).join("")}
      <div class="kv-row"><span>✅ Answers right</span><span>${e.asked ? `${Math.round((100 * e.correct) / e.asked)}% of ${e.asked}` : "none yet"}</span></div>
      <p class="modal-sub">Mastered = every question right in one go. ${avail.length} is every esports-set function up to ${lg(state.peakLeagueTier)}; more join as you climb.</p>
    </div>`;
}
// The performance a check's worth is measured against: an invitational's
// game plays on its own skill, as the match will.
function eduBreakdownFor(m) {
  if (!m.event || !EVENTS[m.event]) return performanceBreakdown();
  return withExhibition(m.event, performanceBreakdown);
}
// "29 of 224 formulas mastered" — the same count as Career, for whatever
// a check just mastered.
function eduFnProgress(f) {
  if (!f) {
    const list = EDU_SETS.phone;
    return `${eduGenMasteredCount(list)} of ${list.length} ${EDU_SET_INFO.phone.name} mastered`;
  }
  if (f.bank) {
    const list = eduBankList(f.bank);
    return `${eduMasteredCount(list)} of ${list.length} ${EDU_BANK_INFO[f.bank].name} mastered`;
  }
  const list = f.extra ? eduExtrasAvailable() : eduAvailable();
  return list.includes(f) ? `${eduMasteredCount(list)} of ${list.length} ${f.extra ? "extras" : "formulas"} mastered` : "";
}
function eduGenProgress(q) {
  const list = q.set ? EDU_SETS[q.set] : eduGenAvailable();
  return `${eduGenMasteredCount(list)} of ${list.length} ${q.set ? EDU_SET_INFO[q.set].name : "general knowledge"} mastered`;
}
const eduProgressHtml = (text) => (text ? `<div class="edu-progress">${text}</div>` : "");
function eduReview(m, cur, f, onDone) {
  const qs = cur.qs, picks = cur.picks;
  // A practice check counts for mastery, never for a match.
  const matchQuiz = state.edu.quiz;
  const res = eduFinishQuiz(cur);
  if (m.practice || m.train) state.edu.quiz = matchQuiz;
  if (m.practice) state.edu.practiceDay = state.day;
  // A training check's function: add it to the check's running score.
  const t = m.train && state.edu.train;
  if (t && t.key === m.trainKey && t.i === m.trainIdx) {
    t.right += res.right;
    t.total += res.total;
    t.i += 1;
    t.fns = [...(t.fns || []), ...(cur.fn ? [cur.fn] : qs.filter((q) => q.k === "ph").map((q) => q.gid))];
  }
  saveState();
  const b = eduBreakdownFor(m);
  const W = b.weights;
  const neutral = eduNeutral(b.raw.skillComponent, b.raw.phys, b.raw.composure, b.raw.rest);
  const value = eduValue(res.acc, neutral);
  const edge = (value - neutral) * (W.quiz || 0);
  const gi = qs.findIndex((q) => q.k === "gen");
  const genEdge = res.gen == null ? 0 : (eduGenValue(res.gen, neutral) - neutral) * (W.gen || 0);
  // At a 0% share the check counts for nothing in the match: no lines for it.
  const counts = !m.practice && !m.train && W.quiz;
  const genLine = gi < 0 ? "" : eduQaRowHtml(`${res.gen ? "✅" : "❌"} ${qs[gi].set ? eduSetIcon(qs[gi].set) : "💡"} ${escapeHtml(qs[gi].t)}`, qs[gi].a, res.gen ? null : picks[gi], "");
  const line = (q, i) => {
    const ok = picks[i] === q.a;
    const label = q.k === "gen" ? "💡 General" : q.k === "ph" ? `📱 ${escapeHtml(q.t)}` : q.k === "gw" ? escapeHtml(q.t) : q.k === "gp" ? "Do" : q.k === "ga" ? "Take" : q.k === "cat" ? "Category" : q.k === "src" ? "Add-in" : q.k === "code" ? "Code" : q.k === "task" ? "Command" : q.k === "group" ? "Group" : q.k === "mand" ? "Mandatory" : q.k === "opt" ? "Optional" : q.k === "desc" ? "Does" : `Argument ${q.i + 1}`;
    // An Excel on mobile question right is mastered: it can be a favourite.
    const star = q.k === "ph" && ok ? ` ${knowledgeFavBtn([`g:${q.gid}`], "")}` : "";
    return `<div class="kv-row edu-line"><span>${ok ? "✅" : "❌"} ${label}</span><span class="${q.k === "arg" ? "edu-mono" : ""}">${escapeHtml(q.a)}${ok ? "" : ` <span class="kv-dim">(you: ${escapeHtml(picks[i])})</span>`}${star}</span></div>`;
  };
  openModal(`
    <div class="edu-quiz">
      <div class="edu-head"><span>${f ? `${f.grp ? "⚡" : "📘"} ${escapeHtml(f.name)}` : "📱 Excel on mobile"}</span><span>${res.right} / ${res.total}</span></div>
      ${f ? `<div class="edu-syntax edu-full">${eduSyntaxHtml(f, picks, qs)}</div>
      <p class="edu-desc">${escapeHtml(f.desc)}${f.grp ? `. <span class="kv-dim">Takes: ${escapeHtml(f.takes)}</span>` : ""}</p>` : qs.map((q, i) => (q.k === "ph" ? eduQaRowHtml(`${picks[i] === q.a ? "✅" : "❌"} 📱 ${escapeHtml(q.t)}`, q.a, picks[i] === q.a ? null : picks[i], picks[i] === q.a ? knowledgeFavBtn([`g:${q.gid}`], "") : "") : "")).join("")}
      ${res.newly ? `<div class="callout edu-mastered">🏅 Mastered! ${f ? `${escapeHtml(f.name)} won't` : "Questions you've got right won't"} come up again until you've mastered the rest.${eduProgressHtml(eduFnProgress(f))}${f ? `<div class="edu-fav-row">${knowledgeFavBtn(knowledgeKeysFor(f), f.grp ? "Favourite all of them" : "Favourite")} <span class="kv-dim">in ☰ → 📘 Knowledge</span></div>` : ""}</div>` : ""}
      ${genLine}
      ${gi >= 0 && res.genNewly ? `<div class="callout edu-mastered">🏅 Mastered! This question won't come up again until you've mastered the rest.${eduProgressHtml(eduGenProgress(qs[gi]))}<div class="edu-fav-row">${knowledgeFavBtn([`g:${qs[gi].gid}`])} <span class="kv-dim">in ☰ → 📘 Knowledge</span></div></div>` : ""}
      ${f ? `<details class="match-more"><summary>Every answer</summary>${qs.map(line).join("")}</details>` : ""}
      ${!counts ? "" : `<div class="kv-row"><span>📘 Knowledge check for this match</span><span>${fmt(value)}/100 <span class="kv-dim">(${edge >= 0 ? "+" : "−"}${fmt1(Math.abs(edge))} performance vs guessing)</span></span></div>`}
      ${!counts || gi < 0 ? "" : `<div class="kv-row"><span>${qs[gi].set ? `${eduSetIcon(qs[gi].set)} ${EDU_SET_INFO[qs[gi].set].name}` : "💡 General question"}</span><span>${res.gen ? "right" : "wrong"} <span class="kv-dim">(${genEdge >= 0 ? "+" : "−"}${fmt1(Math.abs(genEdge))} performance vs guessing)</span></span></div>`}
      <button class="primary-btn" id="eduPlay">${m.train ? (m.trainIdx + 1 < eduTrainCount(m.event) ? (f ? (f.grp ? "Next group ▶" : "Next function ▶") : "Next question ▶") : "See what it's worth ▶") : !m.practice && m.info.daysUntil <= 1 ? "Play the match ▶" : "Carry on ▶"}</button>
    </div>`, {
    ownClose: true,
    // Closing it any way carries on to the match.
    onDismiss: () => {
      renderAll();
      if (onDone) onDone();
    },
  });
  $("eduPlay").addEventListener("click", closeModal);
  wireKnowledgeFavBtns($("modalBody"));
}

/* ---------------------------------------------------------------------- */
/* 🆕 New Features: a pro's weekly study                                   */
/* ---------------------------------------------------------------------- */
// Excel features still in preview (edu-new.js), asked 3 at a time at the
// start of each pro week: each right answer takes an hour a day off that
// week's Pro Duties. When those are all mastered, your unmastered general
// questions fill in; repeats only once everything's mastered.
const EDU_NEW_RAW = typeof EDU_NEW === "undefined" ? { asOf: "", features: [] } : EDU_NEW;
const newQ = (f) => ([id, skill, titan, tier, topic, text, a, ...wrong]) => ({ id, skill, titan, tier, topic, text, a, wrong, feature: f.id, featureName: f.name, ev: f.ev || null, isNew: true });
// A feature tagged with an invitational (Power Query, OA Robot…) is only
// asked once you've met it — in this career or one you kept 📘 Knowledge from.
function eduNewOpen(list) {
  return list.filter((q) => !q.ev || evKnown(q.ev));
}
// Still in preview: the 🆕 study's own questions.
const EDU_NEW_QS = EDU_NEW_RAW.features.filter((f) => f.status === "beta").flatMap((f) => f.qs.map(newQ(f)));
// In everyone's Excel now: they join the general questions.
const EDU_NEW_GA = EDU_NEW_RAW.features.filter((f) => f.status === "ga").flatMap((f) => f.qs.map(newQ(f)).map((q) => ({ ...q, isNew: false })));
// Removed from Excel: its questions, mastery and favourites go (on load).
// (Runs while a save loads: reads edu-new.js itself, not the consts above.)
function eduNewRemovals(s) {
  if (!s.edu || typeof EDU_NEW === "undefined") return;
  const gen = s.edu.gen || {}, favs = s.edu.favs || {}, noted = (s.edu.removedNoted = s.edu.removedNoted || []);
  (EDU_NEW.dropped || []).forEach((id) => {
    delete gen[id];
    delete favs[`g:${id}`];
  });
  // A CompBot Insider command now in the standard CompBot: answered right
  // both ways round as a New Feature, it's mastered as an OA Robot command.
  (EDU_NEW.promoted || []).forEach(([ids, key]) => {
    const fns = (s.edu.fns = s.edu.fns || {});
    if (ids.every((id) => gen[id] && gen[id].mastered) && !(fns[key] && fns[key].mastered)) fns[key] = { ...(fns[key] || {}), seen: 1, right: 1, mastered: true, last: 0 };
    ids.forEach((id) => {
      if (favs[`g:${id}`]) favs[`f:${key}`] = true;
      delete gen[id];
      delete favs[`g:${id}`];
    });
  });
  EDU_NEW.features.filter((f) => f.status === "removed").forEach((f) => {
    let n = 0;
    f.qs.forEach(([id]) => {
      if (gen[id]) n++;
      delete gen[id];
      delete favs[`g:${id}`];
    });
    if (!noted.includes(f.id)) {
      noted.push(f.id);
      if (n && Array.isArray(s.logEntries)) s.logEntries.push({ html: `🧪 Removed from Excel: <b>${escapeHtml(f.name)}</b> — its ${f.qs.length} 🆕 New Features questions are gone, and so are the ${n} you'd seen.`, cls: "event-season" });
    }
  });
}
function proStudyPick() {
  const rec = state.edu.gen || {};
  const open = (list) => list.filter((g) => !(rec[g.id] && rec[g.id].mastered));
  const gens = [...EDU_GEN, ...eduNewOpen(EDU_NEW_GA), ...eduMergedSets().flatMap((id) => EDU_SETS[id])];
  const news = eduNewOpen(EDU_NEW_QS);
  const pools = [news, gens.filter((g) => g.tier >= state.leagueTier), gens];
  const picked = [];
  for (let n = 0; n < BAL.proStudyQs; n++) {
    const free = (list) => list.filter((g) => !picked.includes(g));
    let pool = pools.map((p) => open(free(p))).find((p) => p.length);
    // Everything mastered: the longest-ago, the new ones first.
    if (!pool) pool = free(news).length ? free(news) : free(gens);
    const g = eduPickQuestion(pool);
    if (g) picked.push(g);
  }
  return picked.map((g) => {
    const q = g.alt && Math.random() < 0.5 ? g.alt : g;
    return { gid: g.id, isNew: !!g.isNew, t: q.text, a: q.a, o: eduShuffle([q.a, ...q.wrong]) };
  });
}
// Opens (or picks up) this week's study; back to the plan afterwards.
function openProStudy(onDone = null) {
  const key = proWeekKey();
  let cur = state.proStudy;
  if (!cur || cur.key !== key) cur = state.proStudy = { key, qs: proStudyPick(), i: 0, picks: [], started: false };
  saveState();
  const reopen = () => openProStudy(onDone);
  const head = `<div class="edu-head"><span>🆕 New Features · Pro study</span><span class="edu-qn">${cur.started ? `Q${Math.min(cur.i + 1, cur.qs.length)} of ${cur.qs.length}` : ""}</span></div>`;
  if (!cur.started) {
    const max = BAL.proDutyHoursMax;
    openModal(`
      <div class="edu-quiz edu-leadin">
        ${head}
        <p class="edu-leadin-what">A new week of Pro Duties: <b>${cur.qs.length} questions</b> on 🆕 new Excel features${eduNewOpen(EDU_NEW_QS).length ? "" : " and Excel know-how"}.</p>
        <p class="modal-sub">Each one right takes <b>1h a day</b> off this week's Pro Duties: ${max}h with none right, ${max - cur.qs.length}h with all ${cur.qs.length}. Once started, it has to be finished.</p>
        <button class="primary-btn" id="proStart">Start ▶</button>
      </div>`, { ownClose: true, onDismiss: reopen });
    $("proStart").addEventListener("click", () => {
      cur.started = true;
      cur.startedAt = Date.now();
      saveState();
      reopen();
    });
    return;
  }
  if (cur.i >= cur.qs.length) return proStudyReview(cur, onDone);
  const q = cur.qs[cur.i];
  const guardUntil = cur.startedAt && Date.now() - cur.startedAt < 600 ? cur.startedAt + 600 : 0;
  openModal(`
    <div class="edu-quiz">
      ${head}
      <div class="edu-prompt">${q.isNew ? "🆕 <b>New feature</b> <span class=\"know-beta\">🧪 Insider beta</span>" : "💡 <b>General knowledge</b>"}<div class="edu-gen">${escapeHtml(q.t)}</div></div>
      <div class="edu-options">${q.o.map((o, i) => `<button class="edu-opt" data-pro-opt="${i}">${escapeHtml(o)}</button>`).join("")}</div>
      <div class="edu-feedback" id="proFeedback"></div>
      <button class="primary-btn" id="proNext" hidden>Next ▶</button>
    </div>`, { ownClose: true, onDismiss: reopen });
  const buttons = [...document.querySelectorAll("[data-pro-opt]")];
  const showAnswer = (pick) => {
    buttons.forEach((x) => {
      x.disabled = true;
      const o = q.o[Number(x.dataset.proOpt)];
      if (o === q.a) x.classList.add("edu-correct");
      else if (o === pick) x.classList.add("edu-incorrect");
    });
    $("proFeedback").innerHTML = pick === q.a ? "✅ Right! −1h a day" : `❌ It's <b>${escapeHtml(q.a)}</b>.`;
    const next = $("proNext");
    next.hidden = false;
    next.textContent = cur.i + 1 >= cur.qs.length ? "See this week's hours ▶" : "Next ▶";
  };
  if (cur.picks.length > cur.i) showAnswer(cur.picks[cur.i]);
  buttons.forEach((b) => b.addEventListener("click", () => {
    if (cur.picks.length > cur.i || Date.now() < guardUntil) return;
    const pick = q.o[Number(b.dataset.proOpt)];
    cur.picks.push(pick);
    showAnswer(pick);
    saveState();
  }));
  $("proNext").addEventListener("click", () => {
    cur.i += 1;
    reopen();
  });
}
function proStudyReview(cur, onDone) {
  // Recorded once: the week's hours, mastery, and the plan's Pro Duties.
  if (!cur.recorded) {
    cur.right = cur.qs.filter((q, i) => cur.picks[i] === q.a).length;
    cur.newly = cur.qs.map((q, i) => eduGenMark(q.gid, cur.picks[i] === q.a));
    const before = proDutyHours();
    state.proWeek = { key: cur.key, right: cur.right };
    const a = state.allocation, req = proDutyHours();
    if ((a.work || 0) < req || a.work === before) a.work = req;
    cur.recorded = true;
    logEvent(`🆕 Pro study: ${cur.right} of ${cur.qs.length} right — Pro Duties are ${req}h a day this week.`, cur.right ? "event-good" : "");
    saveState();
  }
  const req = proDutyHours();
  const rows = cur.qs.map((q, i) => {
    const ok = cur.picks[i] === q.a;
    return eduQaRowHtml(`${ok ? "✅" : "❌"} ${q.isNew ? "🆕" : "💡"} ${escapeHtml(q.t)}`, q.a, ok ? null : cur.picks[i], cur.newly[i] ? knowledgeFavBtn([`g:${q.gid}`], "") : "");
  }).join("");
  const mastered = cur.newly.filter(Boolean).length;
  openModal(`
    <div class="edu-quiz">
      <div class="edu-head"><span>🆕 New Features · Pro study</span><span>${cur.right} / ${cur.qs.length}</span></div>
      <div class="callout pro-week">🏆 Pro Duties this week: <b>${req}h a day</b> (${cur.right} of ${cur.qs.length} right). Hours above that go to your technique queue.</div>
      ${rows}
      ${mastered ? `<div class="callout edu-mastered">🏅 ${mastered === 1 ? "One question" : `${mastered} questions`} mastered — tap ☆ to keep ${mastered === 1 ? "it" : "them"} in ☰ → 📘 Knowledge.</div>` : ""}
      ${EDU_NEW_RAW.asOf ? `<p class="modal-sub">🧪 New features as of ${escapeHtml(EDU_NEW_RAW.asOf)}, while they're in preview — if one is removed from Excel, its questions go too.</p>` : ""}
      <button class="primary-btn" id="proDone">Back to your plan ▶</button>
    </div>`, {
    ownClose: true,
    onDismiss: () => {
      state.proStudy = null;
      saveState();
      renderAll();
      if (onDone) onDone();
    },
  });
  wireKnowledgeFavBtns($("modalBody"));
  $("proDone").addEventListener("click", closeModal);
}

/* ---------------------------------------------------------------------- */
/* Feedback: report a bug or suggest something                            */
/* ---------------------------------------------------------------------- */
// Reports go to the developer's private log (api/feedback.js files each one
// as a GitHub issue). No accounts: this device remembers which report
// numbers are yours, for 📬 My reports. Offline — or if the log can't be
// reached — a report waits in an outbox and sends itself later.
const FEEDBACK_API = /(^|\.)vercel\.app$/.test(location.hostname) ? "/api/feedback" : "https://cellog.vercel.app/api/feedback";
const FEEDBACK_KEYS = { reports: "cellog_reports", outbox: "cellog_outbox", email: "cellog_feedback_email" };
const FEEDBACK_STATUS = {
  sending: "📤 Waiting to send",
  open: "🟡 Received",
  progress: "🔧 Being worked on",
  fixed: "✅ Fixed",
  wontdo: "⚪ Not planned",
  closed: "✔️ Closed",
  unknown: "🟡 Received",
};
function feedbackLoad(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v == null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}
function feedbackStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}
// What the developer needs to reproduce it, sent with every report.
function feedbackContext() {
  const standalone = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches;
  return {
    Version: `v${APP_VERSION}`,
    Game: gameLengthInfo(state.gameLength).name,
    Where: `Year ${state.year} · ${phaseLabelText()} · Day ${state.day}`,
    Cash: fmtMoney(state.cash),
    Job: state.employment.status,
    Site: `${location.host}${standalone ? " (Home Screen app)" : ""}`,
    Screen: `${window.innerWidth}×${window.innerHeight}`,
    Device: navigator.userAgent,
  };
}
function feedbackLog() {
  const div = document.createElement("div");
  return state.logEntries.slice(-20).map((e) => {
    div.innerHTML = e.html || "";
    return div.textContent;
  });
}
// One try at sending. "sent" (with its number), "rejected" (the log said
// no — say why, don't retry) or "failed" (offline / unreachable — keep it).
async function feedbackSend(report) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl && setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(FEEDBACK_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report), signal: ctrl && ctrl.signal });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { result: "sent", number: data.number, key: data.key };
    if (res.status === 400) return { result: "rejected", error: data.error || "That report couldn't be sent." };
    return { result: "failed", error: data.error };
  } catch (e) {
    return { result: "failed" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
// A report's reference: lets the log spot a resend of one it already has.
const feedbackRid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
function feedbackRemember(report, number, key) {
  const reports = feedbackLoad(FEEDBACK_KEYS.reports, []);
  reports.unshift({ n: number || null, key: key || null, type: report.type, title: report.text.split("\n")[0].slice(0, 80), at: report.at, status: "open", note: "" });
  feedbackStore(FEEDBACK_KEYS.reports, reports.slice(0, 50));
}
// Into the outbox — without the save if there isn't room for it.
function feedbackQueue(report) {
  const box = feedbackLoad(FEEDBACK_KEYS.outbox, []);
  if (!feedbackStore(FEEDBACK_KEYS.outbox, box.concat([report]))) feedbackStore(FEEDBACK_KEYS.outbox, box.concat([{ ...report, save: "" }]));
}
let feedbackFlushing = false;
async function flushFeedbackOutbox() {
  if (feedbackFlushing) return;
  let box = feedbackLoad(FEEDBACK_KEYS.outbox, []);
  if (!box.length || (navigator.onLine === false)) return;
  feedbackFlushing = true;
  // Reports queued before references existed get one now, kept with them.
  if (box.some((r) => !r.rid)) {
    box = box.map((r) => (r.rid ? r : { ...r, rid: feedbackRid() }));
    feedbackStore(FEEDBACK_KEYS.outbox, box);
  }
  const done = new Set();
  let sent = 0;
  for (const report of box) {
    const r = await feedbackSend(report);
    if (r.result === "sent") {
      feedbackRemember(report, r.number, r.key);
      sent++;
    }
    if (r.result === "failed") break; // still offline: the rest wait too
    done.add(report.rid);
  }
  // Re-read it: a report queued while these were sending stays queued.
  feedbackStore(FEEDBACK_KEYS.outbox, feedbackLoad(FEEDBACK_KEYS.outbox, []).filter((r) => !done.has(r.rid)));
  feedbackFlushing = false;
  if (sent) appendLog(`📬 ${sent === 1 ? "Your waiting report was" : `${sent} waiting reports were`} sent — thanks! Follow ${sent === 1 ? "it" : "them"} in ☰ → ❓ Help → 🐞 Report a bug or suggestion.`, "event-good");
}
// Fresh status for the reports this device sent (quietly keeps the old one
// if the log can't be reached).
async function refreshFeedbackStatus() {
  const reports = feedbackLoad(FEEDBACK_KEYS.reports, []);
  const ids = reports.filter((r) => r.n).map((r) => (r.key ? `${r.n}:${r.key}` : r.n));
  if (!ids.length) return false;
  try {
    const res = await fetch(`${FEEDBACK_API}?ids=${ids.join(",")}`);
    if (!res.ok) return false;
    const { reports: fresh = [] } = await res.json();
    const byN = Object.fromEntries(fresh.map((x) => [x.n, x]));
    reports.forEach((r) => {
      const f = byN[r.n];
      // (A note only comes back with the report's key: keep any had before.)
      if (f && f.status !== "unknown") Object.assign(r, { status: f.status }, "note" in f ? { note: f.note || "" } : {});
    });
    feedbackStore(FEEDBACK_KEYS.reports, reports);
    return true;
  } catch (e) {
    return false;
  }
}
function feedbackReportsHtml() {
  const waiting = feedbackLoad(FEEDBACK_KEYS.outbox, []).map((r) => ({ n: null, type: r.type, title: r.text.split("\n")[0].slice(0, 80), at: r.at, status: "sending" }));
  const all = waiting.concat(feedbackLoad(FEEDBACK_KEYS.reports, []));
  if (!all.length) return `<p class="save-transfer-note">Nothing sent from this device yet.</p>`;
  return all
    .map(
      (r) => `<div class="feedback-report">
        <div class="feedback-report-top"><span>${r.type === "suggestion" ? "💡" : "🐞"} ${escapeHtml(r.title)}</span><span class="feedback-report-n">${r.n ? `#${r.n}` : ""}</span></div>
        <div class="feedback-report-status">${FEEDBACK_STATUS[r.status] || FEEDBACK_STATUS.open} · ${new Date(r.at).toLocaleDateString()}</div>
        ${r.note ? `<div class="feedback-report-note">📣 ${escapeHtml(r.note)}</div>` : ""}
      </div>`
    )
    .join("");
}
function openFeedback(type = "bug") {
  const email = feedbackLoad(FEEDBACK_KEYS.email, "");
  const html = `
    <h2>🐞 Report a bug or suggestion</h2>
    <div class="league-tabs feedback-type">
      <button class="league-tab ${type === "bug" ? "active" : ""}" data-fb-type="bug">🐞 Bug</button>
      <button class="league-tab ${type === "suggestion" ? "active" : ""}" data-fb-type="suggestion">💡 Suggestion</button>
    </div>
    <p class="save-transfer-note">${type === "bug" ? "What happened, and what did you expect? The more detail, the easier it is to fix." : "What would make CELLOG better?"}</p>
    <textarea id="fbText" class="name-input feedback-text" rows="5" maxlength="4000" placeholder="${type === "bug" ? "e.g. I joined training camp but the sliders didn't hide" : "e.g. A button to repeat last week's plan"}"></textarea>
    <input id="fbEmail" class="name-input" type="email" inputmode="email" autocomplete="email" maxlength="200" placeholder="Your email (optional — only so I can reply)" value="${escapeHtml(email)}" />
    <label class="feedback-check"><input type="checkbox" id="fbSave" /> 💾 Attach my save (lets me load your exact game)</label>
    <div class="feedback-trap" aria-hidden="true"><input id="fbWebsite" tabindex="-1" autocomplete="off" /></div>
    <button class="primary-btn" id="fbSend">Send ${type === "bug" ? "bug report" : "suggestion"}</button>
    <div class="save-transfer-status" id="fbStatus"></div>
    <p class="save-transfer-note feedback-privacy">No account needed. Reports go privately to the developer. Sent with it: the game version, your league and season, your device, and your last 20 log lines.</p>
    <div class="modal-section">
      <h3>📬 My reports</h3>
      <div id="fbReports">${feedbackReportsHtml()}</div>
    </div>`;
  openModal(html);
  document.querySelectorAll("[data-fb-type]").forEach((b) => b.addEventListener("click", () => {
    const text = $("fbText").value;
    openFeedback(b.dataset.fbType);
    $("fbText").value = text;
  }));
  $("fbSend").addEventListener("click", async () => {
    const status = $("fbStatus");
    const text = $("fbText").value.trim();
    const mail = $("fbEmail").value.trim();
    status.classList.remove("bad");
    if (text.length < 5) {
      status.classList.add("bad");
      status.textContent = "Please say a little more first.";
      return;
    }
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
      status.classList.add("bad");
      status.textContent = "That email doesn't look right — or leave it empty.";
      return;
    }
    feedbackStore(FEEDBACK_KEYS.email, mail);
    $("fbSend").disabled = true;
    status.textContent = "Sending…";
    const report = { type, text, email: mail, website: $("fbWebsite").value, context: feedbackContext(), log: feedbackLog(), at: Date.now(), rid: feedbackRid() };
    if ($("fbSave").checked) report.save = await encodeSaveCode();
    const r = navigator.onLine === false ? { result: "failed" } : await feedbackSend(report);
    if (r.result === "rejected") {
      $("fbSend").disabled = false;
      status.classList.add("bad");
      status.textContent = r.error;
      return;
    }
    if (r.result === "sent") feedbackRemember(report, r.number, r.key);
    else feedbackQueue(report);
    $("fbText").value = "";
    status.textContent = r.result === "sent" ? (r.number ? `✅ Sent — thank you! It's report #${r.number}; follow it below.` : "✅ Sent — thank you!") : "📤 Saved on this device — it'll send by itself next time you're online.";
    $("fbReports").innerHTML = feedbackReportsHtml();
    $("fbSend").disabled = false;
  });
  // Pick up any status changes (and send anything waiting) while it's open.
  flushFeedbackOutbox().then(refreshFeedbackStatus).then((changed) => {
    if (changed && $("fbReports")) $("fbReports").innerHTML = feedbackReportsHtml();
  });
}

function init() {
  applyScreenFit();
  window.addEventListener("resize", applyScreenFit);
  if (!state.phaseStart) state.phaseStart = phaseSnapshot();
  // Reports written offline go out as soon as there's a connection.
  window.addEventListener("online", flushFeedbackOutbox);
  setTimeout(flushFeedbackOutbox, 3000);
  wireInputs();
  renderAll();
  // iOS can close a Home Screen app in the background without warning:
  // save whenever it's hidden, so a plan set up since the last End Day
  // (sliders, a choice made from the plan) isn't lost.
  // (Only once a game has begun: a new player still choosing their game
  // must see the game picker again next time, not a half-made save.)
  const saveIfStarted = () => {
    if (!STORAGE_OK || !state || !state.playerName) return;
    try {
      const key = slotKey(state.gameLength), stored = localStorage.getItem(key);
      if (lastWritten.key !== key || stored !== lastWritten.str) return; // saved elsewhere since
      if (JSON.stringify(state) !== stored) saveState();
    } catch (e) {
      // storage unavailable: nothing to do
    }
  };
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && saveIfStarted());
  window.addEventListener("pagehide", saveIfStarted);

  if (needsGamePick) {
    openGames({ first: true });
  } else {
    resumeGameScreens();
  }

  if ("serviceWorker" in navigator) {
    // updateViaCache: "none" stops the browser from serving a cached copy
    // of sw.js itself when checking for updates; reg.update() forces that
    // check immediately on every load instead of waiting on the browser's
    // own (much lazier) update heuristic.
    navigator.serviceWorker
      .register("sw.js", { updateViaCache: "none" })
      .then((reg) => {
        reg.update();
        // A Home Screen app is often just resumed, not relaunched, so the
        // launch-time check above can be days old. Check again whenever the
        // app comes back to the foreground (at most every 10 minutes); a new
        // version then takes over and reloads via controllerchange below.
        let lastCheck = Date.now();
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState !== "visible" || Date.now() - lastCheck < 10 * 60 * 1000) return;
          lastCheck = Date.now();
          reg.update().catch(() => {});
        });
      })
      .catch(() => {});
    // If a newer service worker takes over (a fresh deploy was installed),
    // reload once so the page's own HTML/JS is the new version too, instead
    // of new cached assets running against this tab's already-loaded code.
    // Only when one was already in control: on a very first visit (e.g. a
    // fresh Home Screen install) clients.claim() also fires controllerchange,
    // and reloading then wiped the name prompt mid-entry and could leave the
    // page blank on iOS.
    const hadController = !!navigator.serviceWorker.controller;
    let refreshedForUpdate = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || refreshedForUpdate) return;
      refreshedForUpdate = true;
      reloadWhenIdle();
    });
  }
}

// A new version reloads the page — but not while a pop-up with a text box
// is open (a half-typed report or name would be lost): it waits until it's
// closed. The game is saved first either way.
function reloadWhenIdle() {
  const typing = () => !$("modalOverlay").classList.contains("hidden") && !!$("modalBody").querySelector("textarea, input[type=text], input[type=email], input:not([type])");
  const go = () => {
    saveState();
    window.location.reload();
  };
  if (!typing()) return go();
  const wait = setInterval(() => {
    if (typing()) return;
    clearInterval(wait);
    go();
  }, 1000);
}

// Start even if the document finished parsing before this script ran
// (possible on a reload served from the service worker) — otherwise
// DOMContentLoaded has already fired and the game never starts.
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();

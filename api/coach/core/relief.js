/* Pain Relief feature: companion muscle map, candidate pre-filtering, prompt builder,
 * and strict JSON validator.
 *
 * Keeps the candidate list small (~20–40 stretches, mobility drills, decompression holds,
 * and gentle bodyweight rehab moves) so we never send the full 5,632-exercise catalog
 * to a local model like qwen-14b.
 */

export const PAIN_LEVELS = Object.freeze([
  { level: 1, label: 'Tight', tier: 'mild' },
  { level: 2, label: 'Mild', tier: 'mild' },
  { level: 3, label: 'Sore', tier: 'moderate' },
  { level: 4, label: 'Painful', tier: 'moderate' },
  { level: 5, label: 'Acute', tier: 'acute' }
]);

// Map openGym muscle slugs -> companion muscles that commonly contribute to tightness/pain.
export const COMPANION_MUSCLES = Object.freeze({
  'lower-back': ['gluteal', 'hamstring', 'hip-flexors', 'abs'],
  'upper-back': ['lats', 'trapezius', 'rear-delts', 'chest'],
  'lats': ['upper-back', 'rear-delts', 'obliques', 'chest'],
  'trapezius': ['upper-back', 'rear-delts', 'front-delts'],
  'front-delts': ['chest', 'upper-back', 'rear-delts'],
  'side-delts': ['upper-back', 'trapezius', 'rear-delts'],
  'rear-delts': ['upper-back', 'trapezius', 'chest'],
  'chest': ['front-delts', 'upper-back', 'lats'],
  'gluteal': ['lower-back', 'hamstring', 'hip-flexors', 'adductors'],
  'hamstring': ['gluteal', 'lower-back', 'calves', 'hip-flexors'],
  'quadriceps': ['hip-flexors', 'gluteal', 'hamstring', 'calves'],
  'hip-flexors': ['gluteal', 'lower-back', 'quadriceps', 'abs'],
  'adductors': ['gluteal', 'hip-flexors', 'hamstring'],
  'calves': ['hamstring', 'tibialis', 'gluteal'],
  'tibialis': ['calves', 'hamstring'],
  'abs': ['lower-back', 'hip-flexors', 'obliques'],
  'obliques': ['lower-back', 'abs', 'lats'],
  'biceps': ['forearm', 'front-delts', 'chest'],
  'triceps': ['rear-delts', 'upper-back', 'lats'],
  'forearm': ['biceps', 'triceps']
});

// Map openGym muscle slugs to catalogue `tg` (target) strings.
const SLUG_TO_TARGETS = Object.freeze({
  'lower-back': ['spine', 'lower back', 'erector spinae'],
  'upper-back': ['upper back', 'lats'],
  'lats': ['lats', 'upper back'],
  'trapezius': ['traps', 'upper back'],
  'front-delts': ['front delts', 'delts', 'shoulders'],
  'side-delts': ['side delts', 'delts', 'shoulders'],
  'rear-delts': ['rear delts', 'delts', 'shoulders'],
  'chest': ['pectorals', 'chest'],
  'gluteal': ['glutes'],
  'hamstring': ['hamstrings'],
  'quadriceps': ['quads'],
  'hip-flexors': ['hip flexors', 'glutes', 'quads'],
  'adductors': ['adductors'],
  'calves': ['calves'],
  'tibialis': ['calves', 'tibialis'],
  'abs': ['abs'],
  'obliques': ['obliques', 'abs'],
  'biceps': ['biceps'],
  'triceps': ['triceps'],
  'forearm': ['forearms'],
  'serratus': ['serratus anterior']
});

const STRETCH_RE = /\b(stretch|stretching|mobility|decompression|child'?s pose|cat[\s-]cow|cobra|sphinx|dead hang|knee to chest|figure[\s-]?4|pigeon|foam roll|roll|release|breathing|diaphragm|pelvic tilt|supine twist|spinal twist|world'?s greatest|open book|thread the needle|wall angel|chin tuck|neck circle|shoulder circle|ankle circle|hip circle|90[\s/]?90|frog|happy baby|savasana|legs up|cobra)\b/i;
const GENTLE_ACTIVATE_RE = /\b(bird[\s-]?dog|glute bridge|bridge|dead bug|clamshell|plank|side plank|heel slide|wall sit|band pull[\s-]?apart|face pull|y[\s-]?raise|scapular|march|step[\s-]?touch)\b/i;
const ACUTE_SAFE_RE = /\b(breath|diaphragm|decompress|child'?s pose|knee to chest|pelvic tilt|legs up|savasana|supine|lying|cat[\s-]cow|sphinx|gentle|stretch|rest)\b/i;
const HEAVY_LOAD_RE = /\b(barbell|kettlebell|smith|sled|olympic|clean|snatch|jerk|thruster|jump|plyo|burpee|box jump|deadlift|squat|press|row|pull[\s-]?up|dip|muscle[\s-]?up|lunge)\b/i;

export function painTierFor(painLevel) {
  const n = Math.min(5, Math.max(1, Number(painLevel) || 1));
  if (n <= 2) return 'mild';
  if (n <= 4) return 'moderate';
  return 'acute';
}

export function redFlagFor(painLevel) {
  if (Number(painLevel) >= 5) {
    return 'Acute pain: stop immediately and see a physiotherapist or doctor if pain is sharp, radiating, or comes with numbness/tingling.';
  }
  return null;
}

export function expandWithCompanions(muscles) {
  const primary = Array.from(new Set((muscles || []).filter(Boolean)));
  const companions = new Set();
  for (const m of primary) {
    for (const c of (COMPANION_MUSCLES[m] || [])) {
      if (!primary.includes(c)) companions.add(c);
    }
  }
  return { primary, companions: Array.from(companions) };
}

function targetSetFor(slugs) {
  const out = new Set();
  for (const s of slugs) {
    for (const tg of (SLUG_TO_TARGETS[s] || [s.replace(/-/g, ' ')])) out.add(tg.toLowerCase());
  }
  return out;
}

/**
 * Filter the full catalogue down to ~20–40 relief candidates for the given muscles and pain level.
 */
export function filterReliefCandidates(exercises, muscles, painLevel, limit = 35) {
  const tier = painTierFor(painLevel);
  const { primary, companions } = expandWithCompanions(muscles);
  const primaryTargets = targetSetFor(primary);
  const companionTargets = targetSetFor(companions);

  const scored = [];
  for (const ex of (exercises || [])) {
    if (!ex || !ex.id || !ex.n) continue;
    const name = String(ex.n);
    const tg = String(ex.tg || '').toLowerCase();
    const eq = String(ex.eq || '').toLowerCase();
    const isBW = eq === 'body weight' || eq === 'assisted' || eq === '' || eq === 'stability ball' || eq === 'roller' || eq === 'yoga mat';
    const isStretch = STRETCH_RE.test(name);
    const isGentleActivate = GENTLE_ACTIVATE_RE.test(name);
    const isAcuteSafe = ACUTE_SAFE_RE.test(name);
    const isHeavy = HEAVY_LOAD_RE.test(name) && !isStretch;

    if (isHeavy) continue;
    if (tier === 'acute' && !isAcuteSafe) continue;
    if (tier === 'moderate' && !isStretch && !isAcuteSafe) continue;
    if (tier === 'mild' && !isStretch && !isGentleActivate && !isBW) continue;

    let score = 0;
    if (primaryTargets.has(tg)) score += 10;
    else if (companionTargets.has(tg)) score += 5;
    else continue; // must match primary or companion target

    if (isStretch) score += 8;
    if (isBW) score += 4;
    if (tier === 'mild' && isGentleActivate) score += 6;
    if (tier === 'acute' && isAcuteSafe) score += 10;

    scored.push({ ex, score });
  }

  scored.sort((a, b) => b.score - a.score || String(a.ex.n).localeCompare(String(b.ex.n)));
  return scored.slice(0, Math.max(1, Math.min(40, limit))).map(x => ({
    id: String(x.ex.id),
    n: String(x.ex.n),
    tg: String(x.ex.tg || ''),
    eq: String(x.ex.eq || 'body weight')
  }));
}

/**
 * Build the strict-JSON prompt for qwen-14b (or any OpenAI-compatible model).
 */
export function buildReliefPrompt({ muscles, painLevel, candidates, recentWorkouts = [], feedback = [] }) {
  const level = Math.min(5, Math.max(1, Number(painLevel) || 1));
  const tier = painTierFor(level);
  const tierRules = tier === 'mild'
    ? 'Pain tier 1–2 (Tight/Mild): mobility drills + stretches + light beginner activation (e.g., bird-dog, glute bridge). Keep intensity very easy.'
    : tier === 'moderate'
      ? 'Pain tier 3–4 (Sore/Painful): gentle static stretches and decompression holds ONLY. Zero loading, zero dynamic strength.'
      : 'Pain tier 5 (Acute): ultra-gentle breathing and decompression positions ONLY. Zero loading, zero aggressive stretching.';

  const recentSummary = (recentWorkouts || []).slice(0, 5).map(w => ({
    date: w.date || w.d || '',
    name: w.name || w.n || 'Workout',
    muscles: w.muscles || []
  }));

  const feedbackSummary = (feedback || []).slice(-5).map(f => ({
    muscles: f.muscles || [],
    painLevel: f.painLevel,
    outcome: f.outcome
  }));

  return {
    system: [
      'You are a cautious, evidence-based mobility and recovery coach inside openGym.',
      'Return STRICT JSON ONLY — no markdown fences, no commentary outside JSON.',
      'You may ONLY pick exercise IDs from the provided candidates list.',
      tierRules,
      'Output schema:',
      '{"exercises":[{"id":"<candidate id>","sets":1,"holdSec":30,"reps":null,"cue":"<1 short line cue>"}],"note":"<1 brief sentence>"}'
    ].join('\n'),
    user: JSON.stringify({
      selectedMuscles: muscles,
      painLevel: level,
      painLabel: PAIN_LEVELS[level - 1]?.label || 'Tight',
      recentWorkouts: recentSummary,
      pastReliefFeedback: feedbackSummary,
      count: '4 to 6 exercises',
      candidates
    })
  };
}

/**
 * Validate model output against the allowed candidate IDs.
 * Drops any ID not in candidateIds and clamps holdSec / reps / sets safely.
 */
export function validateReliefResult(raw, candidates, painLevel = 1) {
  const allowed = new Map((candidates || []).map(c => [String(c.id), c]));
  const list = Array.isArray(raw?.exercises) ? raw.exercises : (Array.isArray(raw) ? raw : []);
  const seen = new Set();
  const exercises = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').trim();
    if (!id || !allowed.has(id) || seen.has(id)) continue;
    seen.add(id);
    const holdSec = Number.isFinite(Number(item.holdSec)) && Number(item.holdSec) > 0
      ? Math.min(180, Math.max(15, Math.round(Number(item.holdSec))))
      : null;
    const reps = Number.isFinite(Number(item.reps)) && Number(item.reps) > 0
      ? Math.min(20, Math.max(4, Math.round(Number(item.reps))))
      : null;
    const sets = Number.isFinite(Number(item.sets)) && Number(item.sets) > 0
      ? Math.min(3, Math.max(1, Math.round(Number(item.sets))))
      : 1;
    exercises.push({
      id,
      name: allowed.get(id).n,
      sets,
      holdSec: holdSec ?? (reps ? null : 30),
      reps: holdSec ? null : reps,
      cue: typeof item.cue === 'string' ? item.cue.trim().slice(0, 140) : ''
    });
    if (exercises.length >= 6) break;
  }

  return {
    exercises,
    note: typeof raw?.note === 'string' ? raw.note.trim().slice(0, 240) : '',
    painLevel: Math.min(5, Math.max(1, Number(painLevel) || 1)),
    tier: painTierFor(painLevel),
    redFlag: redFlagFor(painLevel)
  };
}

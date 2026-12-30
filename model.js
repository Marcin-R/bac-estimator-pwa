export const TYPES = {
  sealed: { label: 'Sealed commercial beer/cider', abvSD: 0.1, volumeSD: 0.02 },
  craft: { label: 'Craft beer / wine', abvSD: 0.48, volumeSD: 0.05 },
  bar: { label: 'Unmeasured bar pour / cocktail', abvSD: 1.5, volumeSD: 0.15 },
  spirits: { label: 'Measured spirits / shot', abvSD: 0.2, volumeSD: 0.05 }
};
export const MEALS = {
  fasted: { label: 'Fasted', ka: 2, kaSD: 0.5, f: 0.9, fSD: 0.05, min: 0.75, max: 1 },
  light: { label: 'Light snack', ka: 1.2, kaSD: 0.4, f: 0.8, fSD: 0.08, min: 0.6, max: 0.95 },
  full: { label: 'Full meal', ka: 0.7, kaSD: 0.3, f: 0.65, fSD: 0.12, min: 0.45, max: 0.9 }
};

export function defaultProfile() {
  return { weight: 90.7, sex: 'male', age: 39, height: 175.3, bodyFat: null, tbwMean: null, tbwRelativeSD: null, betaMean: 0.15, betaSD: 0.032, mealBefore: 30, mealAfter: 180 };
}
const finite = (n, min, max, label) => {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw new Error(`${label} must be between ${min} and ${max}.`);
  return n;
};
export function parseTime(value) {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('Times must use HH:MM (24-hour time).');
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}
export function formatTime(minute) {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export function sequenceTimes(values) {
  let previous = -1, offset = 0;
  const result = values.map(value => {
    let t = parseTime(value) + offset;
    if (t < previous) { offset += 1440; t += 1440; }
    previous = t;
    return t;
  });
  if (result.length && result.at(-1) - result[0] >= 1440) throw new Error('Events must be chronological and span less than 24 hours.');
  return result;
}
export function resolveDrink(drink) {
  const [start, finish] = sequenceTimes([drink.startTime, drink.finishTime]);
  return { ...drink, start, finish };
}
export function drinkDuration(drink) {
  const resolved = resolveDrink(drink);
  return resolved.finish - resolved.start;
}
export function withDrinkDuration(drink, duration) {
  if (!Number.isInteger(duration) || duration < 0 || duration >= 1440) throw new Error('Duration must be a whole number of minutes between 0 and 1439.');
  return { ...drink, finishTime: formatTime(parseTime(drink.startTime) + duration) };
}
function arrangeDrinks(entries) {
  entries.sort((a, b) => a.time - b.time || a.index - b.index);
  if (entries.length && entries.at(-1).time - entries[0].time >= 1440) throw new Error('Drinks must start within a 24-hour session.');
  return { drinks: entries.map(entry => entry.drink), order: entries.map(entry => entry.index) };
}
function timedDrinks(drinks) {
  const times = sequenceTimes(drinks.map(drink => drink.startTime));
  return drinks.map((drink, index) => ({ drink, index, time: times[index] }));
}
function nearestDay(time, reference) {
  return time + 1440 * Math.round((reference - time) / 1440);
}
export function addDrink(drinks, drink) {
  const entries = timedDrinks(drinks);
  const time = parseTime(drink.startTime);
  entries.push({ drink, index: drinks.length, time: entries.length ? nearestDay(time, entries.at(-1).time) : time });
  return arrangeDrinks(entries);
}
export function changeDrinkStart(drinks, index, startTime) {
  const entries = timedDrinks(drinks);
  if (!entries[index]) throw new Error('Drink not found.');
  const entry = entries[index], duration = drinkDuration(entry.drink);
  entry.time = nearestDay(parseTime(startTime), entry.time);
  entry.drink = withDrinkDuration({ ...entry.drink, startTime }, duration);
  return arrangeDrinks(entries);
}
export function duplicateDrink(drinks, index) {
  const entries = timedDrinks(drinks);
  if (!entries[index]) throw new Error('Drink not found.');
  const source = entries[index], duration = drinkDuration(source.drink);
  const start = source.time + duration;
  const drink = withDrinkDuration({ ...source.drink, startTime: formatTime(start) }, duration);
  entries.push({ drink, index: drinks.length, time: start });
  return arrangeDrinks(entries);
}
export function chartExtent(points, drinks) {
  const starts = sequenceTimes(drinks.map(drink => drink.startTime));
  const latestFinish = drinks.reduce((latest, drink, i) => Math.max(latest, starts[i] + drinkDuration(drink) - points[0].time), 0);
  const lastActive = points.reduce((last, point, i) => point.high > 0 ? i * 10 : last, 0);
  const minutes = Math.min(1440, Math.max(300, Math.ceil(Math.max(latestFinish, lastActive) / 60) * 60));
  const max = Math.max(0.5, ...points.slice(0, minutes / 10 + 1).map(point => point.high));
  return { minutes, max: max > 0.5 ? max * 1.05 : 0.5 };
}
export function chartNowOffset(origin, currentMinute, elapsedMinutes, chartMinutes) {
  const offset = ((currentMinute - origin) % 1440 + 1440) % 1440 + elapsedMinutes;
  return offset >= 0 && offset <= chartMinutes ? offset : null;
}
export function toBlood(value, unit) {
  finite(value, 0, 10, 'Reading');
  if (unit !== 'mg/L' && unit !== '‰') throw new Error('Invalid reading unit.');
  return unit === 'mg/L' ? value * 2.1 : value;
}
export function deviceError(value, unit, override = null) {
  const blood = toBlood(value, unit);
  if (override !== null && override !== undefined) return toBlood(finite(override, 0.000001, 10, 'Device error'), unit);
  return blood <= 0.84 + 1e-12 ? 0.063 : blood * 0.075;
}
export function evaluateCalibration(series) {
  if (!Array.isArray(series.readings)) throw new Error('Readings must be a list.');
  if (typeof series.fed !== 'boolean') throw new Error('Fed state must be selected.');
  if (series.unit !== 'mg/L' && series.unit !== '‰') throw new Error('Invalid reading unit.');
  if (series.deviceError != null) finite(series.deviceError, 0.000001, 10, 'Device error');
  const times = sequenceTimes([series.lastSip, ...series.readings.map(r => r.time)]);
  const readings = series.readings.map((r, i) => ({
    time: times[i + 1], blood: toBlood(r.value, series.unit),
    error: deviceError(r.value, series.unit, r.error ?? series.deviceError ?? null),
    mouth: times[i + 1] - times[0] < 20
  }));
  const pairs = [], observations = [];
  for (let i = 1; i < readings.length; i++) {
    const a = readings[i - 1], b = readings[i], gap = b.time - a.time;
    const warnings = [], errors = [];
    if (a.mouth || b.mouth) errors.push('mouth-alcohol');
    if (b.blood >= a.blood) errors.push('non-descending');
    if (gap === 0) errors.push('zero-gap');
    if (!a.mouth && a.time - times[0] < (series.fed ? 120 : 90)) warnings.push('absorption');
    if (gap < 60) warnings.push('short-gap');
    const pair = { index: i, warnings, errors };
    if (!errors.length) {
      const hours = gap / 60;
      pair.slope = (a.blood - b.blood) / hours;
      pair.variance = ((a.error / 1.96) ** 2 + (b.error / 1.96) ** 2) / hours ** 2;
      observations.push({ slope: pair.slope, variance: pair.variance });
    }
    pairs.push(pair);
  }
  return { readings, pairs, observations };
}
export function posterior(observations, mean = 0.15, sd = 0.032) {
  finite(mean, 0.001, 1, 'Prior beta mean');
  finite(sd, 0.000001, 1, 'Prior beta SD');
  let precision = 1 / sd ** 2, weighted = mean * precision;
  for (const obs of observations) {
    finite(obs.slope, 0, 100, 'Observed slope');
    finite(obs.variance, 1e-15, 1e6, 'Observed variance');
    precision += 1 / obs.variance;
    weighted += obs.slope / obs.variance;
  }
  const posteriorSD = Math.sqrt(1 / precision);
  return { mean: weighted / precision, posteriorSD, simulationSD: Math.max(posteriorSD, 0.015) };
}
export function validateProfile(p) {
  finite(p.weight, 20, 400, 'Weight'); finite(p.height, 80, 250, 'Height');
  finite(p.age, 18, 120, 'Age');
  if (!['male', 'female'].includes(p.sex)) throw new Error('Select a Watson equation.');
  if (p.bodyFat !== null) finite(p.bodyFat, 1, 75, 'Body fat');
  if (p.tbwMean != null) finite(p.tbwMean, 1, 150, 'TBW mean');
  if (p.tbwRelativeSD !== null) finite(p.tbwRelativeSD, 0.001, 1, 'TBW relative SD');
  finite(p.betaMean, 0.001, 1, 'Prior beta mean'); finite(p.betaSD, 0.000001, 1, 'Prior beta SD');
  finite(p.mealBefore, 0, 720, 'Meal window before'); finite(p.mealAfter, 0, 720, 'Meal window after');
}
export function bodyWater(p) {
  validateProfile(p);
  const mean = p.bodyFat !== null ? 0.73 * p.weight * (1 - p.bodyFat / 100) :
    p.sex === 'male' ? 2.447 - 0.09516 * p.age + 0.1074 * p.height + 0.3362 * p.weight :
      -2.097 + 0.1069 * p.height + 0.2466 * p.weight;
  return { mean: p.tbwMean ?? mean, relativeSD: p.tbwRelativeSD ?? (p.bodyFat !== null ? 0.05 : p.sex === 'male' ? 0.115 : 0.124) };
}
function normal(random) {
  let a = 0, b = 0;
  while (a === 0) a = random();
  while (b === 0) b = random();
  return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b);
}
function sample(mean, sd, min, max, random) {
  if (sd === 0) return Math.min(max, Math.max(min, mean));
  for (let i = 0; i < 1000; i++) {
    const value = mean + sd * normal(random);
    if (value >= min && value <= max) return value;
  }
  throw new Error('Could not sample within model bounds; check the priors.');
}
const quantile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * p, lo = Math.floor(index), hi = Math.ceil(index);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo);
};
export const DEFAULT_PERCENTILES = Object.freeze({ low: 2.5, high: 97.5 });
export function validatePercentiles(range) {
  if (!range || typeof range !== 'object' ||
      typeof range.low !== 'number' || typeof range.high !== 'number' ||
      !Number.isInteger(range.low * 2) || !Number.isInteger(range.high * 2) ||
      range.low < 0 || range.low >= 50 || range.high <= 50 || range.high > 100) {
    throw new Error('Percentiles must be in 0.5-point steps: lower 0–49.5, upper 50.5–100.');
  }
}
const summary = (values, range) => ({ low: quantile(values, range.low / 100), median: quantile(values, 0.5), high: quantile(values, range.high / 100) });
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return (state + 1) / 4294967297; };
}
export function simulate({ profile, drinks, meals, observations = [], percentiles = DEFAULT_PERCENTILES, iterations = 1000, random = Math.random }) {
  validatePercentiles(percentiles);
  const water = bodyWater(profile), beta = posterior(observations, profile.betaMean, profile.betaSD);
  finite(iterations, 1, 10000, 'Iterations');
  if (!Number.isInteger(iterations) || !Array.isArray(drinks) || !Array.isArray(meals)) throw new Error('Invalid simulation input.');
  const starts = sequenceTimes(drinks.map(d => d.startTime));
  const resolved = drinks.map((d, i) => {
    const duration = resolveDrink(d).finish - parseTime(d.startTime);
    finite(d.volumeMl, 0.01, 10000, 'Drink volume'); finite(d.abvPercent, 0, 100, 'ABV');
    if (!TYPES[d.drinkType]) throw new Error('Invalid drink type.');
    if (starts[i] + duration - starts[0] >= 1440) throw new Error('Drinks must finish within the 24-hour session.');
    return { ...d, start: starts[i], finish: starts[i] + duration };
  });
  const origin = starts[0] ?? 0;
  const mealTimes = sequenceTimes(meals.map(m => m.time));
  const resolvedMeals = meals.map((m, i) => {
    if (!MEALS[m.tier]) throw new Error('Invalid meal tier.');
    return { ...m, time: mealTimes[i] };
  });
  const mealFor = start => {
    const candidates = resolvedMeals.flatMap(m => [-1440, 0, 1440].map(offset => ({ ...m, time: m.time + offset })))
      .filter(m => start - m.time >= -profile.mealBefore && start - m.time <= profile.mealAfter)
      .sort((a, b) => b.time - a.time);
    return MEALS[candidates[0]?.tier ?? 'fasted'];
  };
  const curves = Array.from({ length: 145 }, () => []);
  const peaks = [], peakTimes = [], clearance = { '0.5': [], '0.2': [], '0': [] };
  for (let run = 0; run < iterations; run++) {
    const tbw = sample(water.mean, water.mean * water.relativeSD, 1, 150, random);
    // The specification calls for clamping beta rather than resampling it.
    const rate = Math.max(0.09, Math.min(0.25, beta.mean + beta.simulationSD * normal(random)));
    const gut = resolved.map(d => {
      const type = TYPES[d.drinkType], meal = mealFor(d.start);
      const volume = sample(d.volumeMl, d.volumeMl * type.volumeSD, 0, 20000, random);
      const abv = d.abvPercent === 0 ? 0 : sample(d.abvPercent, type.abvSD, 0, 100, random);
      return { ...d, mass: volume * abv / 100 * 0.789 * sample(meal.f, meal.fSD, meal.min, meal.max, random), ka: sample(meal.ka, meal.kaSD, 0.01, 10, random), amount: 0 };
    });
    let concentration = 0;
    const curve = [0];
    for (let step = 0; step < 144; step++) {
      const t = origin + step * 10;
      let absorbed = 0;
      for (const d of gut) {
        const part = d.amount * (1 - Math.exp(-d.ka / 6));
        d.amount -= part; absorbed += part;
        const duration = d.finish - d.start;
        const fraction = duration === 0 ? (d.start >= t && d.start < t + 10 ? 1 : 0) :
          Math.max(0, Math.min(t + 10, d.finish) - Math.max(t, d.start)) / duration;
        d.amount += d.mass * fraction;
      }
      concentration = Math.max(0, concentration + absorbed * 0.806 / tbw - rate / 6);
      curve.push(concentration);
    }
    curve.forEach((v, i) => curves[i].push(v));
    const peak = Math.max(...curve), peakIndex = curve.indexOf(peak);
    peaks.push(peak); peakTimes.push(origin + peakIndex * 10);
    for (const threshold of [0.5, 0.2, 0]) {
      let lastAbove = -1;
      for (let i = peakIndex; i < curve.length; i++) if (threshold === 0 ? curve[i] > 0 : curve[i] >= threshold) lastAbove = i;
      // NaN denotes clearance outside the model horizon, not a clock time.
      clearance[threshold].push(lastAbove === -1 ? origin + peakIndex * 10 : lastAbove >= 144 ? NaN : origin + (lastAbove + 1) * 10);
    }
  }
  const clearanceSummary = {};
  for (const threshold of [0.5, 0.2, 0]) {
    const values = clearance[threshold].map(v => Number.isNaN(v) ? Infinity : v);
    const q = p => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.ceil((sorted.length - 1) * p)]; };
    clearanceSummary[threshold] = { low: q(percentiles.low / 100), median: q(0.5), high: q(percentiles.high / 100) };
  }
  return { origin, points: curves.map((values, i) => ({ time: origin + i * 10, ...summary(values, percentiles) })), peak: summary(peaks, percentiles), peakTime: summary(peakTimes, percentiles), clearance: clearanceSummary, beta };
}

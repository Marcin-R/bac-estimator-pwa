import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTime, sequenceTimes, resolveDrink, toBlood, deviceError,
  evaluateCalibration, posterior, simulate, defaultProfile, seededRandom, bodyWater,
  drinkDuration, withDrinkDuration, duplicateDrink, changeDrinkStart, addDrink, chartExtent, chartNowOffset
} from '../model.js';
import { newState, validateState } from '../state.js';

describe('Given times around midnight', () => {
  it('resolves sequential readings and drinks across midnight', () => {
    assert.deepEqual(sequenceTimes(['23:40', '00:15']), [1420, 1455]);
    const drink = resolveDrink({ startTime: '23:50', finishTime: '00:20' });
    assert.equal(drink.finish - drink.start, 30);
    for (const invalid of ['24:00', '1:00', '12:60', '2020-01-01', ' 12:00']) {
      assert.throws(() => parseTime(invalid));
    }
    assert.throws(() => sequenceTimes(['23:00', '22:00', '21:00']));
  });
});

describe('Given a BAC projection', () => {
  it('shows now only inside the existing chart range, including across midnight', () => {
    assert.equal(chartNowOffset(23 * 60 + 40, 15, 0, 300), 35);
    assert.equal(chartNowOffset(23 * 60 + 40, 15, 265, 300), 300);
    assert.equal(chartNowOffset(23 * 60 + 40, 15, 266, 300), null);
    assert.equal(chartNowOffset(23 * 60 + 40, 15, 1440, 300), null);
    assert.equal(chartNowOffset(20 * 60, 19 * 60, 0, 300), null);
  });
  it('starts at five hours and expands to include later values and drinks', () => {
    const points = Array.from({ length: 145 }, (_, i) => ({ time: 1200 + i * 10, low: 0, median: 0, high: 0 }));
    assert.deepEqual(chartExtent(points, []), { minutes: 300, max: 0.5 });
    points[37].high = 1.4;
    const extended = chartExtent(points, []);
    assert.equal(extended.minutes, 420);
    assert.ok(extended.max >= 1.4);
    points[37].high = 0;
    const drinks = [{ startTime: '20:00', finishTime: '20:30' }, { startTime: '01:00', finishTime: '02:30' }];
    assert.equal(chartExtent(points, drinks).minutes, 420);
  });
});

describe('Given drinks in a session', () => {
  const drink = (startTime, finishTime) => ({ startTime, finishTime, volumeMl: 500, abvPercent: 5, drinkType: 'sealed' });
  it('updates duration and finish across midnight without changing the dose', () => {
    const updated = withDrinkDuration(drink('23:50', '00:20'), 45);
    assert.equal(updated.finishTime, '00:35');
    assert.equal(drinkDuration(updated), 45);
    assert.equal(updated.volumeMl, 500);
    assert.throws(() => withDrinkDuration(updated, -1));
    assert.throws(() => withDrinkDuration(updated, 1440));
    assert.throws(() => withDrinkDuration(updated, 2.5));
  });
  it('duplicates a drink after its finish and orders it chronologically, including midnight', () => {
    const original = [drink('23:30', '00:00'), drink('00:15', '00:45')];
    const { drinks } = duplicateDrink(original, 0);
    assert.deepEqual(drinks.map(d => d.startTime), ['23:30', '00:00', '00:15']);
    assert.equal(drinks[1].finishTime, '00:30');
    assert.equal(drinks[1].volumeMl, 500);
  });
  it('reorders edited or added start times around midnight without mutating originals', () => {
    const original = [drink('23:30', '00:00'), drink('00:15', '00:45')];
    const edited = changeDrinkStart(original, 0, '00:20');
    assert.deepEqual(edited.drinks.map(d => d.startTime), ['00:15', '00:20']);
    assert.equal(edited.drinks[1].finishTime, '00:50');
    assert.deepEqual(original.map(d => d.startTime), ['23:30', '00:15']);
    assert.deepEqual(addDrink(original, drink('00:05', '00:35')).drinks.map(d => d.startTime), ['23:30', '00:05', '00:15']);
  });
});

describe('Given a breathalyzer reading', () => {
  it('converts units and OIML in-service error', () => {
    assert.ok(Math.abs(toBlood(0.4, 'mg/L') - 0.84) < 1e-12);
    assert.equal(deviceError(0.4, 'mg/L'), 0.063);
    assert.ok(Math.abs(toBlood(0.5, 'mg/L') - 1.05) < 1e-12);
    assert.ok(Math.abs(deviceError(0.5, 'mg/L') - 1.05 * 0.075) < 1e-12);
    assert.equal(deviceError(0.84, '‰'), 0.063);
  });
});

describe('Given a calibration series', () => {
  const series = (rows, extra = {}) => evaluateCalibration({
    lastSip: '20:00', fed: false, unit: '‰', readings: rows.map(([time, value]) => ({ time, value })), ...extra
  });
  it('rejects mouth alcohol and non-descending readings', () => {
    assert.equal(series([['20:19', 1], ['21:20', 0.8]]).observations.length, 0);
    assert.equal(series([['21:30', 1], ['22:30', 1]]).observations.length, 0);
  });
  it('warns for early absorption and short gaps while retaining valid slopes', () => {
    const result = series([['20:45', 1], ['21:15', 0.9]]);
    assert.equal(result.observations.length, 1);
    assert.ok(result.pairs[0].warnings.includes('absorption'));
    assert.ok(result.pairs[0].warnings.includes('short-gap'));
  });
  it('updates the prior toward observations with a day-to-day uncertainty floor', () => {
    const result = series([['21:30', 1], ['22:30', 0.8]]);
    const p = posterior(result.observations);
    assert.ok(p.mean > 0.15 && p.mean < 0.2);
    assert.ok(p.posteriorSD < 0.032);
    assert.ok(p.simulationSD >= 0.015);
  });
});

describe('Given a simulated session', () => {
  it('computes the requested half-point empirical percentiles across all outputs', () => {
    const base = { profile: defaultProfile(), drinks: [{ startTime: '20:00', finishTime: '20:30', volumeMl: 500, abvPercent: 5, drinkType: 'sealed' }], meals: [], percentiles: { low: 5.5, high: 94.5 } };
    const aggregate = simulate({ ...base, iterations: 80, random: seededRandom(42) });
    const random = seededRandom(42);
    const runs = Array.from({ length: 80 }, () => simulate({ ...base, iterations: 1, random }));
    const ordered = values => values.sort((a, b) => a - b);
    const interpolation = (values, p) => {
      const sorted = ordered(values), index = (sorted.length - 1) * p, lo = Math.floor(index), hi = Math.ceil(index);
      return sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo);
    };
    for (const [actual, sample] of [
      [aggregate.points[12], run => run.points[12].median],
      [aggregate.peak, run => run.peak.median],
      [aggregate.peakTime, run => run.peakTime.median]
    ]) {
      assert.equal(actual.low, interpolation(runs.map(sample), 0.055));
      assert.equal(actual.high, interpolation(runs.map(sample), 0.945));
    }
    for (const threshold of ['0.5', '0.2', '0']) {
      const sorted = ordered(runs.map(run => run.clearance[threshold].median));
      assert.equal(aggregate.clearance[threshold].low, sorted[Math.ceil((sorted.length - 1) * 0.055)]);
      assert.equal(aggregate.clearance[threshold].high, sorted[Math.ceil((sorted.length - 1) * 0.945)]);
    }
  });
  it('uses the selected percentiles consistently for curves, peaks and clearance', () => {
    const base = { profile: defaultProfile(), drinks: [{ startTime: '20:00', finishTime: '20:30', volumeMl: 500, abvPercent: 5, drinkType: 'sealed' }], meals: [], iterations: 400 };
    const wide = simulate({ ...base, percentiles: { low: 2.5, high: 97.5 }, random: seededRandom(42) });
    const narrow = simulate({ ...base, percentiles: { low: 10, high: 90 }, random: seededRandom(42) });
    const compare = (a, b) => { assert.ok(a.low <= b.low); assert.equal(a.median, b.median); assert.ok(a.high >= b.high); };
    wide.points.forEach((point, i) => compare(point, narrow.points[i]));
    compare(wide.peak, narrow.peak);
    compare(wide.peakTime, narrow.peakTime);
    for (const threshold of ['0.5', '0.2', '0']) compare(wide.clearance[threshold], narrow.clearance[threshold]);
    assert.ok(wide.peak.low < narrow.peak.low);
    assert.ok(wide.peak.high > narrow.peak.high);
  });
  it('rejects percentile values outside the valid half-point range', () => {
    const base = { profile: defaultProfile(), drinks: [], meals: [], iterations: 1 };
    for (const percentiles of [{ low: 5.1, high: 95 }, { low: -0.5, high: 95 }, { low: 50, high: 95 }, { low: 5, high: 50 }, { low: 5, high: 100.5 }]) {
      assert.throws(() => simulate({ ...base, percentiles }));
    }
  });
  it('starts new profiles with population-based example values', () => {
    const profile = defaultProfile();
    assert.equal(profile.weight, 90.7);
    assert.equal(profile.height, 175.3);
    assert.equal(profile.age, 39);
    assert.equal(profile.bodyFat, null);
  });
  it('allows overriding the derived body-water mean and uncertainty', () => {
    const profile = { ...defaultProfile(), tbwMean: 36, tbwRelativeSD: 0.08 };
    assert.deepEqual(bodyWater(profile), { mean: 36, relativeSD: 0.08 });
  });
  it('returns zero for no drinks and ordered percentiles for a drink', () => {
    const empty = simulate({ profile: defaultProfile(), drinks: [], meals: [], iterations: 50, random: seededRandom(12) });
    assert.ok(empty.points.every(p => p.low === 0 && p.median === 0 && p.high === 0));
    const result = simulate({ profile: defaultProfile(), drinks: [{ startTime: '20:00', finishTime: '20:30', volumeMl: 500, abvPercent: 5, drinkType: 'sealed' }], meals: [], iterations: 250, random: seededRandom(42) });
    assert.equal(result.points.length, 145);
    assert.ok(result.points.every(p => p.low <= p.median && p.median <= p.high));
    assert.ok(result.peak.median > 0);
  });
  it('models a full meal with a lower median peak and a wider peak-time spread', () => {
    const base = { profile: defaultProfile(), drinks: [{ startTime: '20:00', finishTime: '20:10', volumeMl: 500, abvPercent: 5, drinkType: 'sealed' }], iterations: 1000 };
    const fasted = simulate({ ...base, meals: [], random: seededRandom(124) });
    const fed = simulate({ ...base, meals: [{ time: '19:30', tier: 'full' }], random: seededRandom(124) });
    assert.ok(fed.peak.median < fasted.peak.median);
    assert.ok(fed.peakTime.high - fed.peakTime.low > fasted.peakTime.high - fasted.peakTime.low);
  });
  it('does not invent alcohol in a zero-ABV drink', () => {
    const result = simulate({ profile: defaultProfile(), drinks: [{ startTime: '20:00', finishTime: '20:10', volumeMl: 10000, abvPercent: 0, drinkType: 'bar' }], meals: [], iterations: 100, random: seededRandom(42) });
    assert.equal(result.peak.high, 0);
  });
});

describe('Given imported backup data', () => {
  it('defaults old backups and validates persisted percentile settings', () => {
    const old = newState();
    delete old.percentiles;
    assert.deepEqual(validateState(old).percentiles, { low: 2.5, high: 97.5 });
    const saved = newState();
    saved.percentiles = { low: 5.5, high: 94.5 };
    assert.deepEqual(validateState(JSON.parse(JSON.stringify(saved))).percentiles, saved.percentiles);
    saved.percentiles.high = 94.7;
    assert.throws(() => validateState(saved));
  });
  it('accepts a complete backup and rejects malformed empty calibration settings', () => {
    assert.doesNotThrow(() => validateState(newState()));
    const state = newState();
    state.calibration.unit = 'invalid';
    assert.throws(() => validateState(state));
    state.calibration.unit = '‰';
    state.calibration.deviceError = -1;
    assert.throws(() => validateState(state));
  });
});

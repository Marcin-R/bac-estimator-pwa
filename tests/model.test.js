import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTime, sequenceTimes, resolveDrink, toBlood, deviceError,
  evaluateCalibration, posterior, simulate, defaultProfile, seededRandom, bodyWater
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

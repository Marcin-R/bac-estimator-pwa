import { DEFAULT_PERCENTILES, defaultProfile, validateProfile, validatePercentiles, simulate, evaluateCalibration, posterior } from './model.js';

export function newState() {
  return { version: 1, profile: defaultProfile(), percentiles: { ...DEFAULT_PERCENTILES }, drinks: [], meals: [], calibration: { lastSip: '20:00', fed: false, unit: '‰', deviceError: null, readings: [] }, history: [] };
}
export function validateState(data) {
  if (!data || typeof data !== 'object' || data.version !== 1 || !Array.isArray(data.drinks) || !Array.isArray(data.meals) || !Array.isArray(data.history)) throw new Error('Unsupported or invalid backup schema.');
  if (!data.profile || !data.calibration || !Array.isArray(data.calibration.readings)) throw new Error('Backup is missing required data.');
  const percentiles = data.percentiles === undefined ? { ...DEFAULT_PERCENTILES } : data.percentiles;
  validatePercentiles(percentiles);
  validateProfile(data.profile);
  const active = evaluateCalibration(data.calibration);
  void active;
  const observations = data.history.flatMap(item => {
    if (!item || !item.series || typeof item.archivedAt !== 'string' || !Number.isFinite(Date.parse(item.archivedAt))) throw new Error('Invalid archived calibration.');
    const result = evaluateCalibration(item.series);
    if (!result.observations.length) throw new Error('Archived calibration has no valid observations.');
    return result.observations;
  });
  posterior(observations, data.profile.betaMean, data.profile.betaSD);
  simulate({ profile: data.profile, drinks: data.drinks, meals: data.meals, observations, percentiles, iterations: 1 });
  return { ...data, percentiles };
}
export function allObservations(state) {
  return state.history.flatMap(item => evaluateCalibration(item.series).observations);
}

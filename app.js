import { TYPES, MEALS, formatTime, parseTime, simulate, evaluateCalibration, posterior, bodyWater } from './model.js';
import { newState, validateState, allObservations } from './state.js';

const KEY = 'bac-model-v1', app = document.querySelector('#app'), notice = document.querySelector('#notice');
let state = newState(), tab = 'dashboard', result = null, storageBlocked = false;
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const message = text => { notice.textContent = text; };
try {
  const saved = localStorage.getItem(KEY);
  if (saved) state = validateState(JSON.parse(saved));
} catch (error) { storageBlocked = true; message(`Saved data could not be loaded: ${error.message}. Editing is disabled to protect it; import a backup or fix browser storage.`); }
function persist(next, importing = false) {
  if (storageBlocked && !importing) throw new Error('Editing is disabled until a backup is imported or browser storage is repaired.');
  validateState(next);
  localStorage.setItem(KEY, JSON.stringify(next));
  storageBlocked = false;
  state = next;
  result = null;
}
function update(action) {
  try {
    const next = structuredClone(state);
    action(next);
    persist(next);
    message('Saved on this device. Run the simulation again after changes.');
    render();
  } catch (error) { message(`Not saved: ${error.message}`); render(); }
}
const field = (label, path, value, options = {}) => `<label>${escape(label)}<input data-path="${path}" type="${options.type || 'number'}" value="${escape(value)}" ${options.type === 'text' ? 'placeholder="HH:MM" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5"' : `step="${options.step || 'any'}"`} ${options.optional ? 'data-optional="true"' : ''}></label>`;
const select = (label, path, value, entries) => `<label>${escape(label)}<select data-path="${path}">${Object.entries(entries).map(([v, text]) => `<option value="${escape(v)}" ${String(value) === v ? 'selected' : ''}>${escape(text)}</option>`).join('')}</select></label>`;
const button = (text, action, index = '') => `<button type="button" data-action="${action}" data-index="${index}">${text}</button>`;
const clock = value => Number.isFinite(value) ? `${formatTime(value)}${value >= 1440 ? ' (+1 day)' : ''}` : 'Beyond 24h';
const num = n => n > 0 && n < 0.01 ? '<0.01' : Number(n).toFixed(2);
const trio = (x, formatter = num) => `${formatter(x.low)} / ${formatter(x.median)} / ${formatter(x.high)}`;
function chart(points) {
  const max = Math.max(0.6, ...points.map(p => p.high)) * 1.05, x = i => 40 + i * 660 / 144, y = v => 180 - v * 160 / max;
  const upper = points.map((p, i) => `${x(i)},${y(p.high)}`).join(' ');
  const lower = [...points].reverse().map((p, j) => `${x(144 - j)},${y(p.low)}`).join(' ');
  const line = points.map((p, i) => `${x(i)},${y(p.median)}`).join(' ');
  return `<svg viewBox="0 0 720 210" role="img" aria-label="BAC projection over 24 hours: median line and 95 percent interval"><polygon points="${upper} ${lower}" fill="#b9e8e2"/><polyline points="${line}" fill="none" stroke="#126d6b" stroke-width="3"/>${[0.5, 0.2].map(n => `<line x1="40" x2="700" y1="${y(n)}" y2="${y(n)}" stroke="#9e6049" stroke-dasharray="6 5"/><text x="4" y="${y(n)}">${n}</text>`).join('')}<text x="40" y="202">${clock(points[0].time)}</text><text x="620" y="202">+24 hours</text></svg>`;
}
function dashboard() {
  let contents = '<p>Enter drinks and meals, then run the simulation. Estimates use 1,000 model runs and are not measurements.</p>';
  if (result) {
    let current = parseTime(now());
    if (current < result.origin) current += 1440;
    const index = Math.min(144, Math.max(0, Math.floor((current - result.origin) / 10)));
    const p = result.points[index];
    contents = `<p class="muted">Calculated at ${escape(result.calculatedAt)}; not live. Dates are not stored, so this assumes the session began in the previous 24 hours. If that assumption is wrong, the current-time estimate is invalid.</p>
      <h3>Modeled at ${clock(p.time)}</h3><p class="metric">${trio(p)} <small>‰</small></p><p>2.5th / 50th / 97.5th percentile</p>
      <h3>Peak BAC</h3><p>${trio(result.peak)} ‰</p><p>Peak time percentiles: ${trio(result.peakTime, clock)}</p>
      <h3>Threshold clearance times</h3><p class="muted">2.5th / median / 97.5th percentile. Already below a threshold is reported at peak. Beyond 24h means that percentile was not observed within the simulation horizon.</p>
      <div class="table-wrap"><table><thead><tr><th>Concentration</th><th>Clock times</th></tr></thead><tbody>${[['Below 0.50 ‰', '0.5'], ['Below 0.20 ‰', '0.2'], ['Zero', '0']].map(([label, key]) => `<tr><th>${label}</th><td>${trio(result.clearance[key], clock)}</td></tr>`).join('')}</tbody></table></div>
      ${chart(result.points)}<p class="muted">The shaded band is the 2.5th–97.5th percentile; the line is the median. Thresholds are model reference values, not legal or safety determinations.</p>`;
  }
  return `<section><h2>Dashboard</h2>${button('Run simulation', 'simulate')} ${contents}<p class="muted">Linear clearance to zero omits slower Michaelis–Menten elimination below approximately 0.15 g/L. Model assumptions and personal variability can make these estimates inaccurate.</p></section>`;
}
function session() {
  const types = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.label]));
  const meals = Object.fromEntries(Object.entries(MEALS).map(([k, v]) => [k, v.label]));
  return `<section><h2>Session log</h2><p>Enter each table in chronological order; sessions must span less than 24 hours. Times are local HH:MM; an earlier time rolls into the next day.</p>
    <div class="actions">${button('+ 500 ml beer', 'beer')}${button('+ 150 ml wine', 'wine')}${button('+ 40 ml shot', 'shot')}${button('+ Meal', 'meal')}</div>
    <h3>Drinks</h3>${state.drinks.length ? state.drinks.map((d, i) => `<div class="entry"><h4>Drink ${i + 1}</h4><div class="fields">${field('Start', `drinks.${i}.startTime`, d.startTime, { type: 'text' })}${field('Finish', `drinks.${i}.finishTime`, d.finishTime, { type: 'text' })}${field('Volume (ml)', `drinks.${i}.volumeMl`, d.volumeMl)}${field('ABV (%)', `drinks.${i}.abvPercent`, d.abvPercent)}${select('Drink type', `drinks.${i}.drinkType`, d.drinkType, types)}</div>${button('Remove', 'remove-drink', i)}</div>`).join('') : '<p>No drinks yet.</p>'}
    <h3>Meals</h3>${state.meals.length ? state.meals.map((m, i) => `<div class="entry"><div class="fields">${field('Time', `meals.${i}.time`, m.time, { type: 'text' })}${select('Meal tier', `meals.${i}.tier`, m.tier, meals)}</div>${button('Remove', 'remove-meal', i)}</div>`).join('') : '<p>Fasted unless a meal is logged.</p>'}
    ${button('Clear session', 'clear-session')}</section>`;
}
function calibration() {
  const c = state.calibration, evaluated = evaluateCalibration(c), p = posterior(allObservations(state), state.profile.betaMean, state.profile.betaSD);
  const labels = { 'mouth-alcohol': 'Rejected: less than 20 minutes after last sip', 'non-descending': 'Rejected: readings are not strictly descending', 'zero-gap': 'Rejected: readings have the same timestamp', absorption: 'Possible ongoing absorption may bias slope downward', 'short-gap': 'Less than 60 minutes apart: device error magnifies uncertainty' };
  return `<section><h2>Calibration</h2><aside class="info"><strong>Before taking readings</strong><ol><li>Wait at least 20 minutes after your last sip to avoid mouth alcohol.</li><li>Take the first reading 60–90 minutes after the last drink, or 120+ minutes after a heavy meal.</li><li>Space readings 60–120 minutes apart.</li></ol></aside>
    <p>Readings are assumed chronological and within 24 hours. Changing units reinterprets entered values; update them accordingly. Errors use the selected unit.</p><div class="fields">${field('Last sip', 'calibration.lastSip', c.lastSip, { type: 'text' })}${select('Fed state', 'calibration.fed', String(c.fed), { false: 'Fasted', true: 'Fed' })}${select('Unit', 'calibration.unit', c.unit, { '‰': '‰ blood', 'mg/L': 'mg/L breath' })}${field('Custom device error (blank = OIML)', 'calibration.deviceError', c.deviceError, { optional: true })}</div>
    <h3>Readings</h3>${c.readings.map((r, i) => `<div class="entry"><h4>Reading ${i + 1}</h4><div class="fields">${field('Time', `calibration.readings.${i}.time`, r.time, { type: 'text' })}${field('Value', `calibration.readings.${i}.value`, r.value)}${field('Error override', `calibration.readings.${i}.error`, r.error, { optional: true })}</div>${evaluated.readings[i].mouth ? '<p class="warning">Rejected: less than 20 minutes after last sip.</p>' : ''}${button('Remove', 'remove-reading', i)}</div>`).join('')}
    ${button('+ Reading', 'reading')}<h3>Consecutive pairs</h3>${evaluated.pairs.length ? evaluated.pairs.map(pair => `<p><strong>${pair.index} → ${pair.index + 1}:</strong> ${[...pair.errors, ...pair.warnings].map(w => escape(labels[w])).join('; ') || 'Accepted'}${pair.slope !== undefined ? `; slope ${pair.slope.toFixed(3)} g/L/h` : ''}</p>`).join('') : '<p>Add at least two readings.</p>'}
    ${button('Archive valid observations', 'archive')}<h3>Personal elimination prior</h3><p>Posterior mean ${p.mean.toFixed(3)} g/L/h; posterior SD ${p.posteriorSD.toFixed(3)}; simulation SD ${p.simulationSD.toFixed(3)} g/L/h.</p><p class="muted">Adjacent slopes share readings, but this simplified model treats them as independent and may overstate calibration precision. The simulation includes a 0.015 g/L/h minimum SD.</p>
    <h3>Archived history</h3>${state.history.length ? state.history.map((item, i) => `<p>${escape(new Date(item.archivedAt).toLocaleString())}: ${evaluateCalibration(item.series).observations.length} valid pair(s) ${button('Delete', 'remove-history', i)}</p>`).join('') : '<p>No archived experiments.</p>'}</section>`;
}
function profile() {
  const p = state.profile, water = bodyWater(p);
  return `<section><h2>Profile &amp; backup</h2><p>New profiles use population-based example values, not your measurements. Review and edit them before modeling. Watson equation and body-fat-based estimates are uncertain and may not fit you.</p><div class="fields">
    ${field('Weight (kg)', 'profile.weight', p.weight)}${select('Watson equation', 'profile.sex', p.sex, { male: 'Male', female: 'Female' })}${field('Age (years)', 'profile.age', p.age)}${field('Height (cm)', 'profile.height', p.height)}${field('Measured body fat (%)', 'profile.bodyFat', p.bodyFat, { optional: true })}${field('TBW mean (L; blank = calculated)', 'profile.tbwMean', p.tbwMean, { optional: true })}${field('TBW relative SD (fraction; blank = default)', 'profile.tbwRelativeSD', p.tbwRelativeSD, { optional: true })}${field('Population beta mean (g/L/h)', 'profile.betaMean', p.betaMean)}${field('Population beta SD (g/L/h)', 'profile.betaSD', p.betaSD)}${field('Meal window before meal (minutes)', 'profile.mealBefore', p.mealBefore)}${field('Meal window after meal (minutes)', 'profile.mealAfter', p.mealAfter)}</div>
    <p>Estimated TBW ${water.mean.toFixed(1)} L; relative SD ${(water.relativeSD * 100).toFixed(1)}%.</p><h3>Backup and migration</h3><p>Data stays in this browser unless you export it. Browser storage can be deleted or evicted. Backups contain sensitive personal data; store them securely.</p>${button('Export JSON', 'export')} <label class="file-label">Import JSON <input type="file" id="import" accept="application/json,.json"></label><p class="muted">Import replaces all current data after validation.</p></section>`;
}
function render() {
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  app.innerHTML = ({ dashboard, session, calibration, profile })[tab]();
}
document.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.tab) { tab = target.dataset.tab; render(); return; }
  const action = target.dataset.action, index = Number(target.dataset.index);
  if (!action) return;
  if (action === 'simulate') {
    try { result = simulate({ profile: state.profile, drinks: state.drinks, meals: state.meals, observations: allObservations(state) }); result.calculatedAt = now(); message('Simulation complete.'); render(); } catch (error) { message(`Simulation failed: ${error.message}`); }
  } else if (action === 'export') {
    const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'bac-model-backup.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else if (['beer', 'wine', 'shot'].includes(action)) {
    const preset = { beer: [500, 5, 'sealed'], wine: [150, 12, 'craft'], shot: [40, 40, 'spirits'] }[action];
    update(s => s.drinks.push({ startTime: now(), finishTime: now(), volumeMl: preset[0], abvPercent: preset[1], drinkType: preset[2] }));
  } else if (action === 'meal') update(s => s.meals.push({ time: now(), tier: 'full' }));
  else if (action === 'reading') update(s => s.calibration.readings.push({ time: now(), value: 0, error: null }));
  else if (action === 'remove-drink') update(s => s.drinks.splice(index, 1));
  else if (action === 'remove-meal') update(s => s.meals.splice(index, 1));
  else if (action === 'remove-reading') update(s => s.calibration.readings.splice(index, 1));
  else if (action === 'remove-history' && confirm('Delete this archived calibration?')) update(s => s.history.splice(index, 1));
  else if (action === 'clear-session' && confirm('Clear all drinks and meals?')) update(s => { s.drinks = []; s.meals = []; });
  else if (action === 'archive') update(s => {
    if (!evaluateCalibration(s.calibration).observations.length) throw new Error('No valid reading pairs to archive.');
    s.history.push({ archivedAt: new Date().toISOString(), series: structuredClone(s.calibration) });
    s.calibration.readings = [];
  });
});
document.addEventListener('change', async event => {
  const input = event.target;
  if (input.id === 'import') {
    try {
      const file = input.files[0]; if (!file) return;
      if (file.size > 2_000_000) throw new Error('Backup exceeds 2 MB.');
      const imported = validateState(JSON.parse(await file.text()));
      if (!confirm('Replace all current data with this backup?')) return;
      persist(imported, true); message('Backup imported.'); render();
    } catch (error) { message(`Import failed: ${error.message}`); }
    return;
  }
  if (!input.dataset.path) return;
  const path = input.dataset.path.split('.');
  let value = input.value;
  if (input.type === 'number') {
    if (value === '' && input.dataset.optional) value = null;
    else if (value === '') { message('Not saved: a value is required.'); render(); return; }
    else value = Number(value);
  }
  if (input.dataset.path === 'calibration.fed') value = value === 'true';
  update(s => { let object = s; for (const key of path.slice(0, -1)) object = object[key]; object[path.at(-1)] = value; });
});
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(error => message(`Offline installation unavailable: ${error.message}`));

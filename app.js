import { TYPES, MEALS, formatTime, parseTime, sequenceTimes, simulate, evaluateCalibration, posterior, bodyWater, drinkDuration, withDrinkDuration, addDrink, changeDrinkStart, duplicateDrink, chartExtent, chartNowOffset } from './model.js';
import { newState, validateState, allObservations } from './state.js';
import { setupUpdates } from './updates.js';

const KEY = 'bac-model-v1', app = document.querySelector('#app'), notice = document.querySelector('#notice');
let state = newState(), tab = 'dashboard', result = null, storageBlocked = false;
let expandedDrinks = new Set();
const presets = {
  beer: { volumeMl: 500, abvPercent: 5, drinkType: 'sealed', duration: 30 },
  wine: { volumeMl: 150, abvPercent: 12, drinkType: 'craft', duration: 30 },
  shot: { volumeMl: 40, abvPercent: 40, drinkType: 'spirits', duration: 1 }
};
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
function recalculate() {
  result = null;
  const calculated = simulate({ profile: state.profile, drinks: state.drinks, meals: state.meals, observations: allObservations(state), percentiles: state.percentiles });
  const time = new Date();
  calculated.calculatedAt = formatTime(time.getHours() * 60 + time.getMinutes());
  calculated.clockMinute = time.getHours() * 60 + time.getMinutes() + time.getSeconds() / 60 + time.getMilliseconds() / 60000;
  calculated.timestamp = time.getTime();
  result = calculated;
}
function update(action) {
  try {
    const next = structuredClone(state);
    const order = action(next);
    persist(next);
    if (Array.isArray(order)) expandedDrinks = new Set(order.flatMap((oldIndex, newIndex) => expandedDrinks.has(oldIndex) ? [newIndex] : []));
    try {
      recalculate();
      message('Saved on this device. Simulation updated.');
    } catch (error) {
      message(`Saved, but simulation failed: ${error.message}`);
    }
    render();
  } catch (error) { message(`Not saved: ${error.message}`); render(); }
}
const field = (label, path, value, options = {}) => `<label>${escape(label)}<input data-path="${path}" type="${options.type || 'number'}" value="${escape(value)}" ${options.type === 'text' ? 'placeholder="HH:MM" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5"' : `step="${options.step || 'any'}" ${options.min !== undefined ? `min="${options.min}"` : ''} ${options.max !== undefined ? `max="${options.max}"` : ''}`} ${options.optional ? 'data-optional="true"' : ''}></label>`;
const select = (label, path, value, entries) => `<label>${escape(label)}<select data-path="${path}">${Object.entries(entries).map(([v, text]) => `<option value="${escape(v)}" ${String(value) === v ? 'selected' : ''}>${escape(text)}</option>`).join('')}</select></label>`;
const button = (text, action, index = '') => `<button type="button" data-action="${action}" data-index="${index}">${text}</button>`;
const clock = value => Number.isFinite(value) ? `${formatTime(value)}${Math.round(value) >= 1440 ? `+${Math.floor(Math.round(value) / 1440)}d` : ''}` : 'Beyond 24h';
const num = n => n > 0 && n < 0.01 ? '<0.01' : Number(n).toFixed(2);
const trio = (x, formatter = num) => `${formatter(x.low)} / ${formatter(x.median)} / ${formatter(x.high)}`;
function chart(points) {
  const { minutes, max } = chartExtent(points, state.drinks);
  const steps = minutes / 10, visible = points.slice(0, steps + 1);
  const x = i => 40 + i * 660 / steps, y = v => 180 - v * 160 / max;
  const upper = visible.map((p, i) => `${x(i)},${y(p.high)}`).join(' ');
  const lower = [...visible].reverse().map((p, j) => `${x(steps - j)},${y(p.low)}`).join(' ');
  const line = visible.map((p, i) => `${x(i)},${y(p.median)}`).join(' ');
  const hours = minutes / 60, tickStep = hours <= 8 ? 1 : hours <= 16 ? 2 : 3;
  const ticks = Array.from({ length: hours + 1 }, (_, hour) => hour).filter(hour => hour % tickStep === 0 || hour === hours);
  const drinkTimes = sequenceTimes(state.drinks.map(d => d.startTime));
  const markers = drinkTimes.map((time, i) => `<circle cx="${x((time - points[0].time) / 10)}" cy="180" r="5" fill="#9e6049"><title>Drink ${i + 1}: ${escape(formatTime(time))}</title></circle>`).join('');
  return `<div class="chart-wrap"><svg id="bac-chart" data-steps="${steps}" viewBox="0 0 720 210" preserveAspectRatio="none" tabindex="0" role="img" aria-label="BAC projection, p${state.percentiles.low} to p${state.percentiles.high} with p50 line. Move or touch the chart, or use arrow keys, to inspect values.">
    <polygon points="${upper} ${lower}" fill="#b9e8e2"/><polyline points="${line}" fill="none" stroke="#126d6b" stroke-width="3"/>
    ${[0.5, 0.2].map(n => `<line x1="40" x2="700" y1="${y(n)}" y2="${y(n)}" stroke="#9e6049" stroke-dasharray="6 5"/><text x="4" y="${y(n)}">${n}</text>`).join('')}
    <text x="4" y="20">${num(max)}</text><line x1="40" x2="700" y1="180" y2="180" stroke="#415b68"/>
    ${ticks.map(hour => `<text x="${x(hour * 6)}" y="202" text-anchor="${hour === 0 ? 'start' : hour === hours ? 'end' : 'middle'}">${formatTime(points[0].time + hour * 60)}</text>`).join('')}
    ${markers}<g id="chart-now" visibility="hidden" pointer-events="none"><line y1="20" y2="180" stroke="#6846a5" stroke-width="2" stroke-dasharray="4 3"/><text y="32" fill="#6846a5">Now</text></g>
    <line id="chart-cursor" x1="40" x2="40" y1="20" y2="180" stroke="#142d40" visibility="hidden" pointer-events="none"/>
    </svg><div id="chart-info" class="chart-info" hidden></div></div>`;
}
function dashboard() {
  const { low, high } = state.percentiles;
  let contents = '<p>Enter drinks and meals to calculate an estimate, or run the simulation manually. Estimates use 1,000 model runs and are not measurements.</p>';
  if (result) {
    let current = parseTime(now());
    if (current < result.origin) current += 1440;
    const index = Math.min(144, Math.max(0, Math.floor((current - result.origin) / 10)));
    const p = result.points[index];
    contents = `<p class="muted">Calculated at ${escape(result.calculatedAt)}; not live. Dates are not stored, so this assumes the session began in the previous 24 hours. If that assumption is wrong, the current-time estimate is invalid.</p>
      <h3>Modeled at ${clock(p.time)}</h3><p class="metric"><span class="readout">${trio(p)} <small>‰</small></span></p><p>p${low} / p50 / p${high}</p>
      <h3>Peak BAC</h3><p><span class="readout">${trio(result.peak)} ‰</span></p><p>Peak time percentiles: <span class="readout">${trio(result.peakTime, clock)}</span></p>
      <h3>Threshold clearance times</h3><p class="muted">p${low} / p50 / p${high}. Already below a threshold is reported at peak. Beyond 24h means that percentile was not observed within the simulation horizon.</p>
      <div class="table-wrap"><table><thead><tr><th>Concentration</th><th>Clock times</th></tr></thead><tbody>${[['Below 0.50 ‰', '0.5'], ['Below 0.20 ‰', '0.2'], ['Zero', '0']].map(([label, key]) => `<tr><th>${label}</th><td><span class="readout">${trio(result.clearance[key], clock)}</span></td></tr>`).join('')}</tbody></table></div>
      ${chart(result.points)}<p class="muted">The shaded band is p${low}–p${high}; the line is p50. Dots mark drink start times. The purple “Now” line appears only within the shown range and assumes the session began in the previous 24 hours. Times are local; the chart expands beyond five hours when needed. Thresholds are model reference values, not legal or safety determinations.</p>`;
  }
  return `<section><h2>Dashboard</h2><h3>Model-based percentile range</h3><div class="fields percentile-fields">${field('Lower percentile (p)', 'percentiles.low', low, { step: '0.5', min: 0, max: 49.5 })}${field('Upper percentile (p)', 'percentiles.high', high, { step: '0.5', min: 50.5, max: 100 })}</div><p class="muted">Adjust in 0.5-point steps. These are model outputs, not guaranteed real-world prediction bounds.</p>${button('Run simulation', 'simulate')} ${contents}<p class="muted">Linear clearance to zero omits slower Michaelis–Menten elimination below approximately 0.15 g/L. Model assumptions and personal variability can make these estimates inaccurate.</p></section>`;
}
function session() {
  const types = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.label]));
  const meals = Object.fromEntries(Object.entries(MEALS).map(([k, v]) => [k, v.label]));
  return `<section><h2>Session log</h2><p>Drinks are shown newest first. Times are local HH:MM; sessions must span less than 24 hours. Edits are placed on the day nearest their previous time.</p>
    <div class="actions">${button('+ 500 ml beer', 'beer')}${button('+ 150 ml wine', 'wine')}${button('+ 40 ml shot', 'shot')}${button('+ Meal', 'meal')}</div>
    <h3>Drinks</h3>${state.drinks.length ? `<div class="actions">${button('Expand all', 'expand-drinks')}${button('Collapse all', 'collapse-drinks')}</div>${state.drinks.map((d, i) => ({ d, i })).reverse().map(({ d, i }) => `<details class="entry drink-entry" data-drink-index="${i}" ${expandedDrinks.has(i) ? 'open' : ''}><summary><strong>${escape(d.startTime)}–${escape(d.finishTime)}</strong> · ${escape(d.volumeMl)} ml · ${escape(d.abvPercent)}% · ${escape(types[d.drinkType])}</summary><div class="fields">${field('Start', `drinks.${i}.startTime`, d.startTime, { type: 'text' })}${field('Finish', `drinks.${i}.finishTime`, d.finishTime, { type: 'text' })}${field('Duration (minutes)', `drinks.${i}.duration`, drinkDuration(d), { step: '1' })}${field('Volume (ml)', `drinks.${i}.volumeMl`, d.volumeMl)}${field('ABV (%)', `drinks.${i}.abvPercent`, d.abvPercent)}${select('Drink type', `drinks.${i}.drinkType`, d.drinkType, types)}</div><div class="actions">${button('Duplicate after finish', 'duplicate-drink', i)}${button('Remove', 'remove-drink', i)}</div></details>`).join('')}` : '<p>No drinks yet.</p>'}
    <p class="muted">Presets start now: beer and wine default to 30 minutes, shots to 1 minute. Adjust duration or finish time as needed. Duplicates start when the selected drink finishes.</p>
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
  updateNowMarker();
}
function updateNowMarker() {
  const svg = document.querySelector('#bac-chart');
  if (!svg || !result) return;
  const marker = svg.querySelector('#chart-now');
  const minutes = Number(svg.dataset.steps) * 10;
  const offset = state.drinks.length ? chartNowOffset(result.origin, result.clockMinute, (Date.now() - result.timestamp) / 60000, minutes) : null;
  if (offset === null) { marker.setAttribute('visibility', 'hidden'); return; }
  const x = 40 + offset / minutes * 660;
  const line = marker.querySelector('line'), label = marker.querySelector('text');
  line.setAttribute('x1', x); line.setAttribute('x2', x);
  label.setAttribute('x', x > 660 ? x - 4 : x + 4);
  label.setAttribute('text-anchor', x > 660 ? 'end' : 'start');
  marker.setAttribute('visibility', 'visible');
}
setInterval(updateNowMarker, 10000);
document.addEventListener('visibilitychange', updateNowMarker);
document.addEventListener('click', event => {
  if (!event.target.closest('#bac-chart')) hideChartInfo();
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.tab) { tab = target.dataset.tab; render(); return; }
  const action = target.dataset.action, index = Number(target.dataset.index);
  if (!action) return;
  if (action === 'simulate') {
    try { recalculate(); message('Simulation complete.'); render(); } catch (error) { message(`Simulation failed: ${error.message}`); render(); }
  } else if (action === 'export') {
    const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'bac-model-backup.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else if (['beer', 'wine', 'shot'].includes(action)) {
    const { duration, ...preset } = presets[action], startTime = now();
    update(s => {
      const sorted = addDrink(s.drinks, withDrinkDuration({ ...preset, startTime }, duration));
      s.drinks = sorted.drinks;
      return sorted.order;
    });
  } else if (action === 'meal') update(s => s.meals.push({ time: now(), tier: 'full' }));
  else if (action === 'reading') update(s => s.calibration.readings.push({ time: now(), value: 0, error: null }));
  else if (action === 'expand-drinks') { expandedDrinks = new Set(state.drinks.map((_, i) => i)); render(); }
  else if (action === 'collapse-drinks') { expandedDrinks.clear(); render(); }
  else if (action === 'duplicate-drink') update(s => {
    const sorted = duplicateDrink(s.drinks, index);
    s.drinks = sorted.drinks;
    return sorted.order;
  });
  else if (action === 'remove-drink') update(s => {
    const order = s.drinks.map((_, i) => i).filter(i => i !== index);
    s.drinks.splice(index, 1);
    return order;
  });
  else if (action === 'remove-meal') update(s => s.meals.splice(index, 1));
  else if (action === 'remove-reading') update(s => s.calibration.readings.splice(index, 1));
  else if (action === 'remove-history' && confirm('Delete this archived calibration?')) update(s => s.history.splice(index, 1));
  else if (action === 'clear-session' && confirm('Clear all drinks and meals?')) update(s => { s.drinks = []; s.meals = []; return []; });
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
      persist(imported, true); expandedDrinks.clear();
      try { recalculate(); message('Backup imported. Simulation updated.'); }
      catch (error) { message(`Backup imported, but simulation failed: ${error.message}`); }
      render();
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
  update(s => {
    if (path[0] === 'drinks' && path[2] === 'startTime') {
      const sorted = changeDrinkStart(s.drinks, Number(path[1]), value);
      s.drinks = sorted.drinks;
      return sorted.order;
    }
    if (path[0] === 'drinks' && path[2] === 'duration') {
      s.drinks[path[1]] = withDrinkDuration(s.drinks[path[1]], value);
      return;
    }
    let object = s;
    for (const key of path.slice(0, -1)) object = object[key];
    object[path.at(-1)] = value;
  });
});
document.addEventListener('toggle', event => {
  const details = event.target;
  if (!details.isConnected || !details.matches('.drink-entry')) return;
  const index = Number(details.dataset.drinkIndex);
  if (details.open) expandedDrinks.add(index);
  else expandedDrinks.delete(index);
}, true);
let chartIndex = 0;
function showChartPoint(svg, index) {
  const steps = Number(svg.dataset.steps);
  chartIndex = Math.max(0, Math.min(steps, Math.round(index)));
  const point = result.points[chartIndex], cursor = svg.querySelector('#chart-cursor');
  const position = 40 + chartIndex * 660 / steps;
  cursor.setAttribute('x1', position);
  cursor.setAttribute('x2', position);
  cursor.setAttribute('visibility', 'visible');
  const info = document.querySelector('#chart-info');
  info.textContent = `${clock(point.time)} · ${trio(point)} ‰`;
  info.hidden = false;
  const width = svg.getBoundingClientRect().width, half = info.offsetWidth / 2;
  info.style.left = `${Math.max(half, Math.min(width - half, position / 720 * width))}px`;
}
function chartPointer(event) {
  const svg = event.target.closest('#bac-chart');
  if (!svg || !result) return;
  const rect = svg.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width * 720;
  showChartPoint(svg, (x - 40) / 660 * Number(svg.dataset.steps));
}
function hideChartInfo() {
  const cursor = document.querySelector('#chart-cursor'), info = document.querySelector('#chart-info');
  if (cursor && info) { cursor.setAttribute('visibility', 'hidden'); info.hidden = true; }
}
document.addEventListener('pointermove', chartPointer);
document.addEventListener('pointerdown', event => {
  if (event.target.closest('#bac-chart')) { chartPointer(event); return; }
  hideChartInfo();
});
document.addEventListener('pointerout', event => {
  const svg = event.target.closest('#bac-chart');
  if (!svg || event.pointerType === 'touch' || svg.contains(event.relatedTarget) || document.activeElement === svg) return;
  hideChartInfo();
});
document.addEventListener('keydown', event => {
  if (!event.target.matches('#bac-chart') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const steps = Number(event.target.dataset.steps);
  showChartPoint(event.target, event.key === 'Home' ? 0 : event.key === 'End' ? steps : chartIndex + (event.key === 'ArrowRight' ? 1 : -1));
});
if (state.drinks.length && !storageBlocked) {
  try { recalculate(); }
  catch (error) { message(`Saved session loaded, but simulation failed: ${error.message}`); }
}
render();
setupUpdates({
  serviceWorker: navigator.serviceWorker,
  checkButton: document.querySelector('#check-updates'),
  applyButton: document.querySelector('#apply-update'),
  status: document.querySelector('#update-status'),
  lifecycle: document,
  connectivity: window,
  isOnline: () => navigator.onLine,
  confirmUpdate: () => confirm('Apply the update and reload? Unsaved edits in this tab will be lost.'),
  reload: () => location.reload()
});

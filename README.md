# BAC Model

An offline-first, educational BAC modeling PWA. **Do not use it to decide whether to drive, work, or undertake any safety-critical activity.** Estimates are not measurements and do not establish sobriety, impairment, or legal compliance. This model has not been clinically validated.

## Run and test

Node.js is needed only for tests. There are no runtime dependencies.

```sh
npm test
python3 -m http.server 8000
```

Open `http://localhost:8000/`. Service workers require localhost or HTTPS. For deployment, publish this directory on an HTTPS static host. Open it once online and allow the service worker to install before using it offline. Home-screen installation is browser-dependent; on iOS, use Safari's Share → Add to Home Screen. When changing app assets, increment the cache version in `sw.js` so existing installations receive the update.

The app checks for updates when opened, when connectivity returns, and periodically when it becomes visible. Use **Check for updates** to check manually. When a new offline version is ready, **Update now** asks for confirmation before reloading; save any in-progress edits first. Other open tabs offer their own reload instead of reloading automatically. A downloaded update can be applied offline. The previous version did not include these controls: to receive this first update, open the old app while online and allow time for the download, then close all app tabs or home-screen windows and reopen it.

## Use

1. Review the profile and priors. A blank TBW mean uses the body-fat formula when body fat is supplied, otherwise the selected Watson equation; a blank relative SD uses the corresponding default. Relative SD is entered as a fraction (for example, `0.115` for 11.5%).
2. Add drinks with the quick presets. Beer and wine default to 30 minutes and a shot to 1 minute; expand a drink to edit its duration or finish time, duplicate it after its finish, or remove it. Drinks display newest first but are stored chronologically. Times must be `HH:MM`; dates are not stored, so edited and newly added times are placed on the day nearest their prior time or the latest drink. Review ordering carefully, especially for gaps over 12 hours. Sessions must span less than 24 hours. An instantaneous drink uses duration zero or equal start and finish times. Enter meals in chronological order; a backward time rolls into the next day. A meal can affect a drink before or after it within the configured window. If multiple meals apply, the latest matching meal is used.
3. The simulation runs after edits; the dashboard also has a manual rerun button. Choose lower and upper percentiles in 0.5-point increments (0–49.5 and 50.5–100); the middle value remains p50. The default is p2.5–p97.5, and the last valid selection is stored with the session and backup. The model projects 24 hours from the first drink at 10-minute intervals. The chart initially spans at least five hours and expands to show the modeled activity; hover or touch it, or focus it and use the arrow keys, to inspect values. The bubble shows time and lower / p50 / upper BAC values. Tap or click elsewhere to dismiss the values. Dots mark drink start times; a purple “Now” line tracks the current time only when it falls within the existing chart range. Current-clock output and the line assume the session began in the previous 24 hours. **The app stores no dates and cannot verify that assumption.** A clearance percentile outside the horizon is shown as “Beyond 24h”; if a threshold is never reached, its clearance is shown at peak.
4. For calibration, enter one experiment, review flags, and archive valid pairs. A per-reading device error overrides the experiment-wide custom error, which overrides OIML defaults. Custom errors are absolute MPE values in the selected input unit, not standard deviations. Changing the unit reinterprets existing numeric entries; it does not convert them.
5. Export a JSON backup from Profile & Backup to move data between devices. Import replaces all current data only after validation and confirmation. Browser storage can be deleted or evicted. Backups contain personal information and should be protected.

New profiles use population-based examples, not personal measurements: the default male-equation weight of 90.7 kg and height of 175.3 cm are rounded conversions of the CDC's reported approximate U.S. adult male averages (200 lb and 5 ft 9 in, [NHANES 2015–2018](https://stacks.cdc.gov/view/cdc/100478/cdc_100478_DS1.pdf)). The default age of 39 is the rounded [2020 U.S. total-population median age of 38.8](https://www2.census.gov/programs-surveys/decennial/2020/data/demographic-and-housing-characteristics-file/population-pyramid-visualization/nation-populationpyramid-2000-2010-2020.csv), not an adult-only or male-specific median. These independent population statistics do not describe an actual person; users must review and edit them. Existing saved profiles are not automatically changed.

## Model and limitations

The test suite expresses examples as Given/When/Then-style behavioral scenarios using Node's built-in test runner. Each simulation samples body water, elimination, dose, absorption, and bioavailability; intake is spread across the actual overlap of each 10-minute interval and a drink's duration. In each interval, gut alcohol present at its start is absorbed before that interval's intake is added. Linear elimination is applied after absorption and bounded at zero.

The selected model interval is not a guarantee or a clinically validated prediction interval. Changing the percentiles changes the share of simulated outcomes shown, not the underlying model's accuracy. The model omits many individual and situational factors, including non-linear low-concentration elimination. Below approximately 0.15 g/L, the linear-to-zero approximation may be inaccurate. Time estimates are resolution-limited to 10-minute steps. Percentiles of peak magnitudes, peak times, and clearance times are computed separately and do not describe the same individual simulation.

Calibration assumes OIML MPE approximates a 95% error interval. The Bayesian formula treats adjacent pairs as independent even though they share a reading; it can therefore overstate precision. It is not a medical or forensic calibration procedure. A 0.015 g/L/h simulation SD floor does not remove this limitation.

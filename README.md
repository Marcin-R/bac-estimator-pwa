# BAC Model

An offline-first, educational BAC modeling PWA. **Do not use it to decide whether to drive, work, or undertake any safety-critical activity.** Estimates are not measurements and do not establish sobriety, impairment, or legal compliance. This model has not been clinically validated.

## Run and test

Node.js is needed only for tests. There are no runtime dependencies.

```sh
npm test
python3 -m http.server 8000
```

Open `http://localhost:8000/`. Service workers require localhost or HTTPS. For deployment, publish this directory on an HTTPS static host. Open it once online and allow the service worker to install before using it offline. Home-screen installation is browser-dependent; on iOS, use Safari's Share → Add to Home Screen. When changing app assets, increment the cache version in `sw.js` so existing installations receive the update.

## Use

1. Review the profile and priors. A blank TBW mean uses the body-fat formula when body fat is supplied, otherwise the selected Watson equation; a blank relative SD uses the corresponding default. Relative SD is entered as a fraction (for example, `0.115` for 11.5%).
2. Add drinks and meals in their respective chronological order. Times must be `HH:MM`. A backward time rolls into the next day; the session must span less than 24 hours. An instantaneous drink uses equal start and finish times. A meal can affect a drink before or after it within the configured window. If multiple meals apply, the latest matching meal is used.
3. Run the simulation on the dashboard. The plot is a 24-hour projection from the first drink, at 10-minute intervals. Current-clock output assumes the session began in the previous 24 hours. **The app stores no dates and cannot verify that assumption.** A clearance percentile outside the horizon is shown as “Beyond 24h”; if a threshold is never reached, its clearance is shown at peak.
4. For calibration, enter one experiment, review flags, and archive valid pairs. A per-reading device error overrides the experiment-wide custom error, which overrides OIML defaults. Custom errors are absolute MPE values in the selected input unit, not standard deviations. Changing the unit reinterprets existing numeric entries; it does not convert them.
5. Export a JSON backup from Profile & Backup to move data between devices. Import replaces all current data only after validation and confirmation. Browser storage can be deleted or evicted. Backups contain personal information and should be protected.

New profiles use population-based examples, not personal measurements: the default male-equation weight of 90.7 kg and height of 175.3 cm are rounded conversions of the CDC's reported approximate U.S. adult male averages (200 lb and 5 ft 9 in, [NHANES 2015–2018](https://stacks.cdc.gov/view/cdc/100478/cdc_100478_DS1.pdf)). The default age of 39 is the rounded [2020 U.S. total-population median age of 38.8](https://www2.census.gov/programs-surveys/decennial/2020/data/demographic-and-housing-characteristics-file/population-pyramid-visualization/nation-populationpyramid-2000-2010-2020.csv), not an adult-only or male-specific median. These independent population statistics do not describe an actual person; users must review and edit them. Existing saved profiles are not automatically changed.

## Model and limitations

The test suite expresses examples as Given/When/Then-style behavioral scenarios using Node's built-in test runner. Each simulation samples body water, elimination, dose, absorption, and bioavailability; intake is spread across the actual overlap of each 10-minute interval and a drink's duration. In each interval, gut alcohol present at its start is absorbed before that interval's intake is added. Linear elimination is applied after absorption and bounded at zero.

The 95% model interval is not a guarantee or a clinically validated prediction interval. The model omits many individual and situational factors, including non-linear low-concentration elimination. Below approximately 0.15 g/L, the linear-to-zero approximation may be inaccurate. Time estimates are resolution-limited to 10-minute steps. Percentiles of peak magnitudes, peak times, and clearance times are computed separately and do not describe the same individual simulation.

Calibration assumes OIML MPE approximates a 95% error interval. The Bayesian formula treats adjacent pairs as independent even though they share a reading; it can therefore overstate precision. It is not a medical or forensic calibration procedure. A 0.015 g/L/h simulation SD floor does not remove this limitation.

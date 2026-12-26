# Changelog

All notable changes to ChartMate. Detailed notes for each release are in
[`RELEASE_NOTES.md`](RELEASE_NOTES.md).

## [Unreleased]

## [0.3.2] — 2026-12-26

### Added
- Files can be dropped on the window.
- Maps coloured by a text column (one colour per category; energy classes from green to red).
- Outfit and JetBrains Mono fonts are bundled: the interface looks the same without a connection.
- PNG files carry their resolution (300/600 dpi), so they are placed at their physical size.

### Changed
- Figures are laid out from the measured size of tick labels, titles and legends: right-hand Y axes, legends and titles no longer overlap or get cut, on screen and in exported files.
- Default columns are chosen from the column names (indoor and outdoor temperature, humidity, energy, measured/simulated pairs).
- Carpet plot on a calendar axis, with missing days left blank; lines are broken at data gaps.
- Calibration indices are written under the title instead of a box over the curves.
- Map colours use the 2nd–98th percentile when outliers would flatten the scale (stated in the legend); density scale without saturation.
- Comfort and T–RH axes leave out the most extreme 0.1 % of long series and state how many samples fall outside.
- Axis titles set automatically follow the plotted column.
- The timestamp column is recognised by its values as well as by its name; full timestamps are preferred to dates. Columns without any value are not proposed.
- Records that are not in time order (one row per building, for example) are proposed as points; the default cluster cell of the map follows the extent of the points.
- Scatter charts with thousands of points are drawn 3 to 5 times faster.

### Fixed
- Deleting a project, chart, MultiPlot or map now waits for the confirmation.
- Opening very large tables no longer closes the application: the rows that fit are shown and re-sampling uses all of them.
- PDF export used Times for every figure and lost subscripts; it now uses the chosen font family.
- Comfort hours are computed from the sampling step instead of counting samples.
- Projects restore their MultiPlot and map; names with `<`, `&` or quotes are shown correctly.
- CSV files in Windows-1252/Latin-1 are read instead of being rejected.
- *1 Week* and *1 Month* windows no longer include one extra day; dates are updated after re-sampling.
- Map PNG export follows the selected resolution.
- Dates written day first (`17/02/2017`) are drawn on a time axis and in time order, not as labels in file order; the time window covers the earliest to the latest date.
- MySQL connections to `localhost` work with servers that listen on 127.0.0.1 only; attempts give up after 10 seconds and the reason of a failure is shown.
- A file that cannot be opened no longer prevents re-sampling of the data already loaded.
- LaTeX tables escape special characters in names and captions.

## [0.3.1] — 2026-11-19

### Changed
- Citation metadata (`CITATION.cff`): author ORCID and affiliation, abstract and release date; the release is archived on Zenodo.
- CI and release workflows run `actions/checkout`, `actions/setup-node` and `actions/upload-artifact` v7 (Node 24).

### Fixed
- `RELEASE_NOTES.md` lists the checksums of the rebuilt v0.3.0 portable assets.

## [0.3.0] — 2026-11-10

### Added
- Readers for ODS, HDF5, netCDF-3/4, MATLAB (v4/v5/v7, v7.3), SAS (`.sas7bdat`, `.xpt` v5/v8), SPSS (`.sav`) and FITS, in the new Tauri-free Rust crate `chartmate-io`.
- Vector PDF export (standard fonts, exact physical size).
- Building-physics figures (carpet, comfort, duration curve, calibration parity) in composite plate slots.
- Selectable row limit with truncation warning; reader notes; load, parse and render timings.
- Min-max decimation for long line series and WebGL for large point clouds.
- *Quantity* setting for calibration: Guideline 14 verdict only for energy/power/demand data.
- Δt for duration curves and exceedance hours derived from the timestamps; irregular sampling flagged.
- Conditions-of-use note for the adaptive comfort models.
- Size and SHA-256 of the data file stored in projects, with a warning when the file changed.
- Reader benchmark and comparison protocol (`bench/`), `CONTRIBUTING.md`, `CITATION.cff`, README *How to Cite*.

### Changed
- Data engine: typed columns end to end, binary transfer to the interface, re-sampling on the table kept in the back end; heavy commands run off the interface thread. Reading 10⁶ rows: 0.23–0.70 s (was 2–6 s).
- Building-physics modules and the statistics table work on typed columns.
- Windows (MinGW) executable embeds the WebView2 loader; `WebView2Loader.dll` is no longer needed next to it.
- Composite plate PNG export at true 300/600 dpi (was 192/384 dpi).

### Removed
- Unused Rust implementation of the Guideline 14 indices (the TypeScript one is used).

### Fixed
- Stack overflow with 10⁵ rows or more in calibration, carpet plot, maps and adaptive comfort.
- Interface freeze while reading large files.
- Full copy of the dataset on every load.
- Editorial statistics recomputed on every interface update.
- Excel dates imported as serial numbers.

## [0.2.0] — 2026-10-30

- Six-tab studio: data engine (Parquet, MySQL, Excel, CSV, re-sampling), Single Canvas, MultiPlot, Maps, Building Physics (carpet plot, adaptive comfort, duration curves, ASHRAE Guideline 14 calibration) and Editorial suite (LaTeX/Markdown/TSV tables, composite plates).

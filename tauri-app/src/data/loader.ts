import { decodeDataset, getColumn, isNumericColumn, rowCount, timeOrder } from './table';
import { dayKey, timeColumn } from '../source';
import { clusterCell } from '../charts/map_utils';
import { detectColumnRoles, isEnergy, isRoomTemperature, isTemperature, suggestUnit } from './column_roles';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { getPanelLetter } from '../core/panels';
import { DEFAULT_PALETTE, state, t } from '../core/state';
import type { DatasetPreview, ParseOptions } from '../core/types';
import { renderApp } from '../ui/render_app';

export function toISODate(str: string): string {
  if (!str) return '';
  const part = str.trim().split(/[ T]/)[0].trim();
  const mISO = part.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (mISO) {
    return `${mISO[1]}-${mISO[2].padStart(2, '0')}-${mISO[3].padStart(2, '0')}`;
  }
  const mEU = part.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (mEU) {
    return `${mEU[3]}-${mEU[2].padStart(2, '0')}-${mEU[1].padStart(2, '0')}`;
  }
  return part;
}

export function calculateTimeframeDates(mode: string) {
  if (!state.dataset || !state.timestampCol) return;
  const tsIdx = state.dataset.columns.indexOf(state.timestampCol);
  if (tsIdx === -1 || rowCount(state.dataset) === 0) return;

  // Earliest and latest date, wherever they are in the file.
  let lo = Infinity, hi = -Infinity;
  for (const ms of timeColumn(state.dataset, tsIdx)) {
    if (ms < lo) lo = ms;
    if (ms > hi) hi = ms;
  }
  if (hi < lo) return;
  const firstDateStr = dayKey(lo);
  const lastDateStr = dayKey(hi);

  if (mode === 'all') {
    state.startDate = firstDateStr;
    state.endDate = lastDateStr;
  } else if (mode === 'day') {
    state.startDate = firstDateStr;
    state.endDate = firstDateStr;
  } else if (mode === 'week') {
    state.startDate = firstDateStr;
    const d = new Date(firstDateStr);
    if (!isNaN(d.getTime())) {
      d.setUTCDate(d.getUTCDate() + 6); // the end day is included
      state.endDate = d.toISOString().split('T')[0];
    } else {
      state.endDate = firstDateStr;
    }
  } else if (mode === 'month') {
    state.startDate = firstDateStr;
    const d = new Date(firstDateStr);
    if (!isNaN(d.getTime())) {
      d.setUTCMonth(d.getUTCMonth() + 1);
      d.setUTCDate(d.getUTCDate() - 1); // the end day is included
      state.endDate = d.toISOString().split('T')[0];
    } else {
      state.endDate = firstDateStr;
    }
  }
}

export async function handleFileSelect() {
  try {
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: 'Supported Datasets',
          extensions: [
            'csv', 'tsv', 'txt', 'dat',                 // delimited text
            'xlsx', 'xlsm', 'xlsb', 'xls', 'ods',       // spreadsheets (Excel, OpenDocument)
            'parquet', 'pq',                            // Apache Parquet
            'h5', 'hdf5', 'he5', 'nc', 'nc4', 'cdf',     // HDF5, netCDF-3/4
            'mat',                                      // MATLAB v4/v5/v7/v7.3
            'sas7bdat', 'xpt', 'sav',                   // SAS, SAS transport, SPSS
            'fits', 'fit', 'fts'                        // FITS tables and 1-D/2-D images
          ]
        },
        { name: 'All Files', extensions: ['*'] }
      ]
    });

    if (selected) {
      await loadFile(selected as string);
    }
  } catch (err) {
    console.warn('Dialog selection fallback', err);
  }
}

export function applyDatasetMetadata(preview: DatasetPreview, resetCanvas: boolean = true) {
  // Always auto-detect Lat/Lon columns if missing or if resetCanvas is true
  const latCandidate = preview.columns.find(c => /(^lat|latitude|latitudine|y_coord|coord_y|gps_lat)/i.test(c.trim()));
  const lonCandidate = preview.columns.find(c => /(^lon|^lng|^long|longitude|longitudine|x_coord|coord_x|gps_lon)/i.test(c.trim()));
  if (latCandidate && (!state.geoLatCol || resetCanvas || !preview.columns.includes(state.geoLatCol))) {
    state.geoLatCol = latCandidate;
  }
  if (lonCandidate && (!state.geoLonCol || resetCanvas || !preview.columns.includes(state.geoLonCol))) {
    state.geoLonCol = lonCandidate;
  }

  if (resetCanvas) {
    if (preview.suggested_ts_col) {
      state.timestampCol = preview.suggested_ts_col;
      state.selectedX = preview.suggested_ts_col;
      state.hasTimestamp = true;
      calculateTimeframeDates('all');
    } else if (preview.columns.length > 0) {
      state.hasTimestamp = false;
      state.timestampCol = '';
      state.timeframeMode = 'all';
      state.startDate = '';
      state.endDate = '';
      state.selectedX = preview.columns[0];
    }

    if (preview.suggested_ts_format) {
      state.timestampFormat = preview.suggested_ts_format;
    }

    // Only numeric series are proposed: text, dates, identifiers and coordinates cannot be plotted.
    const roles = detectColumnRoles(
      preview.columns,
      c => {
        // A column without any value is read as numeric: there is nothing to plot in it.
        const col = getColumn(preview, c);
        return isNumericColumn(col) && col.some(Number.isFinite);
      },
      [state.selectedX, state.geoLatCol, state.geoLonCol]
    );
    const isTemp = isTemperature(roles.indoorTemp);
    const proposed = [...new Set([isTemp ? roles.indoorTemp : '', roles.rh, ...roles.series].filter(Boolean))];

    // Records in no time order (one row per building, say) are points, not a line.
    const chartType = timeOrder(preview, state.selectedX) ? 'scatter' : 'line';
    state.traces = [];
    state.y1Title = state.y2Title = state.y3Title = state.y4Title = '';
    state.xTitle = '';
    for (const ax of ['y1', 'y2', 'y3', 'y4'] as const) {
      state.axisScales[ax] = { title: '', min: null, max: null, decimals: 'auto', majorStep: null, minorStep: null };
    }
    if (proposed.length > 0) {
      state.traces.push({ column: proposed[0], axis: 'y1', chartType, color: '#000000', lineWidth: 2.0, lineDash: 'solid' });
      state.y1Title = proposed[0];
    }
    if (proposed.length > 1) {
      state.traces.push({ column: proposed[1], axis: 'y2', chartType, color: '#0284c7', lineWidth: 1.8, lineDash: rowCount(preview) > 2000 ? 'solid' : 'dash' });
      state.y2Title = proposed[1];
    }

    // Colour of the map: an energy class when the data hold one, else the first numeric series.
    const energyClass = preview.columns.find(c => /^(classe_?energetica|energy_?class|energy_?rating|epc_?(class|rating))$/i.test(c.trim()));
    state.mapColorCol = energyClass ?? proposed[0] ?? '';
    state.mapSizeCol = '';
    const lats = state.geoLatCol ? getColumn(preview, state.geoLatCol) : null;
    if (isNumericColumn(lats)) state.mapClusterGridDeg = clusterCell(lats);

    // MultiPlot panels: one series each.
    for (let i = 0; i < 25; i++) {
      const col = proposed[i % Math.max(1, proposed.length)] || '';
      state.mpPanels[i] = {
        traces: [{ column: col, axis: 'y1', chartType, color: DEFAULT_PALETTE[i % DEFAULT_PALETTE.length], lineWidth: 1.9, lineDash: 'solid' }],
        yTitle: col || `Panel ${getPanelLetter(i)}`,
        y2Title: '',
        y1Min: null,
        y1Max: null,
        y1Decimals: 'auto',
        y1MajorStep: null,
        y1MinorStep: null
      };
    }

    // Building Physics & Editorial Suite defaults
    const first = proposed[0] || '';
    state.carpetState.variableCol = first;
    state.carpetState.zMin = state.carpetState.zMax = null;
    state.comfortState.indoorTempCol = roles.indoorTemp;
    state.comfortState.outdoorTempCol = roles.outdoorTemp || proposed[1] || first;
    state.comfortState.rhCol = roles.rh || proposed[1] || first;

    state.durationState.variableCol = first;
    state.durationState.compareCol = preview.columns.find(c => c.toLowerCase() === `sim_${first.toLowerCase()}`) || '';
    // The temperature thresholds make sense only for a temperature.
    state.durationState.threshold1 = isTemp ? 25 : null;
    state.durationState.threshold2 = isTemp ? 26 : null;

    state.calibState.measuredCol = roles.measured || first;
    state.calibState.simulatedCol = roles.simulated || (isTemp && roles.series.find(c => c !== first && isRoomTemperature(c))) || proposed[1] || first;
    // G14 acceptance criteria apply to energy / demand only.
    state.calibState.quantity = isEnergy(state.calibState.measuredCol) ? 'energy' : 'other';

    // Editorial table: with many columns only the first ones are selected.
    state.editorialState.variables = roles.series.map(c => ({
      column: c,
      selected: roles.series.length <= 12 || proposed.indexOf(c) < 8,
      ...suggestUnit(c)
    }));

    state.editorialState.plateSlots = [
      first,
      proposed[1] || first,
      proposed[2] || first,
      proposed[3] || first
    ];
  }
}

export async function loadFile(path: string, resetCanvas: boolean = true) {
  try {
    state.filePath = path;
    const options: ParseOptions = {
      separator: state.separator === 'auto' ? undefined : state.separator,
      decimal: state.decimal,
      timestamp_col: state.timestampCol || undefined,
      timestamp_format: state.timestampFormat || undefined,
      // 0 = all rows (no limit); the back end applies its default only when no value is sent.
      max_rows: state.rowLimit
    };

    const t0 = performance.now();
    // Binary, column-oriented transfer: numbers arrive as f64 arrays (see data/table.ts).
    const payload = await invoke<ArrayBuffer>('load_dataset', { filePath: path, options });
    const preview = decodeDataset(payload);
    state.loadTiming = {
      parseMs: preview.parse_ms ?? 0,
      totalMs: performance.now() - t0,
      rows: rowCount(preview)
    };
    state.dataset = preview;
    // SHA-256 of the source, stored with the project; computed off the UI thread.
    state.dataFingerprint = null;
    invoke<{ size: number; sha256: string }>('file_fingerprint', { filePath: path })
      .then(fp => { if (state.filePath === path) state.dataFingerprint = fp; })
      .catch(() => { /* fingerprint is optional */ });
    // Datasets are never mutated in place (resampling builds a new one), so a reference is enough;
    // a deep copy doubled memory and cost seconds on 10^6-row files.
    state.rawDatasetBackup = preview;
    state.isResampled = false;
    applyDatasetMetadata(preview, resetCanvas);

    renderApp();
    if (preview.truncated) {
      alert(t(preview.memory_limited ? 'memory_banner' : 'truncation_alert')
        .replace('{shown}', rowCount(preview).toLocaleString())
        .replaceAll('{total}', preview.total_rows.toLocaleString()));
    }
  } catch (err) {
    // The back end has dropped the previous table: re-sampling then works on the rows shown here.
    if (state.rawDatasetBackup) state.rawDatasetBackup.id = undefined;
    if (state.dataset) state.dataset.id = undefined;
    alert(`${t('err_read_file')} ${err}`);
  }
}

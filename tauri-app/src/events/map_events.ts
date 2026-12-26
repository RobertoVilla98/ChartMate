// The browser confirm() is replaced by Tauri with one that returns a promise: this one is awaited.
import { confirm } from '@tauri-apps/plugin-dialog';
import { updateMapChart } from '../charts/map';
import { MAP_PRESETS, state, t } from '../core/state';
import { applyMapConfig, persistProjectsStore, saveMapConfig } from '../data/persistence';
import { renderApp } from '../ui/render_app';

export function attachMapEvents() {
  // Maps Studio Listeners
  document.querySelectorAll('.map-mode-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const mode = (e.currentTarget as HTMLElement).getAttribute('data-mapmode') as any;
      if (mode) {
        state.mapMode = mode;
        renderApp();
      }
    });
  });

  document.getElementById('map-basemap')?.addEventListener('change', (e) => {
    state.mapBasemap = (e.target as HTMLSelectElement).value as any;
    updateMapChart();
  });

  document.getElementById('map-lat-col')?.addEventListener('change', (e) => {
    state.geoLatCol = (e.target as HTMLSelectElement).value;
    renderApp();
  });

  document.getElementById('map-lon-col')?.addEventListener('change', (e) => {
    state.geoLonCol = (e.target as HTMLSelectElement).value;
    renderApp();
  });

  document.getElementById('map-color-col')?.addEventListener('change', (e) => {
    state.mapColorCol = (e.target as HTMLSelectElement).value;
    updateMapChart();
  });

  document.getElementById('map-size-col')?.addEventListener('change', (e) => {
    state.mapSizeCol = (e.target as HTMLSelectElement).value;
    updateMapChart();
  });

  document.getElementById('map-colorscale')?.addEventListener('change', (e) => {
    state.mapColorscale = (e.target as HTMLSelectElement).value as any;
    updateMapChart();
  });

  document.getElementById('map-decimals')?.addEventListener('change', (e) => {
    state.mapDecimals = (e.target as HTMLSelectElement).value as any;
    updateMapChart();
  });

  document.getElementById('map-cluster-toggle')?.addEventListener('change', (e) => {
    state.mapClusterEnabled = (e.target as HTMLInputElement).checked;
    renderApp();
  });

  document.getElementById('map-cluster-agg')?.addEventListener('change', (e) => {
    state.mapClusterAgg = (e.target as HTMLSelectElement).value as any;
    updateMapChart();
  });

  document.getElementById('map-cluster-grid')?.addEventListener('change', (e) => {
    state.mapClusterGridDeg = parseFloat((e.target as HTMLSelectElement).value) || 0.005;
    updateMapChart();
  });

  document.querySelectorAll('.map-preset-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const p = (e.target as HTMLElement).getAttribute('data-mappreset') as keyof typeof MAP_PRESETS | null;
      if (p && MAP_PRESETS[p]) {
        state.mapPreset = p;
        state.mapWidthCm = MAP_PRESETS[p].w;
        state.mapHeightCm = MAP_PRESETS[p].h;
        renderApp();
      }
    });
  });

  document.getElementById('sel-map')?.addEventListener('change', (e) => {
    const mapName = (e.target as HTMLSelectElement).value;
    if (mapName && state.activeProject && state.projectsStore[state.activeProject]?.maps?.[mapName]) {
      applyMapConfig(state.projectsStore[state.activeProject].maps![mapName]);
      renderApp();
    }
  });

  document.getElementById('btn-save-map')?.addEventListener('click', async () => {
    await saveMapConfig(state.activeMap || 'Map_1');
  });

  document.getElementById('btn-new-map')?.addEventListener('click', async () => {
    const newName = prompt(t('prompt_map'), `Map_${Date.now().toString().slice(-3)}`);
    if (newName && newName.trim()) {
      state.activeMap = newName.trim();
      await saveMapConfig(newName.trim());
    }
  });

  document.getElementById('btn-delete-map')?.addEventListener('click', async () => {
    if (!state.activeProject || !state.projectsStore[state.activeProject]?.maps) return;
    if (!await confirm(t('confirm_delete').replace('{name}', state.activeMap))) return;
    delete state.projectsStore[state.activeProject].maps![state.activeMap];
    await persistProjectsStore();
    renderApp();
  });
}

// Fonts are bundled: the interface looks the same without an internet connection.
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import '@fontsource/outfit/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import './style.css';
import { state } from './core/state';
import { loadFile } from './data/loader';
import { fetchProjectsStore } from './data/persistence';
import { attachFileDrop } from './events/data_events';
import { renderApp } from './ui/render_app';

async function initApp() {
  await fetchProjectsStore();
  renderApp();
  attachFileDrop().catch(err => console.warn('File drop not available', err));
}

initApp();

// Development only (removed from production builds): handle for the interface tests.
if (import.meta.env.DEV) {
  Object.assign(window, { __chartmate: { state, loadFile, renderApp } });
}

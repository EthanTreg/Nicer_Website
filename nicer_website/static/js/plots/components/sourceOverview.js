/**
 * Source overview on the plots page: the global HID and long-term light curve
 * of the active (or latest searched) source, with one point per observation.
 * Clicking a point opens that observation; double-clicking adds it to, or
 * removes it from, the comparison group.
 */
import { fetchSourceSummary } from '../service.js';
import {
  GLOBAL_CONFIG,
  POINT_COLOURS,
  globalFigures,
} from '../utils/globalFigures.js';
import {
  getWorkspace,
  onWorkspaceChange,
  openObservationById,
} from './workspace.js';
import { openTheater } from './theater.js';

const DOUBLE_CLICK_MS = 400;

const summary = {
  /** @type {string|null} */
  source: null,
  quality: '',
  /** @type {Array<Object>} */
  observations: [],
};

const elements = {};
let lastClick = { obsId: null, time: 0 };

/**
 * Marker style of an observation from its place in the workspace.
 *
 * @param {string} obsId - Observation ID.
 * @returns {{color: string, size: number, role: string}} Marker style.
 */
function styleOf(obsId) {
  const { active, selected, compare } = getWorkspace();
  if (obsId === active) {
    return { color: POINT_COLOURS.current, size: 13, role: 'active' };
  }
  if (compare.includes(obsId)) {
    return { color: POINT_COLOURS.compare, size: 11, role: 'comparing' };
  }
  if (selected.includes(obsId)) {
    return { color: POINT_COLOURS.selected, size: 10, role: 'selected' };
  }
  return { color: POINT_COLOURS.other, size: 8, role: 'other' };
}

/**
 * Draw (or redraw) both figures from the loaded summary.
 *
 * @returns {void}
 */
function draw() {
  const { hid, lightCurve } = globalFigures(summary.observations, styleOf);
  Plotly.react(elements.hidPlot, hid.data, hid.layout, GLOBAL_CONFIG);
  Plotly.react(
    elements.lightCurvePlot,
    lightCurve.data,
    lightCurve.layout,
    GLOBAL_CONFIG,
  );

  // Plotly.purge drops event handlers, so bind them again after a reset.
  [elements.hidPlot, elements.lightCurvePlot].forEach((plot) => {
    if (plot.dataset.clickBound) return;
    plot.on('plotly_click', handlePointClick);
    plot.dataset.clickBound = 'true';
  });
}

/**
 * Open the clicked observation, or toggle it in the comparison group on a
 * double-click.
 *
 * @param {Object} event - Plotly click event.
 * @returns {void}
 */
function handlePointClick(event) {
  const obsId = event.points?.[0]?.customdata?.[0];
  if (!obsId) return;

  const now = Date.now();
  const isDouble =
    obsId === lastClick.obsId && now - lastClick.time < DOUBLE_CLICK_MS;
  lastClick = { obsId: isDouble ? null : obsId, time: now };

  openObservationById(obsId, summary.quality, { compare: isDouble });
}

/**
 * Show an error under the overview toolbar.
 *
 * @param {string} message - Error message, or '' to hide it.
 * @returns {void}
 */
function setError(message) {
  elements.error.textContent = message;
  elements.error.hidden = !message;
}

/**
 * Fetch the summary for the current source and draw the figures.
 *
 * @returns {Promise<void>} Resolves once drawn or failed.
 */
async function load() {
  const { source, quality } = getWorkspace();
  if (!source) return;

  elements.load.disabled = true;
  elements.load.textContent = 'Loading…';
  setError('');

  try {
    const response = await fetchSourceSummary(source, quality);
    if (response.error) {
      setError(response.error);
      return;
    }
    Object.assign(summary, {
      source,
      quality,
      observations: response.observations,
    });
    elements.count.textContent = `${response.observations.length} OBSERVATIONS`;
    elements.plots.hidden = false;
    elements.theater.hidden = false;
    elements.load.hidden = true;
    draw();
  } catch (error) {
    console.error('Error loading source summary:', error);
    setError('Could not load the source summary.');
  } finally {
    elements.load.disabled = false;
    elements.load.textContent = 'Show global HID';
  }
}

/**
 * Open the LC theater: the comparison group if two or more observations are
 * ticked, otherwise every observation of the source, in time order.
 *
 * @returns {void}
 */
function startTheater() {
  const { compare } = getWorkspace();
  const playlist =
    compare.length > 1
      ? summary.observations.filter((obs) =>
          compare.includes(String(obs.obsId)),
        )
      : summary.observations;
  openTheater(playlist, summary);
}

/**
 * Keep the overview in step with the workspace: show it when there is a
 * source, reset it when the source changes, and recolour its points.
 *
 * @returns {void}
 */
function sync() {
  const { source, quality } = getWorkspace();
  elements.section.hidden = !source;
  if (!source) return;

  if (source !== summary.source || quality !== summary.quality) {
    elements.title.textContent = `SOURCE / ${source}`;
    elements.count.textContent = 'ALL OBSERVATIONS';
    elements.plots.hidden = true;
    elements.theater.hidden = true;
    elements.load.hidden = false;
    setError('');
    if (summary.source) {
      [elements.hidPlot, elements.lightCurvePlot].forEach((plot) => {
        Plotly.purge(plot);
        delete plot.dataset.clickBound;
      });
    }
    Object.assign(summary, { source: null, quality: '', observations: [] });
    return;
  }
  draw();
}

/**
 * Find the overview's elements and bind its handlers.
 *
 * @returns {void}
 */
export function initSourceOverview() {
  const byId = (id) => document.getElementById(id);
  Object.assign(elements, {
    section: byId('source-overview'),
    title: byId('source-overview-title'),
    count: byId('source-overview-count'),
    load: byId('source-overview-load'),
    theater: byId('theater-open'),
    error: byId('source-overview-error'),
    plots: byId('source-overview-plots'),
    hidPlot: byId('global-hid-plot'),
    lightCurvePlot: byId('global-lc-plot'),
  });
  if (!elements.section) return;

  elements.load.addEventListener('click', load);
  elements.theater.addEventListener('click', startTheater);
  onWorkspaceChange(sync);
  sync();
}

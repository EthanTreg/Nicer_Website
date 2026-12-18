/**
 * Plots page workspace: the sidebar (search results, selected observations,
 * the active observation's GTIs and plot options) and the main column (GTI
 * details and per-observation plot blocks).
 *
 * State lives in this module; every change re-renders the affected parts of
 * the page from it.
 */
import { formatValue } from '../utils/obsInfo.js';
import { describeGtis, el, formatMissionTime } from '../utils/format.js';
import { fetchObsData } from '../service.js';
import { requestPlot } from './obsInfo.js';
import { downloadData } from './download.js';

/**
 * @typedef {Object} Observation
 * @property {string} obsId - Observation ID.
 * @property {string} source - Source name.
 * @property {string} quality - Pipeline quality the observation was loaded with.
 * @property {number|null} ra - Right ascension (degrees).
 * @property {number|null} dec - Declination (degrees).
 * @property {number|null} start - Start time (NICER mission time, s).
 * @property {Array<Object>} gtis - One row per GTI, as returned by the server.
 */

// Show a filter box above the results once there are more than this many.
const FILTER_THRESHOLD = 8;

const GTI_COLUMNS = [
  { label: 'GTI', value: (row) => row.gti },
  { label: 'Start (UTC)', value: (row) => formatMissionTime(row.tstartTt) },
  {
    label: 'Duration (s)',
    value: (row) => formatValue(row.tstopTt - row.tstartTt, 0),
  },
  { label: 'Detectors', value: (row) => formatValue(row.ndetsUsed, 0) },
  {
    label: 'Undershoot (s⁻¹)',
    value: (row) => formatValue(row.ushootNetRate, 2),
  },
  {
    label: 'Overshoot (s⁻¹)',
    value: (row) => formatValue(row.oshootNetRate, 3),
  },
  {
    label: '0.5–12 keV rate (s⁻¹)',
    value: (row) => formatValue(row.goodx0P512Rate, 3),
  },
];

const state = {
  /** @type {Map<string, Observation>} */
  observations: new Map(),
  /** @type {string[]} Observation IDs from the latest search. */
  results: [],
  /** @type {string[]} Observation IDs the user has opened, in order. */
  selected: [],
  /** @type {string|null} */
  active: null,
  /** @type {Map<string, Set<number>>} Selected GTIs per observation. */
  selectedGtis: new Map(),
  /** @type {Set<string>} Selected observations ticked to plot together. */
  compare: new Set(),
};

const elements = {};

/** @type {Set<Function>} Called after every render, e.g. by the source overview. */
const listeners = new Set();

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/**
 * Group the server's GTI rows into observations.
 *
 * @param {Array<Object>} rows - GTI rows from `fetchObsData`.
 * @param {string} quality - Quality the rows were fetched with.
 * @returns {Observation[]} Observations, ordered by start time.
 */
function groupObservations(rows, quality) {
  const grouped = new Map();
  rows.forEach((row) => {
    const obsId = String(row.obsId);
    if (!grouped.has(obsId)) {
      grouped.set(obsId, {
        obsId,
        source: row.source,
        quality,
        ra: row.ra,
        dec: row.dec,
        start: row.tstartTt,
        gtis: [],
      });
    }
    grouped.get(obsId).gtis.push(row);
  });
  return [...grouped.values()].sort(
    (a, b) => (a.start ?? 0) - (b.start ?? 0) || a.obsId.localeCompare(b.obsId),
  );
}

// ---------------------------------------------------------------------------
// State changes
// ---------------------------------------------------------------------------

/**
 * Add an observation to the selected list (if needed) and make it active.
 *
 * @param {string} obsId - Observation ID.
 * @returns {void}
 */
function openObservation(obsId) {
  if (!state.selected.includes(obsId)) state.selected.push(obsId);
  state.active = obsId;
  hideError();
  render();
}

/**
 * Remove an observation from the selected list, activating a neighbour.
 *
 * @param {string} obsId - Observation ID.
 * @returns {void}
 */
function closeObservation(obsId) {
  const index = state.selected.indexOf(obsId);
  if (index === -1) return;
  state.selected.splice(index, 1);
  state.compare.delete(obsId);
  if (state.active === obsId) {
    state.active =
      state.selected[Math.min(index, state.selected.length - 1)] ?? null;
  }
  render();
}

/**
 * Add an observation to, or remove it from, the comparison group. Adding an
 * observation also adds it to the selected list.
 *
 * @param {string} obsId - Observation ID.
 * @returns {void}
 */
function toggleCompare(obsId) {
  if (state.compare.has(obsId)) {
    state.compare.delete(obsId);
  } else {
    if (!state.selected.includes(obsId)) state.selected.push(obsId);
    state.compare.add(obsId);
  }
  hideError();
  render();
}

/**
 * Store observations, selecting all their GTIs.
 *
 * @param {Observation[]} observations - Observations to store.
 * @returns {void}
 */
function storeObservations(observations) {
  observations.forEach((observation) => {
    state.observations.set(observation.obsId, observation);
    state.selectedGtis.set(
      observation.obsId,
      new Set(observation.gtis.map((row) => row.gti)),
    );
  });
}

/**
 * Toggle one GTI of the active observation.
 *
 * @param {number} gti - GTI number.
 * @param {boolean} [include] - Force on or off; toggles if omitted.
 * @returns {void}
 */
function toggleGti(gti, include) {
  const selection = state.selectedGtis.get(state.active);
  const shouldInclude = include ?? !selection.has(gti);
  if (shouldInclude) selection.add(gti);
  else selection.delete(gti);
  renderGtiSelection();
}

/**
 * Select or clear every GTI of the active observation.
 *
 * @param {boolean} include - Whether to select (true) or clear (false).
 * @returns {void}
 */
function setAllGtis(include) {
  const observation = state.observations.get(state.active);
  state.selectedGtis.set(
    state.active,
    new Set(include ? observation.gtis.map((row) => row.gti) : []),
  );
  renderGtiSelection();
}

// ---------------------------------------------------------------------------
// Rendering: sidebar
// ---------------------------------------------------------------------------

/**
 * Render the latest search results, applying the filter box.
 *
 * @returns {void}
 */
function renderResults() {
  const { resultsList, resultsEmpty, resultsCount, resultsFilter } = elements;
  const filter = resultsFilter.value.trim();

  resultsList.replaceChildren();
  resultsCount.textContent = state.results.length
    ? String(state.results.length)
    : '';
  resultsEmpty.hidden = state.results.length > 0;
  resultsFilter.hidden = state.results.length <= FILTER_THRESHOLD;

  state.results
    .filter((obsId) => obsId.includes(filter))
    .forEach((obsId) => {
      const observation = state.observations.get(obsId);
      const button = el('button', {
        className: 'plots-list__button',
        attrs: { type: 'button', 'data-obs-id': obsId },
      });
      button.append(
        el('span', { className: 'plots-list__primary', text: obsId }),
        el('span', {
          className: 'plots-list__secondary',
          text: `${formatMissionTime(observation.start).slice(0, 10)} · ${
            observation.gtis.length
          } GTI${observation.gtis.length === 1 ? '' : 's'}`,
        }),
      );
      if (state.selected.includes(obsId)) {
        button.classList.add('is-selected');
      }
      const item = el('li', { className: 'plots-list__item' });
      item.append(button);
      resultsList.append(item);
    });
}

/**
 * Render the selected observations list.
 *
 * @returns {void}
 */
function renderSelected() {
  const { selectedList, selectedPanel } = elements;

  selectedList.replaceChildren();
  selectedPanel.hidden = state.selected.length === 0;

  state.selected.forEach((obsId) => {
    const observation = state.observations.get(obsId);
    const item = el('li', { className: 'plots-list__item' });
    const button = el('button', {
      className: 'plots-list__button',
      attrs: { type: 'button', 'data-obs-id': obsId },
    });
    button.append(
      el('span', { className: 'plots-list__primary', text: obsId }),
      el('span', {
        className: 'plots-list__secondary',
        text: observation.source,
      }),
    );
    if (obsId === state.active) {
      button.classList.add('is-active');
      button.setAttribute('aria-current', 'true');
    }
    const compare = el('input', {
      className: 'plots-list__compare',
      attrs: {
        type: 'checkbox',
        'data-compare': obsId,
        'aria-label': `Compare ${obsId}`,
        title: 'Plot together with the other ticked observations',
      },
    });
    compare.checked = state.compare.has(obsId);
    const remove = el('button', {
      className: 'plots-list__remove',
      text: '×',
      attrs: {
        type: 'button',
        'data-remove': obsId,
        'aria-label': `Remove ${obsId}`,
      },
    });
    item.append(compare, button, remove);
    selectedList.append(item);
  });
}

/**
 * Render the active observation's metadata and GTI chips.
 *
 * @returns {void}
 */
function renderActive() {
  const { activePanel, activeTitle, activeMeta, gtiChips } = elements;
  const observation = state.observations.get(state.active);

  activePanel.hidden = !observation;
  if (!observation) return;

  activeTitle.textContent = observation.obsId;

  const isComparing = state.compare.size > 1;
  elements.compareNote.hidden = state.compare.size === 0;
  elements.compareText.textContent = isComparing
    ? `Plot compares ${state.compare.size} ticked observations, each with ` +
      'its own GTI selection.'
    : 'Tick one more observation to compare.';
  elements.plotSubmit.textContent = isComparing ? 'Plot comparison' : 'Plot';

  const meta = [
    ['Source', observation.source],
    ['Start (UTC)', formatMissionTime(observation.start)],
    ['RA (°)', formatValue(observation.ra, 4)],
    ['Dec (°)', formatValue(observation.dec, 4)],
    ['GTIs', observation.gtis.length],
    ['Quality', formatValue(observation.quality, null)],
  ];
  activeMeta.replaceChildren(
    ...meta.flatMap(([term, value]) => [
      el('dt', { className: 'plots-meta__term', text: term }),
      el('dd', { className: 'plots-meta__value', text: value }),
    ]),
  );

  gtiChips.replaceChildren(
    ...observation.gtis.map((row) =>
      el('button', {
        className: 'plots-chip',
        text: row.gti,
        attrs: {
          type: 'button',
          'data-gti': row.gti,
          'aria-label': `GTI ${row.gti}`,
        },
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Rendering: main column
// ---------------------------------------------------------------------------

/**
 * Render the GTI details table for the active observation.
 *
 * @returns {void}
 */
function renderDetails() {
  const { details, detailsTitle, detailsTable } = elements;
  const observation = state.observations.get(state.active);

  details.hidden = !observation;
  if (!observation) return;

  detailsTitle.textContent = `GTI DETAILS / ${observation.obsId}`;

  const header = el('tr');
  header.append(
    el('th', { className: 'data-table__heading', text: 'Plot' }),
    ...GTI_COLUMNS.map(({ label }) =>
      el('th', { className: 'data-table__heading', text: label }),
    ),
  );

  const rows = observation.gtis.map((row) => {
    const tr = el('tr', {
      className: 'gti-table__row',
      attrs: { 'data-obs-id': observation.obsId, 'data-gti': `GTI${row.gti}` },
    });
    const checkbox = el('input', {
      className: 'gti-table__checkbox',
      attrs: {
        type: 'checkbox',
        'data-gti': row.gti,
        'aria-label': `Plot GTI ${row.gti}`,
      },
    });
    const checkboxCell = el('td', { className: 'data-table__cell' });
    checkboxCell.append(checkbox);
    tr.append(
      checkboxCell,
      ...GTI_COLUMNS.map(({ value }) =>
        el('td', { className: 'data-table__cell', text: value(row) }),
      ),
    );
    return tr;
  });

  detailsTable.replaceChildren(header, ...rows);
}

/**
 * Sync the GTI chips, details checkboxes and GTI summary with the selection.
 *
 * @returns {void}
 */
function renderGtiSelection() {
  const selection = state.selectedGtis.get(state.active);
  if (!selection) return;

  elements.gtiChips.querySelectorAll('.plots-chip').forEach((chip) => {
    chip.setAttribute(
      'aria-pressed',
      String(selection.has(Number(chip.dataset.gti))),
    );
  });
  elements.detailsTable
    .querySelectorAll('.gti-table__checkbox')
    .forEach((checkbox) => {
      const isSelected = selection.has(Number(checkbox.dataset.gti));
      checkbox.checked = isSelected;
      checkbox.closest('tr').classList.toggle('is-excluded', !isSelected);
    });

  const total = state.observations.get(state.active).gtis.length;
  elements.gtiSummary.textContent = `${selection.size} of ${total} selected`;
}

/**
 * Show the main column's empty state when there is nothing to show.
 *
 * @returns {void}
 */
function renderEmptyState() {
  elements.mainEmpty.hidden =
    Boolean(state.active) || elements.plotBlocks.children.length > 0;
  elements.plotsSection.hidden = elements.plotBlocks.children.length === 0;
}

/**
 * Re-render the whole workspace from state.
 *
 * @returns {void}
 */
function render() {
  renderResults();
  renderSelected();
  renderActive();
  renderDetails();
  renderGtiSelection();
  renderEmptyState();
  listeners.forEach((listener) => listener());
}

// ---------------------------------------------------------------------------
// Plotting and downloads
// ---------------------------------------------------------------------------

/**
 * Show a validation error under the plot controls.
 *
 * @param {string} message - Error message.
 * @returns {void}
 */
function showError(message) {
  elements.plotError.textContent = message;
  elements.plotError.hidden = false;
}

/**
 * Hide the plot controls' validation error.
 *
 * @returns {void}
 */
function hideError() {
  elements.plotError.hidden = true;
}

/**
 * Read the background screening options from the plot controls.
 *
 * @returns {{applyScreening: boolean, screeningParams: Object}} Options.
 */
function readScreening() {
  const form = elements.plotForm;
  return {
    applyScreening: form.elements.applyScreening.checked,
    screeningParams: {
      EnergyLow: Number(form.elements.screeningEnergyLow.value),
      EnergyHigh: Number(form.elements.screeningEnergyHigh.value),
      MinBadChannels: Number(form.elements.screeningMinBadChannels.value),
    },
  };
}

/**
 * Build (replacing any previous one with the same key) a plot block.
 *
 * @param {string} key - Identifies the block, e.g. an observation ID.
 * @param {string} title - Block heading.
 * @param {string[]} details - Summary shown under the heading.
 * @returns {jQuery} The new block, with an empty `.plots-grid`.
 */
function createPlotBlock(key, title, details) {
  elements.plotBlocks
    .querySelector(`.plot-block[data-block="${key}"]`)
    ?.remove();

  const block = el('article', {
    className: 'plot-block',
    attrs: { 'data-block': key },
  });
  const header = el('header', { className: 'plot-block__header' });
  const heading = el('div');
  heading.append(
    el('h3', { className: 'plot-block__title', text: title }),
    el('p', { className: 'plot-block__meta', text: details.join(' · ') }),
  );
  const remove = el('button', {
    className: 'plots-button plots-button--small plot-block__remove',
    text: 'Remove',
    attrs: { type: 'button', 'data-remove-block': key },
  });
  header.append(heading, remove);
  block.append(header, el('div', { className: 'plots-grid' }));

  elements.plotBlocks.prepend(block);
  renderEmptyState();
  block.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return $(block);
}

/**
 * Describe an observation's GTIs for a plot block.
 *
 * @param {number[]} gtis - GTI numbers.
 * @returns {string} E.g. "GTIs 0–3".
 */
function gtiLabel(gtis) {
  return `GTI${gtis.length === 1 ? '' : 's'} ${describeGtis(gtis)}`;
}

/**
 * Selected GTIs of an observation, in order.
 *
 * @param {string} obsId - Observation ID.
 * @returns {number[]} GTI numbers.
 */
function selectedGtisOf(obsId) {
  return [...state.selectedGtis.get(obsId)].sort((a, b) => a - b);
}

/**
 * Plot the ticked observations together, each with its selected GTIs.
 *
 * @param {string[]} plotTypes - Plot types to request.
 * @param {Object} screening - Background screening options.
 * @returns {Promise<void>} Resolves once every plot has rendered or failed.
 */
async function plotComparison(plotTypes, screening) {
  const obsIds = state.selected.filter((obsId) => state.compare.has(obsId));
  const observations = obsIds.map((obsId) => state.observations.get(obsId));
  const empty = obsIds.find((obsId) => state.selectedGtis.get(obsId).size === 0);

  if (empty) {
    showError(`Select at least one GTI of ${empty}.`);
    return;
  }
  if (new Set(observations.map(({ quality }) => quality)).size > 1) {
    showError('Compare observations searched with the same quality.');
    return;
  }
  hideError();

  const details = obsIds.map(
    (obsId) => `${obsId} (${gtiLabel(selectedGtisOf(obsId))})`,
  );
  if (observations[0].quality) details.push(observations[0].quality);
  if (screening.applyScreening) details.push('background screening');

  const key = `compare-${obsIds.join('-')}`;
  const $block = createPlotBlock(key, 'Comparison', details);
  const request = obsIds.map((obsId) => ({
    obsId,
    gtiQuery: selectedGtisOf(obsId).join(','),
  }));

  await Promise.all(
    plotTypes.map((plotType) =>
      requestPlot(key, '', plotType, $block, {
        ...screening,
        quality: observations[0].quality,
        observations: request,
      }),
    ),
  );
}

/**
 * Plot the checked plot types for the active observation's selected GTIs.
 *
 * @param {SubmitEvent} event - The plot form's submit event.
 * @returns {Promise<void>} Resolves once every plot has rendered or failed.
 */
async function handlePlotSubmit(event) {
  event.preventDefault();
  const observation = state.observations.get(state.active);
  if (!observation) return;

  const plotTypes = [
    ...elements.plotForm.querySelectorAll('input[name="plotTypes"]:checked'),
  ].map((input) => input.value);

  if (plotTypes.length === 0) {
    showError('Select at least one plot type.');
    return;
  }

  const screening = readScreening();
  if (state.compare.size > 1) {
    await plotComparison(plotTypes, screening);
    return;
  }

  const gtis = selectedGtisOf(observation.obsId);
  if (gtis.length === 0) {
    showError('Select at least one GTI.');
    return;
  }
  hideError();

  const details = [observation.source, gtiLabel(gtis)];
  if (observation.quality) details.push(observation.quality);
  if (screening.applyScreening) details.push('background screening');
  const $block = createPlotBlock(
    observation.obsId,
    observation.obsId,
    details,
  );

  await Promise.all(
    plotTypes.map((plotType) =>
      requestPlot(observation.obsId, gtis.join(','), plotType, $block, {
        ...screening,
        quality: observation.quality,
      }),
    ),
  );
}

/**
 * Download the active observation, or just its selected GTIs.
 *
 * @returns {void}
 */
function handleDownload() {
  const observation = state.observations.get(state.active);
  if (!observation) return;

  const gtis = [...state.selectedGtis.get(observation.obsId)];
  if (gtis.length === 0) {
    showError('Select at least one GTI.');
    return;
  }
  hideError();

  if (gtis.length === observation.gtis.length) {
    downloadData('obs', observation.obsId, null, null, observation.quality);
  } else {
    downloadData(
      'gti',
      observation.obsId,
      null,
      gtis.sort((a, b) => a - b),
      observation.quality,
    );
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Show the results of an observation or source search. An observation
 * search opens its observation straight away.
 *
 * @param {Array<Object>} rows - GTI rows returned by `fetchObsData`.
 * @param {string} quality - Quality the search used.
 * @returns {void}
 */
export function showSearchResults(rows, quality) {
  const observations = groupObservations(rows, quality);

  storeObservations(observations);
  state.results = observations.map(({ obsId }) => obsId);
  elements.resultsFilter.value = '';
  elements.resultsTitle.textContent =
    new Set(observations.map(({ source }) => source)).size === 1
      ? observations[0].source
      : 'Results';

  if (observations.length === 1) openObservation(observations[0].obsId);
  else render();
}

/**
 * Open an observation by ID, loading it first if no search has returned it.
 *
 * @param {string} obsId - Observation ID.
 * @param {string} quality - Quality to load it with.
 * @param {Object} [options={}] - Options.
 * @param {boolean} [options.compare=false] - Toggle it in the comparison group
 *   instead of making it active.
 * @returns {Promise<void>} Resolves once the observation is open.
 */
export async function openObservationById(
  obsId,
  quality,
  { compare = false } = {},
) {
  if (!state.observations.has(obsId)) {
    const response = await fetchObsData(true, quality, { obsId: Number(obsId) });
    if (response.error || !response.data?.length) {
      showError(response.error || `No data found for ${obsId}.`);
      return;
    }
    storeObservations(groupObservations(response.data, quality));
  }
  if (compare) toggleCompare(obsId);
  else openObservation(obsId);
}

/**
 * Read-only view of the workspace state.
 *
 * @returns {{active: (string|null), selected: string[], compare: string[],
 *   source: (string|null), quality: string}} The active and selected
 *   observations, the comparison group, and the active (or latest search's)
 *   source and quality.
 */
export function getWorkspace() {
  const reference =
    state.observations.get(state.active) ??
    state.observations.get(state.results[0]);
  return {
    active: state.active,
    selected: [...state.selected],
    compare: state.selected.filter((obsId) => state.compare.has(obsId)),
    source: reference?.source ?? null,
    quality: reference?.quality ?? '',
  };
}

/**
 * Call a function after every workspace change.
 *
 * @param {Function} listener - Called with no arguments.
 * @returns {void}
 */
export function onWorkspaceChange(listener) {
  listeners.add(listener);
}

/**
 * Find the workspace elements and bind its event handlers.
 *
 * @returns {void}
 */
export function initWorkspace() {
  const byId = (id) => document.getElementById(id);
  Object.assign(elements, {
    resultsTitle: byId('results-title'),
    resultsCount: byId('results-count'),
    resultsFilter: byId('results-filter'),
    resultsList: byId('results-list'),
    resultsEmpty: byId('results-empty'),
    selectedPanel: byId('selected-panel'),
    selectedList: byId('selected-list'),
    activePanel: byId('active-panel'),
    activeTitle: byId('active-title'),
    activeMeta: byId('active-meta'),
    gtiChips: byId('gti-chips'),
    gtiSummary: byId('gti-summary'),
    plotForm: byId('plot-form'),
    plotSubmit: byId('plot-submit'),
    compareNote: byId('compare-note'),
    compareText: byId('compare-text'),
    plotError: byId('plot-error'),
    screeningFields: byId('screening-fields'),
    details: byId('gti-details'),
    detailsTitle: byId('gti-details-title'),
    detailsTable: byId('gti-details-table'),
    plotsSection: byId('plot-blocks-section'),
    plotBlocks: byId('plot-blocks'),
    mainEmpty: byId('workspace-empty'),
  });
  if (!elements.plotForm) return;

  elements.resultsFilter.addEventListener('input', renderResults);

  elements.resultsList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-obs-id]');
    if (button) openObservation(button.dataset.obsId);
  });

  elements.selectedList.addEventListener('change', (event) => {
    const compare = event.target.closest('[data-compare]');
    if (compare) toggleCompare(compare.dataset.compare);
  });

  elements.selectedList.addEventListener('dblclick', (event) => {
    const button = event.target.closest('.plots-list__button');
    if (button) toggleCompare(button.dataset.obsId);
  });

  byId('compare-clear').addEventListener('click', () => {
    state.compare.clear();
    render();
  });

  elements.selectedList.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove]');
    if (remove) {
      closeObservation(remove.dataset.remove);
      return;
    }
    const button = event.target.closest('[data-obs-id]');
    if (button) openObservation(button.dataset.obsId);
  });

  elements.gtiChips.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-gti]');
    if (chip) toggleGti(Number(chip.dataset.gti));
  });

  document
    .querySelectorAll('[data-gti-select]')
    .forEach((button) =>
      button.addEventListener('click', () =>
        setAllGtis(button.dataset.gtiSelect === 'all'),
      ),
    );

  elements.detailsTable.addEventListener('change', (event) => {
    const checkbox = event.target.closest('.gti-table__checkbox');
    if (checkbox) toggleGti(Number(checkbox.dataset.gti), checkbox.checked);
  });

  elements.plotForm.elements.applyScreening.addEventListener(
    'change',
    (event) => {
      elements.screeningFields.hidden = !event.target.checked;
    },
  );
  elements.plotForm.addEventListener('submit', handlePlotSubmit);
  document
    .getElementById('download-active')
    .addEventListener('click', handleDownload);

  elements.plotBlocks.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove-block]');
    if (!remove) return;
    remove.closest('.plot-block').remove();
    renderEmptyState();
  });

  render();
}


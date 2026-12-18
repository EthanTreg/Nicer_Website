import {dropdowns, getSelectedQuality} from './utils/utils.js';
import {initWorkspace, showSearchResults} from './components/workspace.js';
import {initSourceOverview} from './components/sourceOverview.js';
import {initTheater} from './components/theater.js';
import {fetchGraphPlots} from './components/graph.js';
import {combineAndPlotGTIs, fetchGTIPlot} from './components/gtiPlots.js';
import {loadPartialObs} from './components/dropdowns.js';
import {downloadData} from './components/download.js';
import {initSynchronizedSelection, updateAllSelections} from './components/syncSelection.js';
import {diagnosePlotlyGraphs, initInteractiveLinking} from './components/interactiveLinking.js';
import {initGTICrossLinking} from './components/gtiCrossLinking.js';
import {completeOperation, errorOperation, startOperation, StatusBar,} from './components/statusBar.js';
import {fetchObsData} from './service.js';
import {decodeBase64Url} from "./components/urlState.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const PLOT_SELECTOR = '.js-plotly-plot';
const LINKED_ATTRIBUTE = 'data-interactive-linking';

const REQUEST_PARAM_PREFIX = 'req';
const REQUEST_REPLAY_DELAY_MS = 600;

const INTERACTIVE_INIT_DELAY_MS = 500;
const INTERACTIVE_RETRY_DELAY_MS = 500;
const PLOT_AJAX_URL_FRAGMENTS = ['plot_data', 'fetch_plot'];

const LOAD_OBS_STATUS_ID = 'load-obs-data';

const WELCOME_MESSAGE = 'Welcome to NASA NICER Interactive Analysis!';
const WELCOME_DELAY_MS = 200;
const WELCOME_DURATION_MS = 4000;
const ADD_OBS_OPTION_CLASS = 'add-obs-option';

/**
 * Search inputs that populate a dropdown of partial matches as the user types.
 *
 * @type {Array<{input: string, isObsSearch: boolean, dropdown: string}>}
 */
const AUTOCOMPLETE_FIELDS = [
  { input: '#observation-search', isObsSearch: true, dropdown: '#obs-id-dropdown' },
  { input: '#source-search', isObsSearch: false, dropdown: '#source-name-dropdown' },
];

/**
 * Buttons that show/hide another element when clicked (button selector -> target selector).
 *
 * @type {Object.<string, string>}
 */
const TOGGLE_BUTTONS = {
  '#advance-search-btn': '#advanced-search',
};

// ---------------------------------------------------------------------------
// Small generic helpers
// ---------------------------------------------------------------------------

/**
 * Resolve after the given number of milliseconds.
 *
 * @param {number} ms - Delay in milliseconds.
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Compare two strings "naturally", so 'req2' sorts before 'req10'.
 *
 * @param {string} a - First string.
 * @param {string} b - Second string.
 * @returns {number} Negative, zero, or positive, as for `Array.prototype.sort`.
 */
function compareNatural(a, b) {
  return a.localeCompare(b, undefined, { numeric: true });
}

// ---------------------------------------------------------------------------
// Replaying stored requests from the URL (?req1=graph|...&req2=gti|...)
// ---------------------------------------------------------------------------

/**
 * @typedef {Object} StoredRequest
 * @property {string} type - Request kind: 'graph' or 'gti'.
 * @property {string} data - URL-encoded form data for the request.
 */

/**
 * Handlers for each stored request type. `isFirst` is true for the first
 * request in the URL, which `fetchGraphPlots` uses as its first argument.
 *
 * @type {Object.<string, (event: Object, isFirst: boolean) => void>}
 */
const STORED_REQUEST_HANDLERS = {
  graph: (event, isFirst) => fetchGraphPlots(isFirst, event),
  gti: (event) => fetchGTIPlot(event),
};

/**
 * Parse a stored request of the form `<type>|<data>` (data optionally
 * prefixed with `b64:` to indicate base64url encoding).
 *
 * @param {string|null} rawValue - The raw query-parameter value.
 * @returns {StoredRequest|null} The parsed request, or null if malformed/undecodable.
 */
function parseStoredRequest(rawValue) {
  if (!rawValue) return null;

  const pipeIndex = rawValue.indexOf('|');
  if (pipeIndex === -1) return null;

  const type = rawValue.substring(0, pipeIndex);
  let data = rawValue.substring(pipeIndex + 1);

  if (data.startsWith('b64:')) {
    try {
      data = decodeBase64Url(data.substring(4));
    } catch (error) {
      console.error('Failed to decode stored request data', error);
      return null;
    }
  }
  return { type, data };
}

/**
 * Build a fake submit event whose `target` is a hidden form containing the
 * stored request's fields plus the page's CSRF token, so it can be passed to
 * handlers that expect a real form submission.
 *
 * @param {string} data - URL-encoded form data.
 * @returns {{preventDefault: Function, target: HTMLFormElement}} The mock event.
 */
function buildMockEvent(data) {
  const $form = $('<form>');
  const csrfToken = $("input[name='csrfmiddlewaretoken']").val();
  const fields = [...new URLSearchParams(data).entries(), ['csrfmiddlewaretoken', csrfToken]];

  fields.forEach(([name, value]) => {
    $('<input>', { type: 'hidden', name, value }).appendTo($form);
  });

  return { preventDefault: () => {}, target: $form[0] };
}

/**
 * Replay every `req*` request stored in the URL, in natural order, pausing
 * briefly between requests so they don't all hit the server at once.
 *
 * @param {URLSearchParams} urlParams - The page's query parameters.
 * @returns {Promise<void>} Resolves once every stored request has been dispatched.
 */
async function replayStoredRequests(urlParams) {
  const keys = [...urlParams.keys()]
    .filter((key) => key.startsWith(REQUEST_PARAM_PREFIX))
    .sort(compareNatural);

  for (const [index, key] of keys.entries()) {
    const request = parseStoredRequest(urlParams.get(key));
    if (!request) continue;

    const handler = STORED_REQUEST_HANDLERS[request.type];
    if (handler) handler(buildMockEvent(request.data), index === 0);

    await delay(REQUEST_REPLAY_DELAY_MS);
  }
}

// ---------------------------------------------------------------------------
// Interactive plot features (selection sync, linking, GTI cross-linking)
// ---------------------------------------------------------------------------

let interactiveInitTimer = null;

/**
 * Get every Plotly plot element currently in the document.
 *
 * @returns {Array<Element>} The plot elements.
 */
function getPlots() {
  return Array.from(document.querySelectorAll(PLOT_SELECTOR));
}

/**
 * Initialize the interactive plot features, unless they're already set up.
 *
 * @param {Object} [options={}] - Options.
 * @param {boolean} [options.refreshSelections=false] - Also refresh existing
 *   selections (used on the retry attempt).
 * @returns {boolean} True if there are plots and features are (now) initialized;
 *   false if Plotly or any plots are missing, so the caller may retry.
 */
function initializeInteractiveFeatures({ refreshSelections = false } = {}) {
  if (typeof Plotly === 'undefined') {
    console.error('Plotly is not loaded. Cannot initialize interactive features.');
    return false;
  }

  const plots = getPlots();
  if (plots.length === 0) return false;

  if (plots.some((plot) => plot.getAttribute(LINKED_ATTRIBUTE) === 'true')) {
    console.log('Interactive features already initialized, skipping');
    return true;
  }

  initSynchronizedSelection();
  if (refreshSelections) updateAllSelections();
  initInteractiveLinking();
  initGTICrossLinking();
  return true;
}

/**
 * Schedule interactive-feature initialization after plots have had time to
 * render, retrying once if no plots were found. Repeated calls reset the
 * timer, so a burst of plot insertions triggers a single initialization.
 *
 * @returns {void}
 */
function scheduleInteractiveInit() {
  clearTimeout(interactiveInitTimer);

  interactiveInitTimer = setTimeout(() => {
    if (initializeInteractiveFeatures()) return;

    interactiveInitTimer = setTimeout(
      () => initializeInteractiveFeatures({ refreshSelections: true }),
      INTERACTIVE_RETRY_DELAY_MS,
    );
  }, INTERACTIVE_INIT_DELAY_MS);
}

/**
 * Last-resort attempt to enable interactive linking when a user interacts
 * with plots that never got linked. Only ever tries once per page load.
 *
 * @param {string} source - Description of what triggered the attempt (for logging).
 * @returns {void}
 */
function tryLinkingFallback(source) {
  if (window.interactiveLinkingAttempted || getPlots().length < 2) return;

  console.log(`Attempting to initialize interactive linking from ${source}`);
  window.interactiveLinkingAttempted = true;
  initInteractiveLinking();
}

/**
 * Whether a DOM node is, or contains, a Plotly plot element.
 *
 * @param {Node} node - The node to check.
 * @returns {boolean}
 */
function nodeContainsPlot(node) {
  return (
    node.nodeType === Node.ELEMENT_NODE &&
    (node.matches(PLOT_SELECTOR) || node.querySelector(PLOT_SELECTOR) !== null)
  );
}

/**
 * Watch the document for newly inserted plots and schedule interactive
 * initialization when one appears. Replaces the deprecated `DOMNodeInserted`
 * event, and also covers plots rendered from `fetch()` calls (which never
 * trigger jQuery's `ajaxComplete`).
 *
 * @returns {void}
 */
function observePlotInsertions() {
  const observer = new MutationObserver((mutations) => {
    const plotAdded = mutations.some(({ addedNodes }) =>
      Array.from(addedNodes).some(nodeContainsPlot),
    );
    if (plotAdded) scheduleInteractiveInit();
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

/**
 * Wire up everything that enables interactive plot features.
 *
 * @returns {void}
 */
function bindInteractiveFeatureHandlers() {
  $(document).ajaxComplete((event, xhr, settings) => {
    if (PLOT_AJAX_URL_FRAGMENTS.some((fragment) => settings.url.includes(fragment))) {
      scheduleInteractiveInit();
    }
  });

  observePlotInsertions();

  $(document).on('click', PLOT_SELECTOR, function () {
    if (this.getAttribute(LINKED_ATTRIBUTE) !== 'true') {
      tryLinkingFallback('global click handler');
    }
  });

  $(document).on('plotly_direct_click', () => tryLinkingFallback('direct click event'));
}

// ---------------------------------------------------------------------------
// Search form + observation loading
// ---------------------------------------------------------------------------

/**
 * Handle submission of the main search form: fetch observation data for the
 * entered observation ID / source and display it, reporting progress in the
 * status bar.
 *
 * @param {JQuery.SubmitEvent} event - The form submit event.
 * @returns {void}
 */
function handleObsSearchSubmit(event) {
  event.preventDefault();
  startOperation(LOAD_OBS_STATUS_ID, 'Loading observation data...');
  const quality = getSelectedQuality();

  fetchObsData($('#search-type').val() === 'true', quality, {
    obsId: Number($('#observation-search').val()) || null,
    source: $('#source-search').val(),
  })
    .then((response) => {
      if (response.error) {
        console.error(`Error: ${response.error}`);
        errorOperation(LOAD_OBS_STATUS_ID, `Error: ${response.error}`);
        return;
      }
      showSearchResults(response.data, quality);
      completeOperation(LOAD_OBS_STATUS_ID, 'Loaded observation data.');
    })
    .catch((error) => {
      console.error('Error loading observation data:', error);
      errorOperation(LOAD_OBS_STATUS_ID, 'Error loading observation data.');
    });
}

/**
 * Handle submission of the "add observation" form: copy the currently
 * checked options into hidden inputs (replacing any left from a previous
 * submit), then fetch the plots.
 *
 * @param {JQuery.SubmitEvent} event - The form submit event.
 * @returns {void}
 */
// function handleAddObsSubmit(event) {
//   event.preventDefault();
//   const $form = $('#add-obs');
//
//   $form.find(`.${ADD_OBS_OPTION_CLASS}`).remove();
//   $('#options')
//     .find('input:checked')
//     .each(function () {
//       $('<input>', {
//         type: 'hidden',
//         class: ADD_OBS_OPTION_CLASS,
//         name: $(this).attr('name'),
//         value: $(this).val(),
//       }).appendTo($form);
//     });
//
//   fetchGraphPlots(false, event);
// }

/**
 * Bind the search-related forms and their submit handlers.
 *
 * @returns {void}
 */
function bindSearchForms() {
  $('#fetch-obs').on('submit', handleObsSearchSubmit);
  // $('#add-obs').on('submit', handleAddObsSubmit);
}

/**
 * Bind the search inputs' autocomplete dropdowns, the show/hide toggle
 * buttons, the search-type selector, and the quality shortcuts.
 *
 * @returns {void}
 */
function bindSearchControls() {
  AUTOCOMPLETE_FIELDS.forEach(({ input, isObsSearch, dropdown }) => {
    $(input).on('keyup', function () {
      loadPartialObs(isObsSearch, this.value, $(dropdown));
    });
  });

  Object.entries(TOGGLE_BUTTONS).forEach(([button, target]) => {
    $(button).on('click', () => $(target).prop('hidden', (_, hidden) => !hidden));
  });

  $('#search-type').on('change', function () {
    const isObsSearch = $(this).val() === 'true';
    $('#obs-id-dropdown').prop('hidden', !isObsSearch);
    $('#source-name-dropdown').prop('hidden', isObsSearch);
  });

  $('.change-quality').on('click', function () {
    $('#quality-select').val(this.textContent);
  });
}

// ---------------------------------------------------------------------------
// GTI forms + selection
// ---------------------------------------------------------------------------

/**
 * Show or hide a GTI table's "selected GTI actions" depending on whether
 * any of its GTI checkboxes are checked. Bound as a jQuery handler.
 *
 * @this {HTMLInputElement} The GTI checkbox that changed.
 * @returns {void}
 */
function handleGtiCheckboxChange() {
  const $table = $(this).closest('table');
  const hasChecked = $table.find('.gti-table__checkbox:checked').length > 0;
  $table.siblings('.selected-gti-actions').prop('hidden', !hasChecked);
}

/**
 * Bind delegated handlers for GTI plot forms, combined-GTI forms, and GTI
 * checkboxes (which may be added to the page after load).
 *
 * @returns {void}
 */
function bindGtiHandlers() {
  $(document).on('submit', '.fetch-gti', (event) => fetchGTIPlot(event));
  $(document).on('submit', '.combine-gtis', (event) => combineAndPlotGTIs(event));
  $(document).on('change', '.gti-table__checkbox', handleGtiCheckboxChange);
}

// ---------------------------------------------------------------------------
// Downloads
// ---------------------------------------------------------------------------

/**
 * Work out which GTI a download button refers to: its own `data-gti`
 * attribute if present, otherwise the `data-gti` of its table row (with any
 * 'GTI' prefix stripped).
 *
 * @param {JQuery} $button - The clicked download button.
 * @returns {string|number|null} The GTI number, or null if none could be found.
 */
function resolveGtiNumber($button) {
  const fromButton = $button.data('gti');
  if (fromButton !== undefined && fromButton !== '') return fromButton;

  const fromRow = $button.closest('tr').data('gti');
  return fromRow === undefined ? null : String(fromRow).replace('GTI', '');
}

/**
 * Handle a click on a download button: download either a whole observation
 * or a single GTI, depending on the button's `data-type`. Bound as a jQuery handler.
 *
 * @this {HTMLElement} The clicked download button.
 * @returns {void}
 */
function handleDownloadClick() {
  const $button = $(this);
  const dataType = $button.data('type');
  const obsId = $button.data('obs-id');
  const gtiNum = resolveGtiNumber($button);
  const gtis = dataType === 'gti' && gtiNum !== null ? [gtiNum] : null;

  downloadData(dataType, obsId, null, gtis, $('#quality-select').val());
}

/**
 * Handle a click on "download selected GTIs": download every checked GTI in
 * the surrounding observation's table. Bound as a jQuery handler.
 *
 * @this {HTMLElement} The clicked button.
 * @returns {void}
 */
function handleDownloadSelectedGtis() {
  const $table = $(this).closest('.obs-info-container').find('table');
  const obsId = $table.find('tr:first').data('obs-id');
  const selectedGtis = $table
    .find('.gti-table__checkbox:checked')
    .map(function () {
      return String($(this).closest('tr').data('gti')).replace('GTI', '');
    })
    .get();

  if (selectedGtis.length > 0) {
    downloadData('gti', obsId, null, selectedGtis, $('#quality-select').val());
  }
}

/**
 * Bind delegated handlers for the download buttons.
 *
 * @returns {void}
 */
function bindDownloadHandlers() {
  $(document).on('click', '.download-data', handleDownloadClick);
  $(document).on('click', '.download-selected-gtis', handleDownloadSelectedGtis);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Initialize the page: status bar, dropdowns, all event handlers, and any
 * requests stored in the URL.
 *
 * @returns {void}
 */
function init() {
  if (typeof $ === 'undefined') {
    console.error('jQuery is not loaded. Cannot initialize the page.');
    return;
  }

  StatusBar.getInstance();
  dropdowns();

  initWorkspace();
  initSourceOverview();
  initTheater();
  bindSearchForms();
  bindSearchControls();
  bindGtiHandlers();
  bindDownloadHandlers();
  bindInteractiveFeatureHandlers();

  window.diagnosePlotlyGraphs = diagnosePlotlyGraphs;

  setTimeout(() => {
    window.NICEREnhancements?.showNotification(
      WELCOME_MESSAGE,
      'info',
      WELCOME_DURATION_MS,
    );
  }, WELCOME_DELAY_MS);

  replayStoredRequests(new URLSearchParams(window.location.search));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

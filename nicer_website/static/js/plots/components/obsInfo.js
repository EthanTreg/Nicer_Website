import { fetchPlotData } from '../service.js';
import { openCheckboxPopup } from './popup.js';
import { mjdToDate } from '../utils/dateUtils.js';
import { getSelectedQuality } from "../utils/utils.js";
import { startOperation, completeOperation, errorOperation } from './statusBar.js';
import { formatValue,  getCsrfToken,  createIconButton } from '../utils/obsInfo.js';

/**
 * @typedef {Object} ScreeningParams
 * @property {boolean} applyScreening - Whether background screening is enabled.
 * @property {number} screeningEnergyLow - Energy low bound (keV).
 * @property {number} screeningEnergyHigh - Energy high bound (keV).
 * @property {number} screeningMinBadChannels - Minimum bad-channel count to exclude a GTI.
*/

// ---------------------------------------------------------------------------
// Column configuration
// ---------------------------------------------------------------------------

const SHARED_INFO = {
  headers: ['Source'],
  keys: ['source'],
  precision: [null],
};

const OBS_ID_INFO = {
  headers: [
    'Observation ID',
    'Total GTIs',
    String.raw`RA \((^\circ)\)`,
    String.raw`DEC \((^\circ)\)`,
  ],
  keys: ['obsId', 'gtiCount', 'ra', 'dec'],
  precision: [null, 0, 2, 2],
};

const GTI_INFO = {
  headers: [
    'Select',
    'GTI',
    'MJD',
    String.raw`Exposure Time \((s)\)`,
    'Detectors',
    String.raw`Undershoot Rate \((s^{-1})\)`,
    String.raw`Overshoot Rate \((s^{-1})\)`,
    String.raw`COR SAX \((GeV\ c^{-1})\)`,
  ],
  keys: [
    null,
    'gti',
    'tstartTt',
    'expTime',
    'ndetsUsed',
    'ushootNetRate',
    'oshootNetRate',
    'corSax',
  ],
  precision: [null, null, 0, 2, 0, 2, 4, 3],
};

const OBSERVATION_TABLE_HEADERS = [
  'Observation ID',
  'MJD (UTC)',
  'Date (UTC)',
  'Exposure Time (s)',
  'Undershoot Rate (s⁻¹)',
  'Overshoot Rate (s⁻¹)',
  '52-FPM Rate [0.5-12 keV] (s⁻¹)',
  'Action',
];

const CELL_CLASS = 'data-table__cell data-table__cell--compact';

// Plot types offered in the plot-selection popup. Kept as a single source of
// truth so the popup checkboxes and the request logic can't drift apart.
const PLOT_TYPES = [
  { name: 'spectrum', label: 'Spectrum' },
  { name: 'summed-spectrum', label: 'Summed Spectrum' },
  { name: 'light-curve', label: 'Light Curve' },
  { name: 'power-density-spectrum', label: 'Power Density Spectrum' },
  { name: 'hardness-intensity-diagram', label: 'Hardness Intensity Diagram' },
];

// ---------------------------------------------------------------------------
// Small generic helpers
// ---------------------------------------------------------------------------

/**
 * Append a run of `<td>` cells to a jQuery row, one per key, each formatted
 * according to its matching precision entry.
 *
 * @param {jQuery} $row - The jQuery `<tr>` element to append cells to.
 * @param {Object} source - The data object to pull values from (e.g. a row/GTI object).
 * @param {Array<string|null>} keys - Ordered list of keys to read from `source`.
 * @param {Array<number|null>} precision - Decimal precision for each key, aligned by index.
 * @param {(obj: Object, key: string|null) => *} [getValue] - Optional custom getter,
 *   used when a cell's value isn't a simple `source[key]` lookup (e.g. computed columns).
 * @returns {void}
 */
function appendCells(
  $row,
  source,
  keys,
  precision,
  getValue = (obj, key) => obj[key],
  ) {
  keys.forEach((key, idx) => {
    $row
      .append(`<td class="data-table__cell">${formatValue(getValue(source, key), precision[idx])}</td>`);
  });
}

/**
 * Group an array of row objects by their `obsId` field.
 *
 * @param {Array<Object>} info - Flat array of row objects, each optionally
 *   carrying an `obsId` property.
 * @returns {Object.<string, Array<Object>>} Map of obsId (or '' for missing IDs)
 *   to the array of rows sharing that obsId.
 */
function groupByObsID(info) {
  return info.reduce((acc, row) => {
    const OBS_ID = row.obsId;
    (acc[OBS_ID] = acc[OBS_ID] || []).push(row);
    return acc;
  }, {});
}

/**
 * Create a DOM element with an optional class name, text content, and extra
 * attributes in one call.
 *
 * @param {string} tag - Tag name to create (e.g. 'div', 'td', 'button').
 * @param {Object} [options={}] - Element options.
 * @param {string} [options.className] - Value to assign to `className`.
 * @param {string} [options.text] - Value to assign to `textContent`.
 * @param {Object.<string, string>} [options.attrs] - Extra attributes to set via `setAttribute`.
 * @returns {HTMLElement} The constructed, not-yet-attached element.
 */
function createElement(
  tag,
  { className, text, attrs } = {},
  ) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  if (attrs) Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
  return el;
}

/**
 * Format a raw value into a data `<td>`, applying fixed-decimal formatting
 * when `decimals` is given, and falling back to 'N/A' for missing/invalid values.
 *
 * @param {string|number|null|undefined} value - The raw cell value.
 * @param {number|null} decimals - Decimal places to fix numeric values to,
 *   or null to render the value as plain text.
 * @returns {HTMLElement} The constructed `<td>` element.
 */
function createDataCell(value, decimals) {
  let text;
  if (value && decimals !== null) {
    const numValue = parseFloat(value);
    text = Number.isNaN(numValue) ? 'N/A' : numValue.toFixed(decimals);
  } else {
    text = value || 'N/A';
  }
  return createElement('td', { className: CELL_CLASS, text });
}

/**
 * Build the "Select" action button for an observation row: clicking it
 * switches the search UI over to obs-id mode pre-filled with this
 * observation, then removes the multi-observation container.
 *
 * @param {string|number} obsId - The observation ID to select.
 * @param {HTMLElement} container - The multi-observation container element to remove on click.
 * @returns {HTMLElement} The constructed `<td>` action cell containing the button.
 */
function createActionCell(obsId, container) {
  const cell = createElement('td', { className: CELL_CLASS });
  const button = createElement('button', {
    className: 'plots-button plots-button--small select-observation-button',
    text: 'Select',
  });
  button.addEventListener('click', () => {
    $('#obs-id-dropdown').prop('hidden', false);
    $('#source-name-dropdown').prop('hidden', true);
    $('#observation-search').val(obsId);
    $('#search-type').val('obsId').change();
    container.remove();
  });
  cell.appendChild(button);
  return cell;
}

/**
 * Convert a kebab-case plot type name into a display label, e.g.
 * 'summed-spectrum' -> 'Summed Spectrum'.
 *
 * @param {string} plotType - Kebab-case plot type identifier.
 * @returns {string} Human-readable label.
 */
function formatPlotTypeLabel(plotType) {
  return plotType.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// ---------------------------------------------------------------------------
// ObsID row + its actions
// ---------------------------------------------------------------------------

/**
 * Build the "Actions" `<td>` for an ObsID row: Show GTIs, Plot, and Download
 * buttons, with their click handlers attached.
 *
 * @param {string} obsId - The observation ID this actions cell belongs to.
 * @returns {jQuery} The constructed `<td>` jQuery element.
 */
function buildObsActionsCell(obsId) {
  const $cell = $('<td class="data-table__cell">');
  const $container = $('<div class="obs-actions">');

  const $showGti = createIconButton(
    'plots-button plots-button--small obs-actions__button toggle-details',
    'fas fa-eye obs-actions__icon',
    'Show GTIs',
    { 'obs-id': obsId },
  );
  $showGti.on('click', function (e) {
    e.preventDefault();
    const $detailsRow = $(this).closest('tr').next('.data-table__row--details');
    const isVisible = !$detailsRow.prop('hidden');
    $(this).html(
      isVisible
        ? '<i class="fas fa-eye obs-actions__icon"></i> Show GTIs'
        : '<i class="fas fa-eye-slash obs-actions__icon"></i> Hide GTIs',
    );
    $detailsRow.prop('hidden', isVisible);
  });

  const $plot = createIconButton(
    'plots-button plots-button--small obs-actions__button plot-button',
    'fas fa-chart-line obs-actions__icon',
    'Plot',
    { 'obs-id': obsId },
  );
  $plot.on('click', () => {
    openCheckboxPopup({
      title: `Select Plot Types for ${obsId}`,
      checkboxes: PLOT_TYPES.map(({ name, label }) => ({ name, label, checked: false })),
      toggleSection: {
        name: 'applyScreening',
        label: 'Enable Background Screening',
        tooltip: 'Filter out GTIs where background dominates the source signal',
        checked: false,
        infoText:
          'Excludes GTIs where background > source in 2+ channels within the energy range. ' +
          'Only applies to spectrum plots.',
        fields: [
          { name: 'screeningEnergyLow', label: 'Energy Low (keV)', value: 2.0, step: 0.1, min: 0.3, max: 10 },
          { name: 'screeningEnergyHigh', label: 'Energy High (keV)', value: 5.0, step: 0.1, min: 0.3, max: 12 },
          { name: 'screeningMinBadChannels', label: 'Min Bad Channels', value: 2, min: 1, max: 100 },
        ],
      },
      submitLabel: 'Generate Plots',
      extraData: { obsId },
      onSubmit: generatePlotsForObservation,
    });
  });

  const $download = createIconButton(
    'plots-button plots-button--small obs-actions__button download-data',
    'fas fa-download obs-actions__icon',
    'Download',
    { type: 'obs', 'obs-id': obsId },
  );

  $container.append($showGti, $plot, $download);
  $cell.append($container);
  return $cell;
}

/**
 * Build the summary `<tr>` for a single ObsID, combining its ObsID-level
 * fields, shared/source fields, and actions cell.
 *
 * @param {number} obsId - The observation ID for this row.
 * @param {Array<Object>} rows - All rows (GTIs) belonging to this obsId; the
 *   first row is used as the source of ObsID-level/shared field values.
 * @returns {jQuery} The constructed `<tr class="data-table__row--obs">` jQuery element.
 */
function buildObsRow(obsId, rows) {
  const mainRow = rows[0];
  const $row = $('<tr class="data-table__row data-table__row--obs">').attr('data-obs-id', obsId);

  appendCells($row, mainRow, OBS_ID_INFO.keys, OBS_ID_INFO.precision, (row, key) =>
    key === 'gtiCount' ? rows.filter((r) => r.gti !== undefined).length : row[key],
  );
  appendCells($row, mainRow, SHARED_INFO.keys, SHARED_INFO.precision);

  $row.append(buildObsActionsCell(obsId));
  return $row;
}

// ---------------------------------------------------------------------------
// GTI table (inside the details row) + its actions
// ---------------------------------------------------------------------------

/**
 * Build a single GTI `<tr>` (checkbox and data cells).
 *
 * @param {string} obsId - The observation ID this GTI belongs to.
 * @param {Object} gti - The GTI row object (expects a `gti` field at minimum,
 *   plus whichever fields are listed in `GTI_INFO.keys`).
 * @returns {jQuery} The constructed `<tr class="gti-table__row">` jQuery element.
 */
function buildGtiRow(obsId, gti) {
  const $row = $('<tr class="gti-table__row">').attr('data-gti', gti.gti);

  $row.append(
    $('<td class="data-table__cell">').append(
      '<input type="checkbox" class="gti-table__checkbox" checked="checked">',
    ),
  );
  appendCells($row, gti, GTI_INFO.keys.slice(1), GTI_INFO.precision.slice(1));

  return $row;
}

/**
 * Wire up the "select all" checkbox and per-row checkbox change behavior for
 * a GTI table: toggling all checkboxes, and keeping the hidden `gti-query`
 * input in sync with the current selection.
 *
 * @param {jQuery} $table - The `<table class="gti-table">` element to attach delegated handlers to.
 * @param {jQuery} $selectAll - The "select all" `<input type="checkbox">` element.
 * @returns {void}
 */
function attachGtiSelectionHandlers($table, $selectAll) {
  $selectAll.on('change', function () {
    const isChecked = $(this).is(':checked');
    $table.find('.gti-table__checkbox').prop('checked', isChecked).trigger('change');
  });

  $table.on('change', '.gti-table__checkbox', function () {
    const $form = $(this).closest('.data-table__row--details').find('.fetch-gti');
    const selectedGTIs = $(this)
      .closest('.gti-table')
      .find('.gti-table__checkbox:checked')
      .map(function () {
        return $(this).closest('tr').attr('data-gti');
      })
      .get();

    $form.find('input[name="gti-query"]').val(selectedGTIs.join(','));
  });
}

/**
 * Build the full GTI `<table>` for a given ObsID: header row, one row per
 * GTI, a "select all" checkbox, and its selection-change handlers.
 *
 * @param {string} obsId - The observation ID these GTIs belong to.
 * @param {Array<Object>} rows - All rows for this obsId; only rows with a
 *   defined `gti` field are rendered as GTI rows.
 * @returns {jQuery} The constructed `<table class="gti-table">` jQuery element.
 */
function buildGtiTable(obsId, rows) {
  const $table = $('<table>', { class: 'gti-table', 'data-obs-id': obsId });
  const $header = $('<tr>');

  GTI_INFO.headers.forEach((header) => {
    $header.append($('<th>', { class: 'data-table__heading', text: header }));
  });
  $table.append($header);

  rows.filter((r) => r.gti !== undefined).forEach((gti) => {
    $table.append(buildGtiRow(obsId, gti));
  });

  const $selectAll = $('<input>', { type: 'checkbox', checked: true });
  $header
    .find('th:first')
    .append($selectAll)
    .contents()
    .wrapAll($('<label>', { class: 'checkbox-label' }));

  attachGtiSelectionHandlers($table, $selectAll);
  return $table;
}

// ---------------------------------------------------------------------------
// Plot generation (triggered from the Plot popup)
// ---------------------------------------------------------------------------

/**
 * Build (or return the existing) row that holds generated plots for a given
 * observation, inserted directly after that observation's details row.
 *
 * @param {string|number} obsId - The observation ID this plots row belongs to.
 * @param {number} colspan - Number of columns the plots cell should span.
 * @returns {jQuery} The constructed or existing `<tr class="data-table__row--plots">` element.
 */
function ensurePlotsRow(obsId, colspan) {
  let $plotsRow = $(`tr.data-table__row--plots[data-obs-id="${obsId}"]`);
  if ($plotsRow.length > 0) return $plotsRow;

  $plotsRow = $('<tr>', { class: 'data-table__row data-table__row--plots', 'data-obs-id': obsId });
  const $cell = $('<td>', { colspan, class: 'data-table__cell data-table__cell--plots' });
  const $grid = $('<div>', { class: 'plots-grid' });
  $cell.append($grid);
  $plotsRow.append($cell);

  $(`tr.data-table__row--details[data-obs-id="${obsId}"]`).after($plotsRow);
  return $plotsRow;
}

/**
 * Ensure a placeholder container exists for a given plot type within an
 * observation's plots row, ready to receive a rendered Plotly div.
 *
 * @param {jQuery} $plotsRow - The observation's `<tr class="data-table__row--plots">` element.
 * @param {string} plotType - Kebab-case plot type identifier (e.g. 'light-curve').
 * @param {string|number} obsId - The observation ID this plot belongs to.
 * @returns {jQuery} The constructed or existing `<div id="{plotType}-{obsId}">` container.
 */
function ensurePlotContainer($plotsRow, plotType, obsId) {
  const containerId = `${plotType}-${obsId}`;
  let $container = $plotsRow.find(`#${containerId}`);
  if ($container.length > 0) return $container;

  $container = $('<div>', { id: containerId, class: 'plot-container plots-grid__item' });
  $container.append($('<h4>', { class: 'plots-grid__title', text: formatPlotTypeLabel(plotType) }));
  $container.append($('<div>', { class: 'js-plotly-plot' }));
  $plotsRow.find('.plots-grid').append($container);
  return $container;
}

/**
 * Request a single plot type for an observation's selected GTIs, with
 * optional background screening applied, and render the result into its
 * plot container.
 *
 * @param {string|number} obsId - The observation ID to plot.
 * @param {string} gtiQuery - Comma-separated GTI values to include.
 * @param {string} plotType - Kebab-case plot type identifier to request
 *   (converted to underscores before being sent to the backend).
 * @param {jQuery} $plotsRow - Element holding the observation's `.plots-grid`.
 * @param {Object} [options={}] - Optional parameters.
 * @param {boolean} [options.applyScreening=false] - Whether to apply background screening.
 * @param {ScreeningParams} [options.screeningParams={}] - Screening parameters to pass to the
 *   backend.
 * @param {string} [options.quality] - Pipeline quality; defaults to the search form's.
 * @param {Array<{obsId: string, gtiQuery: string}>} [options.observations=[]] - Observations
 *   to plot together instead of `obsId`; `obsId` then only names the plot container.
 * @returns {Promise<void>} Resolves once the plot has rendered or failed (never rejects,
 *   so `Promise.all` across multiple plot types isn't short-circuited by one failure).
 */
export function requestPlot(
  obsId,
  gtiQuery,
  plotType,
  $plotsRow,
  {
    applyScreening = false,
    screeningParams = {},
    quality = getSelectedQuality(),
    observations = [],
  } = {}) {
  const $container = ensurePlotContainer($plotsRow, plotType, obsId);
  const operationId = `plot-${plotType}-${obsId}-${Date.now()}`;
  const label = formatPlotTypeLabel(plotType);
  startOperation(operationId, `Generating ${label.toLowerCase()}...`);

  return fetchPlotData(
    obsId,
    quality,
    gtiQuery,
    [plotType],
    {
      applyScreening: applyScreening,
      screeningParams: screeningParams,
      observations: observations,
    })
    .then((response) => {
      if (response.error) {
        console.error(`Error: ${response.error}`);
        errorOperation(operationId, `Error: ${response.error}`);
        return;
      }
      if (response.plotDivs && response.plotDivs.length > 0) {
        const plotDiv = $container.find('.js-plotly-plot').get(0);
        Plotly.newPlot(plotDiv, response.plotDivs[0].data, response.plotDivs[0].layout, {
          responsive: true,
        });
        MathJax.typeset();
        completeOperation(operationId, `${label} plot updated successfully`);
      } else {
        errorOperation(operationId, 'No plot data');
      }
    })
    .catch((error) => {
      console.error(`Error fetching ${plotType} plot: ${error}`);
      errorOperation(operationId, `Error fetching ${label.toLowerCase()} plot`);
    });
}

/**
 * Generate plots for an observation: reads the checked plot types and
 * screening options from the popup payload, and the currently selected GTIs
 * for the observation, then requests and renders one plot per selected type.
 *
 * @param {Object.<string, boolean|string|number>} payload - Popup payload:
 *   `{ ...plotTypeChecks, applyScreening, screeningEnergyLow, screeningEnergyHigh,
 *   screeningMinBadChannels, obsId }`.
 * @returns {Promise<void>} Resolves once every requested plot has rendered.
 * @throws {Error} If no plot type is selected, or no GTI is currently selected
 *   for the observation — caught by the popup and shown as an inline error.
 */
async function generatePlotsForObservation(payload) {
  const { obsId } = payload;

  const selectedPlotTypes = PLOT_TYPES.filter(({ name }) => payload[name]).map(({ name }) => name);
  if (selectedPlotTypes.length === 0) {
    throw new Error('Select at least one plot type.');
  }

  const gtiQuery = $(`#info-fetch-gti-${obsId}`).find('input[name="gti-query"]').val();
  if (!gtiQuery) {
    throw new Error('Select at least one GTI.');
  }

  const screeningParams = {
    EnergyLow: payload.screeningEnergyLow,
    EnergyHigh: payload.screeningEnergyHigh,
    MinBadChannels: payload.screeningMinBadChannels,
  };

  const colspan = OBS_ID_INFO.headers.length + SHARED_INFO.headers.length + 1;
  const $plotsRow = ensurePlotsRow(obsId, colspan);

  await Promise.all(
    selectedPlotTypes.map((plotType) =>
      requestPlot(
        obsId,
        gtiQuery,
        plotType,
        $plotsRow,
        {
          applyScreening: Boolean(payload.applyScreening),
          screeningParams: screeningParams,
        },
      ),
    ),
  );
}

// ---------------------------------------------------------------------------
// Per-observation row building (multi-observation search view)
// ---------------------------------------------------------------------------

/**
 * Build a successful observation `<tr>` from the first GTI of its fetched data,
 * for the multi-observation ("search by source") view.
 *
 * @param {{obsId: string|number}} obs - The observation descriptor being rendered.
 * @param {Object} firstGTI - The first GTI record from the observation's fetched data,
 *   expected to carry TSTART_MJD_UTC, EXPTIME, USHOOT_NET_RATE, OSHOOT_NET_RATE,
 *   and GOODX_5_12_RATE fields.
 * @param {HTMLElement} container - The multi-observation container, passed through
 *   to the row's Select button for removal on click.
 * @returns {HTMLElement} The constructed `<tr class="data-table__row--obs">` element.
 */
function buildMultiObsRow(obs, firstGTI, container) {
  const row = createElement('tr', { className: 'data-table__row data-table__row--obs' });
  const mjdValue = parseFloat(firstGTI.TSTART_MJD_UTC);
  const dateInfo = mjdToDate(mjdValue);

  const cells = [
    [obs.obsId || 'N/A', null],
    [firstGTI.TSTART_MJD_UTC, 5],
    [dateInfo.formattedWithoutSeconds, null],
    [firstGTI.EXPTIME, 2],
    [firstGTI.USHOOT_NET_RATE, 4],
    [firstGTI.OSHOOT_NET_RATE, 4],
    [firstGTI.GOODX_5_12_RATE, 4],
  ];
  cells.forEach(([value, decimals]) => row.appendChild(createDataCell(value, decimals)));

  row.appendChild(createActionCell(obs.obsId, container));
  return row;
}

/**
 * Build a fallback `<tr>` shown when fetching an observation's details fails.
 *
 * @param {{obsId: string|number}} obs - The observation descriptor that failed to load.
 * @param {HTMLElement} container - The multi-observation container, passed through
 *   to the row's Select button for removal on click.
 * @returns {HTMLElement} The constructed `<tr class="data-table__row--obs">` error row element.
 */
function buildErrorRow(obs, container) {
  const row = createElement('tr', { className: 'data-table__row data-table__row--obs' });

  row.appendChild(createElement('td', { className: CELL_CLASS, text: String(obs.obsId) }));
  row.appendChild(createElement('td', { className: CELL_CLASS, text: 'N/A' }));
  row.appendChild(createElement('td', { className: CELL_CLASS, text: 'N/A' }));
  row.appendChild(
    createElement('td', {
      className: CELL_CLASS,
      text: 'Error loading observation details',
      attrs: { colspan: '4' },
    }),
  );
  row.appendChild(createActionCell(obs.obsId, container));

  return row;
}

/**
 * Fetch plot/GTI data for a single observation from `PLOT_GRAPH_URL`.
 *
 * @param {{obsId: string|number}} obs - The observation descriptor to fetch data for.
 * @returns {Promise<{info?: Array<Object>}>} The parsed JSON response, expected
 *   to carry an `info` array of GTI records when data is available.
 */
async function fetchObservationData(obs) {
  const formData = new FormData();
  formData.append('obsId', obs.obsId);
  formData.append('quality', getSelectedQuality());
  formData.append('csrfmiddlewaretoken', $("input[name='csrfmiddlewaretoken']").val());

  const response = await fetch(PLOT_GRAPH_URL, { method: 'POST', body: formData });
  return response.json();
}

/**
 * Fetch and append a single observation's row to the table body, falling
 * back to an error row if the fetch fails or returns no GTI data.
 *
 * @param {{obsId: string|number}} obs - The observation descriptor to load.
 * @param {HTMLElement} tbody - The `<tbody>` to append the resulting row to.
 * @param {HTMLElement} container - The multi-observation container, passed
 *   through to the row's Select button.
 * @returns {Promise<void>}
 */
async function appendObservationRow(obs, tbody, container) {
  try {
    const data = await fetchObservationData(obs);
    if (data.info && data.info.length > 0) {
      tbody.appendChild(buildMultiObsRow(obs, data.info[0], container));
    }
  } catch (error) {
    console.error(`Error fetching details for observation ${obs.obsId}:`, error);
    tbody.appendChild(buildErrorRow(obs, container));
  }
}

/**
 * Sequentially fetch and append rows for every observation, in order.
 *
 * @param {Array<{obsId: string|number}>} observations - Observations to process.
 * @param {HTMLElement} tbody - The `<tbody>` to append rows to.
 * @param {HTMLElement} container - The multi-observation container, passed
 *   through to each row's Select button.
 * @returns {Promise<void>} Resolves once every observation has been processed.
 */
async function processObservations(observations, tbody, container) {
  for (const obs of observations) {
    await appendObservationRow(obs, tbody, container);
  }
}

// ---------------------------------------------------------------------------
// Details row (GTI table + form), nested under each ObsID row
// ---------------------------------------------------------------------------

/**
 * Attach the submit handler to a GTI form: serializes the form, appends the
 * CSRF token and quality filter, then POSTs to `PLOT_GTI_URL` via AJAX.
 * (Kept for the single-type "Graph Selected GTIs" form button, distinct from
 * the multi-type flow triggered by the Plot popup.)
 *
 * @param {jQuery} $form - The `<form class="fetch-gti">` element to attach the handler to.
 * @returns {void}
 */
function attachGtiFormSubmitHandler($form) {
  $form.on('submit', function (event) {
    event.preventDefault();
    const $form = $(this);

    let formData = $form.serialize();
    formData += `&csrfmiddlewaretoken=${getCsrfToken()}`;
    formData += `&quality=${getSelectedQuality()}`;

    const operationId = `single-plot-${Date.now()}`;
    const plotTypeText = formData.match(/plot_type=([^&]+)/)?.[1] || 'plot';
    startOperation(operationId, `Generating ${plotTypeText.replace(/_/g, ' ')}...`);

    $.ajax({
      type: 'POST',
      url: FETCH_PLOT_URL,
      data: formData,
      success: (response) => {
        if (response.error) {
          console.error('Server error:', response.error);
          errorOperation(operationId, `Error: ${response.error}`);
          alert(response.error);
          return;
        }
        if (response.plotDivs && response.plotDivs.length > 0) {
          const plotType = $form.find('input[name="plot_type"]').val();
          const obsId = $form.find('input[name="obs-id"]').val();
          $(`#${plotType}-${obsId}`).find('.js-plotly-plot').replaceWith(response.plotDivs[0]);
          MathJax.typeset();
          completeOperation(operationId, `${plotType.replace(/_/g, ' ')} plot updated successfully`);
        } else {
          completeOperation(operationId, 'Plot data processed');
        }
      },
      error: (xhr, status, error) => {
        console.error('Error fetching GTI plot:', error);
        console.error('Server response:', xhr.responseText);
        errorOperation(operationId, 'Error fetching GTI plot');
        alert('Error fetching GTI plot. Please try again.');
      },
    });
  });
}

/**
 * Build the hidden GTI-selection form (obsId, plot type, selected GTIs) plus
 * its "Graph Selected GTIs" submit button and AJAX submit handler.
 *
 * @param {string} obsId - The observation ID this form submits for.
 * @param {Array<number>} gtis - The list of GTIs to include in the form.
 * @returns {jQuery} The constructed `<form class="fetch-gti">` jQuery element.
 */
function buildGtiForm(obsId, gtis) {
  const $form = $('<form>', { id: `info-fetch-gti-${obsId}`, class: 'fetch-gti' });

  $form.append(
    $('<input>', { name: 'gti-query', type: 'hidden', value: gtis.join(',') }),
    $('<input>', { name: 'plot_type', type: 'hidden', value: 'spectrum' }),
    $('<input>', { name: 'obs-id', type: 'hidden', value: obsId }),
    $('<button>', { class: 'graph-selected-gtis', text: 'Graph Selected GTIs', type: 'submit', hidden: true }),
  );

  attachGtiFormSubmitHandler($form);
  return $form;
}

/**
 * Build the hidden `<tr class="data-table__row--details">` that holds an ObsID's GTI
 * table and selection form.
 *
 * @param {string} obsId - The observation ID this details row belongs to.
 * @param {Array<Object>} rows - All rows (GTIs) belonging to this obsId.
 * @param {number} colspan - Number of columns the details cell should span,
 *   matching the width of the outer ObsID table.
 * @returns {jQuery} The constructed `<tr class="data-table__row--details">` jQuery element.
 */
function buildDetailsRow(obsId, rows, colspan) {
  const $detailsRow = $('<tr>', {
    class: 'data-table__row data-table__row--details',
    hidden: true,
    'data-obs-id': obsId,
  });
  const $detailsCell = $('<td>', { colspan, class: 'data-table__cell' });

  $detailsCell.append(
    buildGtiTable(obsId, rows),
    buildGtiForm(obsId, rows.map((row) => row.gti)),
  );
  $detailsRow.append($detailsCell);
  return $detailsRow;
}

// ---------------------------------------------------------------------------
// Table header (built once)
// ---------------------------------------------------------------------------

/**
 * Ensure the ObsID table has its header row, building it only if the table
 * doesn't already have one.
 *
 * @param {jQuery} $table - The `#obs-info-table` element.
 * @returns {void}
 */
function ensureTableHeader($table) {
  if ($table.find('th').length > 0) return;
  const $header = $('<tr>');
  [...OBS_ID_INFO.headers, ...SHARED_INFO.headers, 'Actions'].forEach((header) => {
    $header.append(`<th class="data-table__heading">${header}</th>`);
  });
  $table.append($header);
}

/**
 * Build the empty observations table shell: wrapper div, `<table>`, header
 * row (from `OBSERVATION_TABLE_HEADERS`), and an empty `<tbody>` ready to
 * receive rows.
 *
 * @returns {{wrapper: HTMLElement, tbody: HTMLElement}} The outer wrapper div
 *   (to swap in for the loading placeholder) and the `<tbody>` to append rows to.
 */
function buildObservationsTableSkeleton() {
  const wrapper = createElement('div', { className: 'data-table data-table--sources' });
  const table = createElement('table', { className: 'data-table' });
  const thead = createElement('thead');
  const tbody = createElement('tbody');

  const headerRow = createElement('tr');
  OBSERVATION_TABLE_HEADERS.forEach((headerText) => {
    headerRow.appendChild(createElement('th', {
      className: 'data-table__heading data-table__heading--compact',
      text: headerText,
    }));
  });
  thead.appendChild(headerRow);

  table.append(thead, tbody);
  wrapper.appendChild(table);

  return { wrapper, tbody };
}

// ---------------------------------------------------------------------------
// Main entry points
// ---------------------------------------------------------------------------

/**
 * Render (or re-render) the observation info table: one summary row per
 * ObsID, each with a collapsible details row containing its GTI table and
 * plot-selection form.
 *
 * @param {Array<Object>} info - Flat array of row objects. Each row may
 *   represent either ObsID-level data or an individual GTI (identified by
 *   the presence of a `gti` field), grouped internally by `obsId`.
 * @returns {jQuery} The `#obs-info` container jQuery element.
 */
export function displayInfo(info) {
  const $container = $('#obs-info');
  const $obsTable = $('#obs-info-table');
  const obsByObsID = groupByObsID(info);

  ensureTableHeader($obsTable);

  Object.entries(obsByObsID).forEach(([obsId, rows]) => {
    obsId = Number(obsId);
    const $obsRow = buildObsRow(obsId, rows);
    const $detailsRow = buildDetailsRow(
      obsId,
      rows,
      OBS_ID_INFO.headers.length + SHARED_INFO.headers.length + 1);

    const $existingRow = $obsTable.find(
      `tr.data-table__row--obs[data-obs-id="${obsId}"]`);

    if ($existingRow.length > 0) {
      $existingRow.next('.data-table__row--details').remove(); // drop stale GTI table before replacing
      $existingRow.replaceWith($obsRow);
      $obsRow.after($detailsRow);
    } else {
      $obsTable.append($obsRow, $detailsRow);
    }
  });

  $container.prop('hidden', false);
  MathJax.typeset();

  return $container;
}

/**
 * Render the multi-observation view for a source: a source summary, a
 * loading-then-populated observations table (one row per observation, with
 * a Select action), inside the `#plots` container.
 *
 * @param {Array<{obsId: string|number}>} observations - Observations belonging to the source.
 * @param {string} sourceName - Display name of the source, shown in the header.
 * @returns {HTMLElement} The constructed `.multiple-observations-container` element.
 */
export function handleMultipleObservations(observations, sourceName) {
  console.log('Handling multiple observations:', observations);

  const container = createElement('div', { className: 'multiple-observations-container' });
  container.appendChild(
    createElement('h2', { className: 'source-name-header', text: `Source: ${sourceName}` }),
  );

  const tablesGrid = createElement('div', {
    className: 'tables-grid',
  });

  const sourceSummaryPlaceholder = createElement('div', {
    className: 'source-summary-placeholder',
    text: 'Loading source summary...',
  });
  const observationsTablePlaceholder = createElement('div', {
    className: 'observations-table-placeholder',
    text: 'Loading observations...',
  });
  tablesGrid.append(sourceSummaryPlaceholder, observationsTablePlaceholder);
  container.appendChild(tablesGrid);

  const plotsContainer = document.querySelector('#plots');
  plotsContainer.innerHTML = '';
  plotsContainer.appendChild(container);

  const { wrapper: observationsTable, tbody } = buildObservationsTableSkeleton();

  fetchSourceSummary(observations)
    .then((summaryElement) => {
      sourceSummaryPlaceholder.replaceWith(summaryElement);
      return processObservations(observations, tbody, container);
    })
    .then(() => {
      observationsTablePlaceholder.replaceWith(observationsTable);
    })
    .catch((error) => {
      console.error('Error processing observations:', error);
      observationsTablePlaceholder.textContent = 'Error loading observations.';
    });

  return container;
}



async function fetchSourceSummary(observations) {
  console.log('Fetching source summary for observations:', observations);

  // Start status tracking for source summary
  const operationId = 'source-summary-' + Date.now();
  startOperation(operationId, 'Loading source summary for ' + observations.length + ' observation(s)...');

  const $container = $('<div class="source-summary-container">');
  const $table = $('<table class="data-table data-table--summary">');

  const $header = $('<tr>');
  ['Property', 'Value'].forEach((text) => {
    const $th = $('<th class="data-table__heading">');
    $th.text(text);
    $header.append($th);
  });
  $table.append($header);

  try {
    const observationDetails = await Promise.all(
      observations.map(async (obs) => {
        const formData = new FormData();
        formData.append('obs-id', obs.obsId);
        formData.append('quality', getSelectedQuality());
        formData.append(
          'csrfmiddlewaretoken',
          $("input[name='csrfmiddlewaretoken']").val(),
        );

        const response = await fetch(PLOT_GRAPH_URL, {
          method: 'POST',
          body: formData,
        });
        const data = await response.json();
        return data.info;
      }),
    );

    const processedData = {
      totalObservations: observations.length,
      totalGTIs: 0,
      stats: {
        exposure: { values: [], min: null, max: null },
        undershoot: { values: [], min: null, max: null },
        overshoot: { values: [], min: null, max: null },
        mjd: { values: [], min: null, max: null },
        dates: { values: [] },
        corsax: { values: [], min: null, max: null },
        goodx_5_12_rate: { values: [], min: null, max: null },
      },
    };

    observationDetails.forEach((obsInfo) => {
      if (!Array.isArray(obsInfo)) return;

      const gtiCount = obsInfo.filter(
        (record) => record.gti !== undefined,
      ).length;
      processedData.totalGTIs += gtiCount;

      const statsToProcess = [
        { key: 'exposure', prop: 'EXPTIME' },
        { key: 'undershoot', prop: 'USHOOT_NET_RATE' },
        { key: 'overshoot', prop: 'OSHOOT_NET_RATE' },
        { key: 'mjd', prop: 'TSTART_MJD_UTC' },
        { key: 'corsax', prop: 'COR_SAX' },
        { key: 'goodx_5_12_rate', prop: 'GOODX_5_12_RATE' },
      ];

      statsToProcess.forEach(({ key, prop }) => {
        const values = obsInfo
          .map((record) => parseFloat(record[prop]))
          .filter((val) => !isNaN(val));

        if (values.length > 0) {
          processedData.stats[key].values.push(...values);
        }
      });

      processedData.stats.dates.values.push(
        ...obsInfo
          .map((record) => parseFloat(record.TSTART_MJD_UTC))
          .filter((val) => !isNaN(val))
          .map((mjd) => mjdToDate(mjd).formattedWithoutSeconds),
      );
    });

    Object.values(processedData.stats).forEach((stat) => {
      if (stat.values && stat.values.length > 0) {
        stat.min = Math.min(...stat.values);
        stat.max = Math.max(...stat.values);
      }
    });

    const getAverage = (arr) =>
      arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

    const formatMinMax = (min, max) =>
      min !== null && max !== null
        ? `${min.toFixed(5)}-${max.toFixed(5)}`
        : '-';

    const formatDateMinMax = (dates) =>
      dates.length ? `${dates[0]} to ${dates[dates.length - 1]}` : '-';

    const totalExposureTime = processedData.stats.exposure.values.reduce(
      (a, b) => a + b,
      0,
    );

    const summary = {
      'Total Observations': processedData.totalObservations,
      'Total GTIs': processedData.totalGTIs,
      'Date Range (UTC)': formatDateMinMax(processedData.stats.dates.values),
      'Average Exposure Time per Observation (s)':
        getAverage(processedData.stats.exposure.values)?.toFixed(2) || '-',
      'Exposure Time Range (s)': formatMinMax(
        processedData.stats.exposure.min,
        processedData.stats.exposure.max,
      ),
      'Total Exposure Time (s)': totalExposureTime?.toFixed(2) || '-',
      'Average MJD':
        getAverage(processedData.stats.mjd.values)?.toFixed(5) || '-',
      'MJD Range': formatMinMax(
        processedData.stats.mjd.min,
        processedData.stats.mjd.max,
      ),
      'Average Undershoot Rate (s⁻¹)':
        getAverage(processedData.stats.undershoot.values)?.toFixed(4) || '-',
      'Undershoot Rate Range (s⁻¹)': formatMinMax(
        processedData.stats.undershoot.min,
        processedData.stats.undershoot.max,
      ),
      'Average Overshoot Rate (s⁻¹)':
        getAverage(processedData.stats.overshoot.values)?.toFixed(4) || '-',
      'Overshoot Rate Range (s⁻¹)': formatMinMax(
        processedData.stats.overshoot.min,
        processedData.stats.overshoot.max,
      ),
      'Average COR_SAX (GeV c⁻¹)':
        getAverage(processedData.stats.corsax.values)?.toFixed(3) || '-',
      'COR_SAX Range (GeV c⁻¹)': formatMinMax(
        processedData.stats.corsax.min,
        processedData.stats.corsax.max,
      ),
      'Average 52-FPM Rate [0.5-12 keV] (s⁻¹)':
        getAverage(processedData.stats.goodx_5_12_rate.values)?.toFixed(4) ||
        '-',
      '52-FPM Rate [0.5-12 keV] Range (s⁻¹)': formatMinMax(
        processedData.stats.goodx_5_12_rate.min,
        processedData.stats.goodx_5_12_rate.max,
      ),
    };

    Object.entries(summary).forEach(([property, value]) => {
      const $row = $('<tr>');
      $row.append($(`<td class="data-table__cell">${property}</td>`));
      $row.append($(`<td class="data-table__cell">${value}</td>`));
      $table.append($row);
    });

    $container.append($table);
    completeOperation(operationId, 'Source summary loaded successfully');
  } catch (error) {
    console.error('Error fetching source summary data:', error);
    errorOperation(operationId, 'Error loading source summary');
    $container.html(
      '<div class="error">Error loading source summary. Please try again.</div>',
    );
  }

  return $container[0];
}

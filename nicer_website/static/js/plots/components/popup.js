import { getCsrfToken } from '../utils/obsInfo.js';

// ---------------------------------------------------------------------------
// Types (for editor/JSDoc tooling)
// ---------------------------------------------------------------------------

/**
 * @typedef {Object} PopupCheckboxOption
 * @property {string} name - Key used when reporting this checkbox's state in the submitted payload.
 * @property {string} label - Visible label text shown next to the checkbox.
 * @property {boolean} [checked=false] - Initial checked state.
 */

/**
 * @typedef {Object} PopupNumberField
 * @property {string} name - Key used when reporting this field's value in the submitted payload.
 * @property {string} label - Visible label text shown next to the field.
 * @property {number} value - Initial/default numeric value.
 * @property {number} [step] - Step increment for the number input.
 * @property {number} [min] - Minimum allowed value.
 * @property {number} [max] - Maximum allowed value.
 */

/**
 * @typedef {Object} PopupToggleSection
 * @property {string} name - Key used to report the toggle's on/off state in the submitted payload.
 * @property {string} label - Visible label text shown next to the toggle checkbox.
 * @property {string} [tooltip] - Optional tooltip (title attribute) for the toggle row.
 * @property {boolean} [checked=false] - Initial toggle state.
 * @property {string} [infoText] - Optional explanatory text shown below the fields.
 * @property {PopupNumberField[]} [fields] - Number fields shown only while the toggle is checked.
 */

/**
 * @typedef {Object} PopupConfig
 * @property {string} title - Popup title, shown in the header.
 * @property {PopupCheckboxOption[]} checkboxes - Checkbox options to render.
 * @property {string} [submitLabel='Submit'] - Label for the submit button.
 * @property {PopupToggleSection} [toggleSection] - An optional toggle-with-options
 *   section rendered below the checkbox list (e.g. background screening).
 * @property {Object.<string, *>} [extraData={}] - Extra fields (e.g. obsID) merged
 *   into the payload alongside the checkbox and toggle-section states.
 * @property {(payload: Object.<string, *>) => (Promise<void>|void)} onSubmit -
 *   Called with `{ ...checkboxStates, ...toggleSectionValues, ...extraData }` when
 *   the submit button is clicked. May be async; throwing/rejecting keeps the popup
 *   open and shows the error.
 */

// ---------------------------------------------------------------------------
// Popup skeleton (built once, reused for every openCheckboxPopup call)
// ---------------------------------------------------------------------------

const POPUP_ID = 'checkbox-popup';

/**
 * Ensure the popup's overlay/modal DOM exists in the document, creating it on
 * first use. Subsequent calls just return the existing elements.
 *
 * @returns {{
 *   $overlay: JQuery,
 *   $title: JQuery,
 *   $checkboxList: JQuery,
 *   $toggleSection: JQuery,
 *   $errorMessage: JQuery,
 *   $submitButton: JQuery,
 *   $cancelButton: JQuery,
 * }} References to the popup's key elements.
 */
function ensurePopupSkeleton() {
  let $overlay = $(`#${POPUP_ID}-overlay`);
  if ($overlay.length > 0) {
    return {
      $overlay,
      $title: $overlay.find('.checkbox-popup__title'),
      $checkboxList: $overlay.find('.checkbox-popup__list'),
      $toggleSection: $overlay.find('.checkbox-popup__toggle-section'),
      $errorMessage: $overlay.find('.checkbox-popup__error'),
      $submitButton: $overlay.find('.checkbox-popup__submit'),
      $cancelButton: $overlay.find('.checkbox-popup__cancel'),
    };
  }

  $overlay = $(`
    <div id="${POPUP_ID}-overlay" class="checkbox-popup-overlay" hidden>
      <div class="checkbox-popup" role="dialog" aria-modal="true">
        <div class="checkbox-popup__header">
          <h3 class="checkbox-popup__title"></h3>
          <button type="button" class="checkbox-popup__close" aria-label="Close">&times;</button>
        </div>
        <div class="checkbox-popup__list"></div>
        <div class="checkbox-popup__toggle-section"></div>
        <p class="checkbox-popup__error" hidden></p>
        <div class="checkbox-popup__footer">
          <button type="button" class="btn btn-secondary btn-sm checkbox-popup__cancel">Cancel</button>
          <button type="button" class="btn btn-primary btn-sm checkbox-popup__submit">Submit</button>
        </div>
      </div>
    </div>
  `);
  $('body').append($overlay);

  // Dismiss on backdrop click, close (x), or Cancel — but not on clicks inside the panel.
  $overlay.on('click', (e) => {
    if (e.target === $overlay.get(0)) closeCheckboxPopup();
  });
  $overlay.find('.checkbox-popup__close, .checkbox-popup__cancel').on('click', () => {
    closeCheckboxPopup();
  });

  // Dismiss on Escape while open.
  $(document).on('keydown.checkboxPopup', (e) => {
    if (e.key === 'Escape' && $overlay.is(':visible')) closeCheckboxPopup();
  });

  return {
    $overlay,
    $title: $overlay.find('.checkbox-popup__title'),
    $checkboxList: $overlay.find('.checkbox-popup__list'),
    $toggleSection: $overlay.find('.checkbox-popup__toggle-section'),
    $errorMessage: $overlay.find('.checkbox-popup__error'),
    $submitButton: $overlay.find('.checkbox-popup__submit'),
    $cancelButton: $overlay.find('.checkbox-popup__cancel'),
  };
}

/**
 * Render the list of checkboxes into the popup body.
 *
 * @param {JQuery} $checkboxList - The container to render checkboxes into.
 * @param {PopupCheckboxOption[]} checkboxes - Checkbox options to render.
 * @returns {void}
 */
function renderCheckboxList($checkboxList, checkboxes) {
  $checkboxList.empty();
  checkboxes.forEach(({ name, label, checked = false }) => {
    const inputId = `checkbox-popup-${name}`;
    const $item = $(`
      <label class="checkbox-popup__item" for="${inputId}">
        <input type="checkbox" id="${inputId}" data-name="${name}" ${checked ? 'checked' : ''}>
        <span>${label}</span>
      </label>
    `);
    $checkboxList.append($item);
  });
}

/**
 * Read the current checked state of every checkbox in the popup.
 *
 * @param {JQuery} $checkboxList - The container holding the rendered checkboxes.
 * @returns {Object.<string, boolean>} Map of checkbox name to its checked state.
 */
function collectCheckboxStates($checkboxList) {
  const states = {};
  $checkboxList.find('input[type="checkbox"]').each(function () {
    const $checkbox = $(this);
    states[$checkbox.data('name')] = $checkbox.prop('checked');
  });
  return states;
}

/**
 * Render (or clear) the optional toggle section: a checkbox that reveals a
 * set of number fields, plus optional info text, when checked.
 *
 * @param {JQuery} $toggleSection - The container to render the toggle section into.
 * @param {PopupToggleSection} [toggleSection] - Toggle section config. Omit/null
 *   to render nothing, clearing any section left over from a previous popup.
 * @returns {void}
 */
function renderToggleSection($toggleSection, toggleSection) {
  $toggleSection.empty();
  if (!toggleSection) return;

  const { name, label, tooltip = '', checked = false, infoText, fields = [] } = toggleSection;
  const toggleId = `checkbox-popup-toggle-${name}`;

  const $toggleRow = $(`
    <label class="checkbox-popup__toggle-row" for="${toggleId}" title="${tooltip}">
      <input type="checkbox" id="${toggleId}" data-toggle-name="${name}" ${checked ? 'checked' : ''}>
      <span>${label}</span>
    </label>
  `);

  const $fieldsContainer = $('<div class="checkbox-popup__toggle-fields">');
  $fieldsContainer.prop('hidden', !checked);

  fields.forEach(({ name: fieldName, label: fieldLabel, value, step, min, max }) => {
    const fieldId = `checkbox-popup-field-${fieldName}`;
    const $fieldRow = $(`
      <div class="checkbox-popup__field-row">
        <label for="${fieldId}">${fieldLabel}</label>
        <input type="number" class="checkbox-popup__field-input" id="${fieldId}" data-field-name="${fieldName}" value="${value}">
      </div>
    `);
    const $input = $fieldRow.find('input');
    if (step !== undefined) $input.attr('step', step);
    if (min !== undefined) $input.attr('min', min);
    if (max !== undefined) $input.attr('max', max);
    $fieldsContainer.append($fieldRow);
  });

  if (infoText) {
    $fieldsContainer.append($('<p class="checkbox-popup__toggle-info">').text(infoText));
  }

  $toggleRow.find('input[type="checkbox"]').on('change', function () {
    $fieldsContainer.prop('hidden', !$(this).is(':checked'));
  });

  $toggleSection.append($toggleRow, $fieldsContainer);
}

/**
 * Read the current state of the toggle section (its on/off state, plus every
 * number field's current value), if one is rendered.
 *
 * @param {JQuery} $toggleSection - The container holding the rendered toggle section.
 * @returns {Object.<string, boolean|number>} `{ [toggleName]: boolean, ...fieldName: number }`,
 *   or an empty object if no toggle section is currently rendered.
 */
function collectToggleSectionValues($toggleSection) {
  const $toggleInput = $toggleSection.find('input[data-toggle-name]');
  if ($toggleInput.length === 0) return {};

  const values = {
    [$toggleInput.data('toggle-name')]: $toggleInput.prop('checked'),
  };

  $toggleSection.find('input[data-field-name]').each(function () {
    const $field = $(this);
    values[$field.data('field-name')] = Number($field.val());
  });

  return values;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Open the checkbox popup, configured with a title, checkbox list, optional
 * toggle-with-options section, extra payload data, and a submit handler.
 *
 * @param {PopupConfig} config - Popup configuration.
 * @returns {void}
 *
 * @example
 * openCheckboxPopup({
 *   title: `Select Plot Types for ${obsId}`,
 *   checkboxes: [
 *     { name: 'spectrum', label: 'Spectrum', checked: true },
 *     { name: 'light-curve', label: 'Light Curve' },
 *   ],
 *   toggleSection: {
 *     name: 'applyScreening',
 *     label: 'Enable Background Screening',
 *     tooltip: 'Filter out GTIs where background dominates the source signal',
 *     infoText: 'Excludes GTIs where background > source in 2+ channels.',
 *     fields: [
 *       { name: 'screeningEnergyLow', label: 'Energy Low (keV)', value: 2.0, step: 0.1, min: 0.3, max: 10 },
 *       { name: 'screeningEnergyHigh', label: 'Energy High (keV)', value: 5.0, step: 0.1, min: 0.3, max: 12 },
 *       { name: 'screeningMinBadChannels', label: 'Min Bad Channels', value: 2, min: 1, max: 100 },
 *     ],
 *   },
 *   extraData: { obsId },
 *   submitLabel: 'Generate Plots',
 *   onSubmit: async (payload) => {
 *     // payload: { spectrum: true, 'light-curve': false, applyScreening: true,
 *     //   screeningEnergyLow: 2, screeningEnergyHigh: 5, screeningMinBadChannels: 2, obsId }
 *     await fetchPlotData(payload);
 *   },
 * });
 */
export function openCheckboxPopup({
  title,
  checkboxes,
  submitLabel = 'Submit',
  toggleSection,
  extraData = {},
  onSubmit,
}) {
  const { $overlay, $title, $checkboxList, $toggleSection, $errorMessage, $submitButton } =
    ensurePopupSkeleton();

  $title.text(title);
  $errorMessage.prop('hidden', true).text('');
  renderCheckboxList($checkboxList, checkboxes);
  renderToggleSection($toggleSection, toggleSection);
  $submitButton.text(submitLabel).prop('disabled', false);

  // Replace any previous submit handler so stale closures from a prior
  // openCheckboxPopup call don't fire alongside the new one.
  $submitButton.off('click').on('click', async () => {
    const payload = {
      ...collectCheckboxStates($checkboxList),
      ...collectToggleSectionValues($toggleSection),
      ...extraData,
    };

    $submitButton.prop('disabled', true).text('Submitting...');
    $errorMessage.prop('hidden', true).text('');

    try {
      await onSubmit(payload);
      closeCheckboxPopup();
    } catch (error) {
      console.error('Checkbox popup submit failed:', error);
      $errorMessage
        .text(error.message || 'Something went wrong. Please try again.')
        .prop('hidden', false);
    } finally {
      $submitButton.prop('disabled', false).text(submitLabel);
    }
  });

  $overlay.prop('hidden', false);
}

/**
 * Close the checkbox popup, if open. Safe to call even if the popup was
 * never opened.
 *
 * @returns {void}
 */
export function closeCheckboxPopup() {
  $(`#${POPUP_ID}-overlay`).prop('hidden', true);
}

/**
 * Convenience wrapper around `fetch` for popup submit handlers: sends a JSON
 * POST with the CSRF token attached, and throws on a non-OK response.
 *
 * @param {string} url - Endpoint to POST to.
 * @param {Object.<string, *>} payload - Data to JSON-encode as the request body.
 * @returns {Promise<Object>} The parsed JSON response.
 */
export async function postPopupPayload(url, payload) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': getCsrfToken(),
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }
  return response.json();
}

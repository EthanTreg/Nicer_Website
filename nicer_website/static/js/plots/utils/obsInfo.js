// ---------------------------------------------------------------------------
// Shared formatting + page-state helpers used across the observation views
// ---------------------------------------------------------------------------

/**
 * Format a value to a fixed decimal precision, falling back to a placeholder
 * string when the value is missing/empty.
 *
 * @param {number|string|null|undefined} value - The raw value to format.
 * @param {number|null} precision - Decimal places to fix to, or null to leave
 *   the value as-is (e.g. for non-numeric fields).
 * @param {string} [fallback='-'] - Text to use when value is nullish/empty.
 * @returns {string|number} The formatted value, or `fallback` if missing.
 */
export function formatValue(value, precision, fallback = '-') {
  if (value === undefined || value === null || value === '') return fallback;
  return precision !== null ? Number(value).toFixed(precision) : value;
}

/**
 * Read the CSRF token from the page's hidden Django form input.
 *
 * @returns {string} The current CSRF token value.
 */
export function getCsrfToken() {
  return $("input[name='csrfmiddlewaretoken']").val();
}

/**
 * Create a `<button>` (jQuery) with the given classes/label and optional
 * data-* attributes, with no icon.
 *
 * @param {string} classes - Space-separated CSS classes to apply to the button.
 * @param {string} label - Visible text label for the button.
 * @param {Object.<string, string|number>} [dataAttrs={}] - Map of data-*
 *   attribute names (without the 'data-' prefix) to their values.
 * @returns {JQuery} The constructed, not-yet-attached `<button>` jQuery element.
 */
export function createButton(classes, label, dataAttrs = {}) {
  const $btn = $('<button>').addClass(classes).text(label);
  Object.entries(dataAttrs).forEach(([key, value]) => $btn.attr(`data-${key}`, value));
  return $btn;
}

/**
 * Create a small icon + label `<button>` (jQuery) with data-* attributes attached.
 *
 * @param {string} classes - Space-separated CSS classes to apply to the button.
 * @param {string} iconClass - Font Awesome icon class(es), e.g. 'fas fa-eye'.
 * @param {string} label - Visible text label shown next to the icon.
 * @param {Object.<string, string|number>} [dataAttrs={}] - Map of data-*
 *   attribute names (without the 'data-' prefix) to their values.
 * @returns {JQuery} The constructed, not-yet-attached `<button>` jQuery element.
 */
export function createIconButton(classes, iconClass, label, dataAttrs = {}) {
  const $btn = createButton(classes, label, dataAttrs);
  $btn.html(`<i class="${iconClass}"></i> ${label}`);
  return $btn;
}

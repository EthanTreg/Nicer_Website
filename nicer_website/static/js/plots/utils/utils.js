/**
 * Shows or hides dropdown suggestions depending if the input field is in focus.
 * @param {HTMLInputElement} field Input element which has dropdown suggestions
 * @param {HTMLDivElement} content
 * Div element containing the dropdown suggestions
 */
function dropdownFocus(field, content) {
  field.addEventListener('blur', () => {
    setTimeout(() => {
      content.classList.remove('is-open');
    }, 200);
  });

  field.addEventListener('focus', () => {
    content.classList.add('is-open');
  });
}

/**
 * Generates a grid layout with a column for each element input.
 *
 * Supports jQuery.
 * @param {Array.<HTMLElement>} elements
 * List of HTML elements to spread over a column layout
 * @returns {HTMLDivElement}
 * Grid layout as an HTML div element
 * containing columns with each inputted element
 */
export function columnLayout(elements) {
  const ROW = document.createElement('div');

  ROW.classList.add('row');

  // For each element, create a column containing the element
  for (const ELEMENT of elements) {
    const COLUMN = document.createElement('div');

    COLUMN.classList.add('column');
    $(COLUMN).append(ELEMENT);
    $(ROW).append(COLUMN);
  }

  return ROW;
}

/**
 * Adds event listeners for all search fields with dropdown suggestions.
 */
export function dropdowns() {
  const DROPDOWNS = document.getElementsByClassName('dropdown');

  for (const DROPDOWN of DROPDOWNS) {
    const DROPDOWN_FIELD = DROPDOWN.getElementsByClassName('dropdown__field')[0];
    const DROPDOWN_CONTENT =
      DROPDOWN.getElementsByClassName('dropdown__content')[0];

    dropdownFocus(DROPDOWN_FIELD, DROPDOWN_CONTENT);
  }
}

/**
 * Read the currently selected data-quality filter, lowercased for use in
 * form submissions.
 *
 * @returns {string} The selected quality value (e.g. 'good', 'all').
 */
export function getSelectedQuality() {
  return $('#quality-select').val().toLowerCase();
}

/**
 * Converts a string to title case, where the first letter of each word is capitalized.
 * @param string String to convert to title case
 * @returns {string} String in title case
 */
export function titleCase(string) {
  return string.replace(/\b\w/g, (c) => c.toUpperCase());
}

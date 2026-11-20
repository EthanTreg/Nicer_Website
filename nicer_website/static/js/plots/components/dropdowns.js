import { fetchPartialObs } from "../service.js";

/**
 * Generates a button for a suggested observation ID or source name that the
 * user can click to autocomplete.
 * @param {String} value Observation ID or source name
 * @param {JQuery<HTMLElement>} $container Dropdown container with search field
 * and container for options
 */
export function addOption(value, $container) {
  const $OPTION = $('<button>', {
    type: 'button',
    class: 'dropdown__option',
    text: value,
  });

  $OPTION.on('click', () => {
    $container.find('.dropdown__field').val(value);
  });

  $container.find('.dropdown__content').append($OPTION);
}

/**
 * Searches for observation IDs and that match the search field.
 *
 * Creates buttons for each observation ID or source name that matches the
 * search field.
 *
 * @param obsSearch {boolean} - Whether to search for observations or sources.
 * @param partial {string} - Partial value of the search field
 * @param $container {JQuery<HTMLElement>} - Dropdown container with search field and
 * .dropdown-content container for options
 */
export function loadPartialObs(
    obsSearch,
    partial,
    $container) {
  fetchPartialObs(obsSearch, partial).then((data) => {
    $container.find('.dropdown__content').html('');

    if (data.error || !data.suggestions) return;

    data.suggestions.forEach((value) => addOption(value, $container));
  });
}

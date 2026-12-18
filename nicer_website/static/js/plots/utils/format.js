/**
 * Small DOM and formatting helpers shared by the plots page workspace, source
 * overview and LC theater.
 */

// NICER mission time counts seconds from 2014-01-01T00:00:00 UTC.
const MISSION_EPOCH_MS = Date.UTC(2014, 0, 1);

/**
 * Create an element with optional classes, text and attributes.
 *
 * @param {string} tag - Tag name.
 * @param {Object} [options={}] - Element options.
 * @param {string} [options.className] - Class names.
 * @param {string|number} [options.text] - Text content.
 * @param {Object.<string, string>} [options.attrs] - Attributes to set.
 * @returns {HTMLElement} The new element.
 */
export function el(tag, { className, text, attrs = {} } = {}) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = String(text);
  Object.entries(attrs).forEach(([name, value]) => {
    element.setAttribute(name, value);
  });
  return element;
}

/**
 * Convert a NICER mission time to a JavaScript date.
 *
 * @param {number} seconds - Mission time (s).
 * @returns {Date} The UTC date, ignoring leap seconds since 2014.
 */
export function missionTimeToDate(seconds) {
  return new Date(MISSION_EPOCH_MS + seconds * 1000);
}

/**
 * Format a NICER mission time as a UTC date and time to the minute.
 *
 * @param {number|null|undefined} seconds - Mission time (s).
 * @returns {string} 'YYYY-MM-DD HH:MM', or '-' if missing.
 */
export function formatMissionTime(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return '-';
  }
  const iso = missionTimeToDate(seconds).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

/**
 * Describe a set of GTI numbers compactly, e.g. "0–3, 7".
 *
 * @param {number[]} gtis - GTI numbers.
 * @returns {string} The description.
 */
export function describeGtis(gtis) {
  const sorted = [...gtis].sort((a, b) => a - b);
  const ranges = [];
  sorted.forEach((gti) => {
    const last = ranges[ranges.length - 1];
    if (last && gti === last[1] + 1) last[1] = gti;
    else ranges.push([gti, gti]);
  });
  return ranges
    .map(([start, end]) => (start === end ? `${start}` : `${start}–${end}`))
    .join(', ');
}

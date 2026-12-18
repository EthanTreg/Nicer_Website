/**
 * Plotly figures for a source's global hardness-intensity diagram and
 * long-term light curve: one point per observation, from `fetchSourceSummary`.
 */
import { formatMissionTime, missionTimeToDate } from './format.js';

/**
 * @typedef {Object} ObservationSummary
 * @property {number} obsId - Observation ID.
 * @property {number|null} start - Start time (NICER mission time, s).
 * @property {number} gtiCount - Number of GTIs.
 * @property {number} hardness - Hard (4-12 keV) / soft (2-4 keV) rate ratio.
 * @property {number} intensity - Mean intensity (counts/s).
 */

/**
 * @typedef {Object} PointStyle
 * @property {string} color - Marker colour.
 * @property {number} size - Marker size (px).
 * @property {string} role - Legend-free description shown on hover.
 */

/** Point colours, readable on Plotly's white background. */
export const POINT_COLOURS = {
  other: '#9ca3af',
  selected: '#2563eb',
  compare: '#d97706',
  current: '#dc2626',
};

const AXIS = {
  showline: true,
  linecolor: '#111827',
  linewidth: 1,
  zeroline: false,
  gridcolor: '#eef0f3',
  ticks: 'outside',
};

/**
 * Shared layout for both figures.
 *
 * @param {Object} xaxis - X-axis settings.
 * @param {Object} yaxis - Y-axis settings.
 * @returns {Object} Plotly layout.
 */
function layout(xaxis, yaxis) {
  return {
    autosize: true,
    margin: { l: 62, r: 16, t: 12, b: 52 },
    paper_bgcolor: '#fff',
    plot_bgcolor: '#fff',
    font: { family: 'Inter, sans-serif', size: 11, color: '#111827' },
    hovermode: 'closest',
    showlegend: false,
    xaxis: { ...AXIS, ...xaxis },
    yaxis: { ...AXIS, ...yaxis },
  };
}

/**
 * Build the global HID and long-term light curve figures.
 *
 * @param {ObservationSummary[]} observations - Observations of the source.
 * @param {(obsId: string) => PointStyle} styleOf - Marker style per observation.
 * @returns {{hid: {data: Object[], layout: Object},
 *   lightCurve: {data: Object[], layout: Object}}} The two figures.
 */
export function globalFigures(observations, styleOf) {
  // Draw highlighted points last so they sit on top.
  const ordered = [...observations].sort(
    (a, b) =>
      Number(styleOf(String(a.obsId)).role !== 'other') -
      Number(styleOf(String(b.obsId)).role !== 'other'),
  );
  const styles = ordered.map((obs) => styleOf(String(obs.obsId)));
  const marker = {
    color: styles.map(({ color }) => color),
    size: styles.map(({ size }) => size),
    line: { color: '#fff', width: 1 },
  };
  const customdata = ordered.map((obs) => [
    String(obs.obsId),
    formatMissionTime(obs.start),
    obs.gtiCount,
  ]);
  const text = styles.map(({ role }) => role);
  const intensities = observations.map((obs) => obs.intensity);
  // A log axis only helps once intensities span more than a decade.
  const intensityAxis =
    Math.max(...intensities) > 10 * Math.min(...intensities)
      ? { type: 'log' }
      : { type: 'linear', rangemode: 'tozero' };
  const hover =
    '<b>%{customdata[0]}</b> (%{text})<br>%{customdata[1]} UTC · ' +
    '%{customdata[2]} GTIs<br>';

  return {
    hid: {
      data: [{
        type: 'scatter',
        mode: 'markers',
        x: ordered.map((obs) => obs.hardness),
        y: ordered.map((obs) => obs.intensity),
        customdata,
        text,
        marker,
        hovertemplate:
          `${hover}Hardness %{x:.3f}<br>Intensity %{y:.2f} counts/s` +
          '<extra></extra>',
      }],
      layout: layout(
        { title: { text: 'Hardness (4–12 keV / 2–4 keV)' } },
        { title: { text: 'Intensity (counts/s)' }, ...intensityAxis },
      ),
    },
    lightCurve: {
      data: [{
        type: 'scatter',
        mode: 'markers',
        x: ordered.map((obs) =>
          obs.start === null ? null : missionTimeToDate(obs.start),
        ),
        y: ordered.map((obs) => obs.intensity),
        customdata,
        text,
        marker,
        hovertemplate:
          `${hover}Intensity %{y:.2f} counts/s<extra></extra>`,
      }],
      layout: layout(
        { title: { text: 'Observation start (UTC)' }, type: 'date' },
        { title: { text: 'Mean intensity (counts/s)' } },
      ),
    },
  };
}

/** Plotly config for the global figures; double-click is used for comparing. */
export const GLOBAL_CONFIG = {
  displaylogo: false,
  responsive: true,
  doubleClick: false,
};

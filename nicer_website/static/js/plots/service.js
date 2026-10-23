/* global FETCH_PLOT_URL FETCH_OBS_DATA_URL FETCH_PARTIAL_OBS_URL FETCH_PLOT_DATA_URL */

const CSRF_TOKEN = $("input[name='csrfmiddlewaretoken']").val()

/**
 * Fetches data from the server using the Fetch API.
 *
 * @param url {string} - The URL to fetch data from.
 * @param method {string} - The HTTP method to use.
 * @param body {object|null} - The body of the request.
 * @returns {Promise<any>} - A promise that resolves to the JSON response from the server.
 */
async function fetchData(url, method = 'GET', body = null) {
  const options = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': CSRF_TOKEN,
    },
  };

  if (body) {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(url, options);

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  return await response.json();
}

/**
 * Fetches observation information from the server.
 *
 * @param obsSearch {boolean} - Whether to search for observations or sources.
 * @param quality {string} - The data pre-processing level.
 * @param {object} [options={}] - Optional parameters for the request.
 * @param {number|null} [options.obsId=null] - The observation ID to search for, used if provided.
 * @param {string} [options.source=''] - The source name to search for, required if obsId is not
 * provided.
 * @returns {Promise<Object>} - A promise that resolves to the JSON response from the server
 * containing the observation information.
 */
export async function fetchObsData(
  obsSearch,
  quality,
  { obsId = null, source = '' } = {}) {
  return fetchData(FETCH_OBS_DATA_URL, 'POST', {
    obsSearch,
    quality,
    obsId,
    source,
  });
}

/**
 * Fetches partial observation IDs or source names from the server based on a search query.
 *
 * @param obsSearch {boolean} - Whether to search for observations or sources.
 * @param partial {string} - The partial observation ID or source name to search for.
 * @returns {Promise<any>} - A promise that resolves to the JSON response from the server containing
 * suggestions.
 */
export async function fetchPartialObs(obsSearch, partial) {
  return fetchData(
    `${FETCH_PARTIAL_OBS_URL}?` +
    `obsSearch=${obsSearch}&` +
    `${obsSearch ? 'obsId' : 'source'}=${partial}`,
    'GET',
  );
}

/**
 * Fetches plot data for a specific observation ID, quality, GTI query, plot types, and screening
 * parameters from the server.
 *
 * @param obsId {string} - The observation ID for which to fetch plot data.
 * @param quality {string} - The data pre-processing level.
 * @param gtiQuery {string} - The GTI query to use.
 * @param plotTypes {string[]} - The types of plots to fetch.
 * @param {Object} [options={}] - Optional parameters.
 * @param {boolean} [options.applyScreening=false] - Whether to apply background screening.
 * @param {ScreeningParams} [options.screeningParams={}] - Screening parameters to pass to the
 *   backend.
 * @returns {Promise<*>} - A promise that resolves to the JSON response from the server containing
 * the plot data.
 */
export async function fetchPlotData(
  obsId,
  quality,
  gtiQuery,
  plotTypes,
  { applyScreening = false, screeningParams = {} } = {}) {
  return fetchData(FETCH_PLOT_DATA_URL, 'POST', {
    obsId,
    quality,
    gtiQuery,
    plotTypes,
    applyScreening,
    screeningParams,
  });
}

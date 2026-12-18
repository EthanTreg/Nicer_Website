/**
 * LC theater: steps through a source's observations in time order, showing the
 * global HID and long-term light curve with the current observation
 * highlighted, next to that observation's spectrum, light curve, power density
 * spectrum and HID. It can play the sequence and save it as a GIF.
 */
import { fetchPlotData } from '../service.js';
import { el, formatMissionTime } from '../utils/format.js';
import {
  GLOBAL_CONFIG,
  POINT_COLOURS,
  globalFigures,
} from '../utils/globalFigures.js';

const FRAME_DELAY_MS = 1500;
const GIF_LIBRARY_URL =
  'https://cdn.jsdelivr.net/npm/gifshot@0.4.5/dist/gifshot.min.js';
const GIF_PANEL = { width: 480, height: 360 };
const GIF_HEADER_HEIGHT = 40;
const GIF_FRAME_SECONDS = 0.8;

const PLOT_CONFIG = {
  displaylogo: false,
  responsive: true,
  displayModeBar: false,
};

const theater = {
  /** @type {Array<Object>} Observations to step through, in time order. */
  playlist: [],
  /** @type {{source: (string|null), quality: string, observations: Array}} */
  summary: { source: null, quality: '', observations: [] },
  index: 0,
  playing: false,
  /** Increments with each frame so stale responses are ignored. */
  frame: 0,
  /** @type {Map<string, Promise<Object>>} Figures per observation and type. */
  figures: new Map(),
};

const elements = {};

// ---------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------

/**
 * Fetch (once) an observation's figure of one plot type, over all its GTIs.
 *
 * @param {string} obsId - Observation ID.
 * @param {string} plotType - Kebab-case plot type.
 * @returns {Promise<Object>} The figure, or `{error}`.
 */
function getFigure(obsId, plotType) {
  const key = `${theater.summary.quality}:${obsId}:${plotType}`;
  if (!theater.figures.has(key)) {
    theater.figures.set(
      key,
      fetchPlotData(obsId, theater.summary.quality, 'all', [plotType])
        .then((response) =>
          response.plotDivs?.[0] ?? { error: response.error || 'No data' },
        )
        .catch(() => {
          theater.figures.delete(key);
          return { error: 'Could not load this plot' };
        }),
    );
  }
  return theater.figures.get(key);
}

/**
 * Draw a server figure into a theater panel, filling the panel.
 *
 * @param {HTMLElement} plot - The panel's plot element.
 * @param {Object} figure - Figure from `getFigure`.
 * @returns {Promise<void>} Resolves once drawn.
 */
async function drawFigure(plot, figure) {
  if (figure.error) {
    Plotly.purge(plot);
    plot.replaceChildren(
      el('p', { className: 'theater__empty', text: figure.error }),
    );
    return;
  }
  if (plot.querySelector('.theater__empty')) plot.replaceChildren();

  const layout = {
    ...figure.layout,
    autosize: true,
    width: undefined,
    height: undefined,
    title: undefined,
    margin: { l: 58, r: 12, t: 12, b: 58 },
  };
  await Plotly.react(plot, figure.data, layout, PLOT_CONFIG);
}

/**
 * Marker style for the global figures: the current observation in red, the
 * rest of the sequence in blue and other observations in grey.
 *
 * @param {string} obsId - Observation ID.
 * @returns {{color: string, size: number, role: string}} Marker style.
 */
function styleOf(obsId) {
  if (obsId === String(theater.playlist[theater.index]?.obsId)) {
    return { color: POINT_COLOURS.current, size: 14, role: 'current' };
  }
  if (theater.playlist.some((obs) => String(obs.obsId) === obsId)) {
    return { color: POINT_COLOURS.selected, size: 9, role: 'in sequence' };
  }
  return { color: POINT_COLOURS.other, size: 7, role: 'other' };
}

// ---------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------

/**
 * Show one observation of the sequence.
 *
 * @param {number} index - Position in the playlist.
 * @returns {Promise<boolean>} True if this frame finished drawing, false if a
 *   later frame replaced it first.
 */
async function showFrame(index) {
  const frame = ++theater.frame;
  const observation = theater.playlist[index];
  const obsId = String(observation.obsId);
  theater.index = index;

  elements.title.textContent = obsId;
  elements.meta.textContent =
    `${formatMissionTime(observation.start)} UTC · ` +
    `${observation.gtiCount} GTI${observation.gtiCount === 1 ? '' : 's'} · ` +
    `${index + 1} of ${theater.playlist.length}`;
  elements.slider.value = String(index);
  elements.list.querySelectorAll('.plots-list__button').forEach((button) => {
    const isCurrent = Number(button.dataset.index) === index;
    button.classList.toggle('is-active', isCurrent);
    if (isCurrent) {
      button.setAttribute('aria-current', 'true');
      button.scrollIntoView({ block: 'nearest' });
    } else {
      button.removeAttribute('aria-current');
    }
  });

  const { hid, lightCurve } = globalFigures(
    theater.summary.observations,
    styleOf,
  );
  await Promise.all([
    Plotly.react(elements.globalHid, hid.data, hid.layout, GLOBAL_CONFIG),
    Plotly.react(
      elements.globalLightCurve,
      lightCurve.data,
      lightCurve.layout,
      GLOBAL_CONFIG,
    ),
  ]);

  elements.status.textContent = 'Loading plots…';
  const figures = await Promise.all(
    elements.plots.map((plot) => getFigure(obsId, plot.dataset.plotType)),
  );
  if (frame !== theater.frame) return false;

  await Promise.all(
    elements.plots.map((plot, i) => drawFigure(plot, figures[i])),
  );
  if (window.MathJax?.typesetPromise) await MathJax.typesetPromise();
  elements.status.textContent = '';

  // Warm the cache for the next observation.
  const next = theater.playlist[index + 1];
  if (next) {
    elements.plots.forEach((plot) =>
      getFigure(String(next.obsId), plot.dataset.plotType),
    );
  }
  return frame === theater.frame;
}

/**
 * Move by a number of observations, wrapping around the sequence.
 *
 * @param {number} step - Observations to move by.
 * @returns {Promise<boolean>} Whether the frame finished drawing.
 */
function move(step) {
  const count = theater.playlist.length;
  return showFrame((theater.index + step + count) % count);
}

/**
 * Start or stop playing the sequence.
 *
 * @param {boolean} [play] - Force playing on or off; toggles if omitted.
 * @returns {Promise<void>} Resolves when playing stops.
 */
async function setPlaying(play = !theater.playing) {
  theater.playing = play;
  elements.play.textContent = play ? 'Pause' : 'Play';
  elements.play.setAttribute('aria-pressed', String(play));

  while (theater.playing) {
    await new Promise((resolve) => setTimeout(resolve, FRAME_DELAY_MS));
    if (!theater.playing) break;
    await move(1);
  }
}

// ---------------------------------------------------------------------------
// GIF export
// ---------------------------------------------------------------------------

/**
 * Load the GIF encoder from the CDN the first time it is needed.
 *
 * @returns {Promise<void>} Resolves once `window.gifshot` exists.
 */
function loadGifLibrary() {
  if (window.gifshot) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIF_LIBRARY_URL;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Could not load the GIF encoder'));
    document.head.append(script);
  });
}

/**
 * Render the current frame's six panels onto a canvas, under a header naming
 * the observation.
 *
 * @param {CanvasRenderingContext2D} context - Canvas to draw on.
 * @returns {Promise<void>} Resolves once drawn.
 */
async function drawFrameToCanvas(context) {
  const { width, height } = GIF_PANEL;
  const panels = [
    elements.globalHid,
    elements.globalLightCurve,
    ...elements.plots,
  ];
  const observation = theater.playlist[theater.index];

  context.fillStyle = '#fff';
  context.fillRect(0, 0, context.canvas.width, context.canvas.height);
  context.fillStyle = '#111827';
  context.font = '600 18px Inter, sans-serif';
  context.fillText(
    `${theater.summary.source} · ${observation.obsId} · ` +
      `${formatMissionTime(observation.start)} UTC`,
    16,
    27,
  );

  const images = await Promise.all(
    panels.map((panel) =>
      panel._fullLayout && !panel.querySelector('.theater__empty')
        ? Plotly.toImage(panel, { format: 'png', width, height })
        : null,
    ),
  );
  await Promise.all(
    images.map(
      (source, i) =>
        new Promise((resolve) => {
          if (!source) {
            resolve();
            return;
          }
          const image = new Image();
          image.onload = () => {
            context.drawImage(
              image,
              (i % 3) * width,
              GIF_HEADER_HEIGHT + Math.floor(i / 3) * height,
              width,
              height,
            );
            resolve();
          };
          image.onerror = resolve;
          image.src = source;
        }),
    ),
  );
}

/**
 * Capture every observation of the sequence and download it as a GIF.
 *
 * @returns {Promise<void>} Resolves once saved or failed.
 */
async function saveGif() {
  setPlaying(false);
  elements.gif.disabled = true;
  const start = theater.index;

  try {
    await loadGifLibrary();
    const canvas = el('canvas');
    canvas.width = GIF_PANEL.width * 3;
    canvas.height = GIF_HEADER_HEIGHT + GIF_PANEL.height * 2;
    const context = canvas.getContext('2d');
    const images = [];

    for (let i = 0; i < theater.playlist.length; i += 1) {
      await showFrame(i);
      elements.status.textContent =
        `Capturing ${i + 1} of ${theater.playlist.length}…`;
      await drawFrameToCanvas(context);
      images.push(canvas.toDataURL('image/png'));
    }

    elements.status.textContent = 'Encoding GIF…';
    const result = await new Promise((resolve) => {
      gifshot.createGIF(
        {
          images,
          gifWidth: canvas.width,
          gifHeight: canvas.height,
          interval: GIF_FRAME_SECONDS,
          numFrames: images.length,
        },
        resolve,
      );
    });
    if (result.error) throw new Error(result.errorMsg);

    const link = el('a', {
      attrs: {
        href: result.image,
        download: `nicer_${theater.summary.source}_sequence.gif`,
      },
    });
    link.click();
    elements.status.textContent = 'GIF saved.';
  } catch (error) {
    console.error('Error saving GIF:', error);
    elements.status.textContent = 'Could not save the GIF.';
  } finally {
    elements.gif.disabled = false;
    showFrame(start);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Open the theater for a sequence of observations.
 *
 * @param {Array<Object>} playlist - Observations from `fetchSourceSummary`,
 *   in time order.
 * @param {{source: string, quality: string, observations: Array}} summary -
 *   The source summary, for the global figures.
 * @returns {void}
 */
export function openTheater(playlist, summary) {
  if (!elements.dialog || playlist.length === 0) return;

  theater.playlist = playlist;
  theater.summary = summary;
  theater.index = 0;

  elements.source.textContent = summary.source;
  elements.slider.max = String(playlist.length - 1);
  elements.list.replaceChildren(
    ...playlist.map((obs, index) => {
      const button = el('button', {
        className: 'plots-list__button',
        attrs: { type: 'button', 'data-index': index },
      });
      button.append(
        el('span', { className: 'plots-list__primary', text: obs.obsId }),
        el('span', {
          className: 'plots-list__secondary',
          text: formatMissionTime(obs.start).slice(0, 10),
        }),
      );
      const item = el('li', { className: 'plots-list__item' });
      item.append(button);
      return item;
    }),
  );

  elements.dialog.showModal();
  showFrame(0);
}

/**
 * Find the theater's elements and bind its controls.
 *
 * @returns {void}
 */
export function initTheater() {
  const byId = (id) => document.getElementById(id);
  Object.assign(elements, {
    dialog: byId('theater'),
    source: byId('theater-source'),
    title: byId('theater-title'),
    meta: byId('theater-meta'),
    globalHid: byId('theater-global-hid'),
    globalLightCurve: byId('theater-global-lc'),
    plots: [...document.querySelectorAll('.theater__plot[data-plot-type]')],
    list: byId('theater-list'),
    play: byId('theater-play'),
    slider: byId('theater-slider'),
    status: byId('theater-status'),
    gif: byId('theater-gif'),
  });
  if (!elements.dialog) return;

  byId('theater-close').addEventListener('click', () =>
    elements.dialog.close(),
  );
  elements.dialog.addEventListener('close', () => setPlaying(false));
  byId('theater-prev').addEventListener('click', () => move(-1));
  byId('theater-next').addEventListener('click', () => move(1));
  elements.play.addEventListener('click', () => setPlaying());
  elements.gif.addEventListener('click', saveGif);
  elements.slider.addEventListener('input', () =>
    showFrame(Number(elements.slider.value)),
  );
  elements.list.addEventListener('click', (event) => {
    const button = event.target.closest('[data-index]');
    if (button) showFrame(Number(button.dataset.index));
  });
  elements.dialog.addEventListener('keydown', (event) => {
    if (event.target === elements.slider) return;
    if (event.key === 'ArrowRight') move(1);
    if (event.key === 'ArrowLeft') move(-1);
  });
}

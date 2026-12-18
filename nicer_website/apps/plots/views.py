"""
Main functions for backend functionality of the interactive plot page.
"""
import os
import logging as log
from typing import Any, cast

import numpy as np
from django.conf import settings
from django.core.cache import cache
from django.shortcuts import render
from django.db.models import Q, QuerySet
from django.http import HttpRequest, JsonResponse, HttpResponse

from src.utils.utils import recursive_snake_to_camel
from src.apps.plots.hardness_intensity_preprocessing import mean_hardness_intensity
from nicer_website.apps.file_mgr.models import Item
from nicer_website.apps.plots.utils import (
    PLOTS,
    PlotRequest,
    parse_num_query,
    process_plots,
)

LOGGER: log.Logger = log.getLogger(__name__)


def fetch_partial_obs(request: HttpRequest, count: int = 5) -> JsonResponse:
    """
    Queries the database when searching for an observation or source to return a list of
    observations or sources for autocomplete.

    Parameters
    ----------
    request : HttpRequest
        Request containing 'obs_id' or 'source' for search.
    count : int, default=5
        Maximum number of suggestions to return.

    Returns
    -------
    JsonResponse
        JSON with matching items.
    """
    suggests: QuerySet[Item]
    plot_req: PlotRequest = PlotRequest.from_request(request)

    if plot_req.obs_search and plot_req.obs_id:
        suggests = Item.objects.filter(
            name__startswith=plot_req.obs_id,
            path=Item.root,
            type=Item.dir,
        ).order_by('obs_id')[:count].values_list('obs_id', flat=True)
    elif plot_req.source:
        suggests = Item.objects.filter(
            source__istartswith=plot_req.source,
            path=Item.root,
            type=Item.dir,
        ).distinct().order_by('source')[:count].values_list('source', flat=True)
    else:
        return JsonResponse({'error': 'No observation ID or source name provided'})

    if suggests:
        return JsonResponse({'suggestions': list(suggests)})
    return JsonResponse({
        'error': f'No suggestions found for {"ObsID" if plot_req.obs_search else "source"}: '
                 f'{plot_req.obs_id if plot_req.obs_search else plot_req.source}',
    })


def plots(request: HttpRequest) -> HttpResponse:
    """
    Loads the interactive plot page.

    Parameters
    ----------
    request : HttpRequest
        Request for the interactive plot page

    Returns
    -------
    HttpResponse
        Interactive plot page
    """
    return render(request, 'plots/plot.html')


def fetch_obs_data(request: HttpRequest) -> JsonResponse:
    """
    Fetches observation data for the given request.

    Parameters
    ----------
    request : HttpRequest
        Request containing the observation ID or source name.

    Returns
    -------
    JsonResponse
        JSON response with the observation data.
    """
    search: str
    files: QuerySet[Item]
    plot_req: PlotRequest = PlotRequest.from_request(request)

    files = Item.objects.filter(
        quality=plot_req.quality,
        type=Item.file,
        gti__isnull=False,
        **{'obs_id': plot_req.obs_id} if plot_req.obs_search else {'source': plot_req.source}
    ).distinct('obs_id', 'gti').order_by('obs_id', 'gti')

    if not files:
        search = f'observation ID: {plot_req.obs_id}' \
            if plot_req.obs_search else f"source: {plot_req.source}"
        return JsonResponse({
            'error': f'No data found for {search} with quality: {plot_req.quality}'
        })
    return JsonResponse({'data': recursive_snake_to_camel(list(files.values(
        'gti',
        'obs_id',
        'ra',
        'dec',
        'tstop_tt',
        'tstart_tt',
        'ndets_used',
        'ushoot_net_rate',
        'oshoot_net_rate',
        'goodx_0p5_12_rate',
        'source',
    )))})


def _comparison_files(plot_req: PlotRequest) -> QuerySet[Item]:
    """
    Files for a plot comparing several observations, each with its own GTI selection.

    Parameters
    ----------
    plot_req : PlotRequest
        Request whose observations list the observation IDs and GTI queries to plot.

    Returns
    -------
    QuerySet[Item]
        Matching files of the requested quality.
    """
    obs_id: int
    gti_query: str
    selection: Q = Q()

    for obs_id, gti_query in plot_req.observations:
        gti_nums: list[int] = parse_num_query(gti_query)
        selection |= Q(obs_id=obs_id, gti__in=gti_nums) if gti_nums else Q(obs_id=obs_id)

    plot_req.combined_obs_ids = [obs_id for obs_id, _ in plot_req.observations]
    return Item.objects.filter(selection, quality=plot_req.quality, type=Item.file)


def fetch_plot_data(request: HttpRequest) -> JsonResponse:
    """
    Generates the requested plots for an observation's GTIs, or for several observations
    together when the request lists observations.

    Parameters
    ----------
    request : HttpRequest
        Request with the observation ID (or observations), quality, GTI query, plot types and
        screening options.

    Returns
    -------
    JsonResponse
        JSON response with the Plotly figures and plot metadata, or an error.
    """
    gti_nums: list[int]
    files: QuerySet[Item]
    plot_req : PlotRequest = PlotRequest.from_request(request)

    if len(plot_req.observations) > 1:
        files = _comparison_files(plot_req)

        if not files.exists():
            return JsonResponse({
                'error': f'No data found for observation IDs: '
                         f'{", ".join(map(str, plot_req.combined_obs_ids))} with quality: '
                         f'{plot_req.quality}',
            })
        return _plot_response(files, plot_req)

    files = Item.objects.filter(
        obs_id=plot_req.obs_id,
        quality=plot_req.quality,
        type=Item.file,
    )

    if not files.exists():
        return JsonResponse({
            'error': f'No data found for observation ID: {plot_req.obs_id} with quality: '
                     f'{plot_req.quality}',
        })

    if plot_req.gti_query == 'all':
        pass
    elif plot_req.gti_query:
        gti_nums = parse_num_query(plot_req.gti_query)
        files = files.filter(gti__in=gti_nums)
    else:
        files = files.filter(gti=cast(Item, files.order_by('gti').first()).gti)

    if not files.exists():
        return JsonResponse({
            'error': f'No data found for observation ID: {plot_req.obs_id} with quality: '
                     f'{plot_req.quality} and GTI query: {plot_req.gti_query}',
        })

    return _plot_response(files, plot_req)


def _plot_response(files: QuerySet[Item], plot_req: PlotRequest) -> JsonResponse:
    """
    Generates the requested plots for the given files.

    Parameters
    ----------
    files : QuerySet[Item]
        Files to plot.
    plot_req : PlotRequest
        Plot settings.

    Returns
    -------
    JsonResponse
        JSON response with the Plotly figures and plot metadata.
    """
    max_gti, plot_divs, default_binnings, screening_summaries = process_plots(files, plot_req)
    return JsonResponse({
        'plotDivs': plot_divs,
        'obsID': plot_req.obs_id,
        'quality': plot_req.quality,
        'spectrum': PLOTS['spectrum'].exists,
        'summedSpectrum': PLOTS['summed_spectrum'].exists,
        'lightCurve': PLOTS['light_curve'].exists,
        'powerSpectrum': PLOTS['power_density_spectrum'].exists,
        'hardnessIntensity': PLOTS['hardness_intensity_diagram'].exists,
        'maxGTI': max_gti,
        'defaultBinnings': default_binnings,
        'screeningSummaries': screening_summaries,
    })


def fetch_source_summary(request: HttpRequest) -> JsonResponse:
    """
    Summarises every observation of a source for the global HID and long-term light curve:
    start time, GTI count, hardness (4-12 keV / 2-4 keV) and mean intensity.

    Parameters
    ----------
    request : HttpRequest
        Request containing the source name and quality.

    Returns
    -------
    JsonResponse
        JSON response with one entry per observation, ordered by start time, or an error.
    """
    obs_id: int
    paths: list[str]
    summary: tuple[float, float] | None
    observations: list[dict[str, Any]] = []
    files_by_obs: dict[int, list[Item]] = {}
    plot_req: PlotRequest = PlotRequest.from_request(request)
    files: QuerySet[Item] = Item.objects.filter(
        source=plot_req.source,
        quality=plot_req.quality,
        type=Item.file,
        file_type=PLOTS['hardness_intensity_diagram'].file_type,
    ).exclude(name__regex=r'_BAND\d+').order_by('obs_id', 'gti')

    for file in files:
        files_by_obs.setdefault(file.obs_id, []).append(file)

    for obs_id, obs_files in files_by_obs.items():
        paths = [os.path.join(settings.DATA_DIR, file.path, file.name) for file in obs_files]
        cache_key: str = f'source-summary:{plot_req.quality}:{obs_id}:{len(paths)}'
        summary = cache.get(cache_key)

        if summary is None:
            summary = mean_hardness_intensity(paths)

            if summary is not None:
                cache.set(cache_key, summary, timeout=60 * 60 * 24 * 7)

        if summary is None:
            continue

        observations.append({
            'obs_id': obs_id,
            'start': min(file.tstart_tt for file in obs_files if file.tstart_tt is not None)
            if any(file.tstart_tt is not None for file in obs_files) else None,
            'gti_count': len({file.gti for file in obs_files}),
            'hardness': summary[0],
            'intensity': summary[1],
        })

    if not observations:
        return JsonResponse({
            'error': f'No light curves found for source: {plot_req.source} with quality: '
                     f'{plot_req.quality}',
        })

    observations.sort(key=lambda obs: (obs['start'] is None, obs['start'] or 0, obs['obs_id']))
    return JsonResponse(recursive_snake_to_camel({
        'source': plot_req.source,
        'observations': observations,
    }))

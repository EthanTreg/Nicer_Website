"""
Main functions for backend functionality of the interactive plot page.
"""
import os
import logging as log
from typing import Any, cast

import numpy as np
from django.shortcuts import render
from django.db.models import QuerySet
from django.http import HttpRequest, JsonResponse, HttpResponse

from src.utils.utils import recursive_snake_to_camel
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


def fetch_plot_data(request: HttpRequest) -> JsonResponse:
    gti_nums: list[int]
    files: QuerySet[Item]
    plot_req : PlotRequest = PlotRequest.from_request(request)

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

    if plot_req.gti_query:
        gti_nums = parse_num_query(plot_req.gti_query)
        files = files.filter(gti__in=gti_nums)
    else:
        files = files.filter(gti=cast(Item, files.order_by('gti').first()).gti)

    if not files.exists():
        return JsonResponse({
            'error': f'No data found for observation ID: {plot_req.obs_id} with quality: '
                     f'{plot_req.quality} and GTI query: {plot_req.gti_query}',
        })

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

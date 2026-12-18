"""
Utility functions and classes for the plots application.
"""
import os
import re
import json
import logging as log
from typing import Callable, Any, cast
from dataclasses import dataclass, field

import numpy as np
from astropy.io import fits
from django.conf import settings
from django.db.models import QuerySet
from django.http import HttpRequest, JsonResponse

from nicer_website.apps.file_mgr.models import Item
from src.apps.plots.spectrum_preprocessing import spectrum_plot
from src.utils.utils import dict_to_snake, recursive_kebab_to_snake
from src.apps.plots.light_curve_preprocessing import light_curve_plot
from src.apps.plots.power_density_processing import get_pds_data_and_plot
from src.apps.plots.summed_spectrum_preprocessing import summed_spectrum_plot
from src.apps.plots.hardness_intensity_preprocessing import get_hid_data_and_plot
from src.utils.background_screening import screen_gti_files, get_screening_summary


LOGGER: log.Logger = log.getLogger(__name__)


@dataclass
class PlotType:
    """
    Dataclass for a specific type of plot and its requirements.

    Attributes
    ----------
    exists : bool
        Flag to indicate if data exists for this plot type
    min_value : int
        Minimum value or binning size for the plot
    file_type : str
        The expected file extension/type (e.g., 'jsgrp')
    function : Callable
        The plotting function to generate the HTML div
    """
    exists: bool
    min_value: int
    file_type: str
    function: Callable[..., str]


@dataclass
class PlotRequest:
    """
    Dataclass for plot request parameters from an HttpRequest.

    Attributes
    ----------
    obs_search : bool
        Flag indicating if the search is by observation ID (True) or source name (False)
    apply_screening : bool
        Whether to apply background screening
    obs_id : int | None
        Observation ID
    min_value : float
        Minimum value for adaptive binning or plotting
    source : str
        Source name
    quality : str
        Pipeline quality
    gti_query : str | list[str]
        GTI query string or list of GTIs
    combined_obs_ids : list[int] | None
        List of combined observation IDs for multi-observation plots
    observations : list[tuple[int, str]]
        Observation IDs and their GTI queries for a plot comparing several observations
    plot_types : list[str]
        List of plot types to generate
    screening_params : dict[str, Any]
        Parameters for screening
    """
    obs_search: bool = True
    apply_screening: bool = False
    obs_id: int | None = None
    min_value: float = 0
    source: str = ''
    quality: str = ''
    gti_query: str | list[str] = ''
    combined_obs_ids: list[int] = field(default_factory=list)
    observations: list[tuple[int, str]] = field(default_factory=list)
    plot_types: list[str] = field(default_factory=list)
    screening_params: dict[str, Any] = field(default_factory=dict)

    def __repr__(self) -> str:
        """
        String representation of the PlotRequest.

        Returns
        -------
        str
            A string representation of the PlotRequest instance.
        """
        args: str = ', '.join(
            f'{key}={value}' for key, value in self.__dict__.items() if value
        )
        return f'PlotRequest({args})'

    @classmethod
    def from_request(cls, request: HttpRequest) -> 'PlotRequest':
        """
        Creates a PlotRequest instance from an HttpRequest object.

        Parameters
        ----------
        request : HttpRequest
            The incoming HTTP request.

        Returns
        -------
        PlotRequest
            A new PlotRequest containing standard parameters.
        """
        combined_obs_ids: list[int] = []
        data: dict[str, Any] = recursive_kebab_to_snake(dict_to_snake(
            (request.GET or request.POST).dict() or json.loads(request.body),
        ))

        if 'combined_obs_ids' in data and data['combined_obs_ids']:
            combined_obs_ids = [int(obs) for obs in data['combined_obs_ids'].split(',')]

        instance: PlotRequest = cls(
            obs_search=data.pop('obs_search', True),
            apply_screening=data.pop('apply_screening', False),
            obs_id=data.pop('obs_id', None) or None,
            min_value=float(data.pop('min_value', data.pop('binning', 0)) or 0),
            source=data.pop('source', ''),
            quality=data.pop('quality', '').lower(),
            gti_query=data.pop('gti_query', ''),
            combined_obs_ids=combined_obs_ids,
            observations=[
                (int(obs['obs_id']), str(obs.get('gti_query', '')))
                for obs in map(dict_to_snake, data.pop('observations', None) or [])
            ],
            screening_params=dict_to_snake(data.pop('screening_params', {}))
        )

        for key, value in data.items():
            key = key.replace('-', '_')

            if key == 'csrfmiddlewaretoken':
                continue
            if key == 'plot_type':
                instance.plot_types.append(value.replace('-', '_'))
                continue
            if key == 'plot_types':
                instance.plot_types.extend([val.replace('-', '_') for val in value])
                continue
            if key not in PLOTS:
                LOGGER.warning(f'Unknown request argument: {key}={value}')
                continue

            instance.plot_types.append(key)
        return instance


PLOTS: dict[str, PlotType] = {
    'spectrum': PlotType(False, 0, 'jsgrp', spectrum_plot),
    'light_curve': PlotType(False, 100, 'lc.gz', light_curve_plot),
    'summed_spectrum': PlotType(False, 0, 'jsgrp', summed_spectrum_plot),
    'power_density_spectrum': PlotType(False, 10, 'pds', get_pds_data_and_plot),
    'hardness_intensity_diagram': PlotType(False, 25, 'lc.gz', get_hid_data_and_plot),
}


def parse_num_query(num_query: str) -> list[int]:
    """
    Parses a number query string into a list of numbers.

    Parameters
    ----------
    num_query : str
        Number query string containing individual numbers and/or ranges (e.g. "1,3-5,7")

    Returns
    -------
    list[int]
        List of numbers extracted from the query
    """
    nums: list[int] = []
    if not num_query:
        return nums

    parts: list[str] = re.sub(r'[^\d,-]', '', str(num_query)).split(',')

    for part in parts:
        if not part:
            continue
        if re.match(r'^\d+-\d+$', part):
            start, end = map(int, part.split('-'))
            nums.extend(range(start, end + 1))
        elif part.isdigit():
            nums.append(int(part))
    return sorted(set(nums))


def calculate_default_binning(file_path: str, plot_type: str) -> int:
    """
    Calculate default binning to reduce number of plotted points for faster rendering.

    Target: ~500-1000 points per plot for optimal performance.

    Parameters
    ----------
    file_path : str
        Path to the data file
    plot_type : str
        Type of plot (spectrum, light_curve, etc.)

    Returns
    -------
    int
        Calculated default binning value
    """
    if plot_type in ('spectrum', 'summed_spectrum'):
        return _calc_spectrum_binning(file_path)
    if plot_type == 'light_curve':
        return _calc_light_curve_binning(file_path)
    if plot_type == 'power_density_spectrum':
        return 15  # Default significance
    if plot_type == 'hardness_intensity_diagram':
        return 1
    return PLOTS.get(plot_type, PlotType(False, 1, '', lambda: '')).min_value


def _calc_spectrum_binning(file_path: str) -> int:
    """Helper to calculate binning for spectrum plots."""
    try:
        with fits.open(file_path) as hdul:
            if 'SPECTRUM' not in hdul:
                return 1
            counts: np.ndarray = hdul['SPECTRUM'].data['COUNTS']
            total_bins: int = len(counts)
            max_counts: float = float(np.max(counts))

            # Target 500 points
            bin_factor: int = max(1, total_bins // 500)
            min_counts: int = max(1, int(max_counts * 0.01))
            return max(bin_factor, min_counts)
    except Exception as exc:
        LOGGER.warning(f"Error reading fits file for binning: {exc}")
        return 1


def _calc_light_curve_binning(file_path: str) -> int:
    """Helper to calculate binning for light curve plots."""
    try:
        rate: np.ndarray = np.loadtxt(file_path, usecols=[2])
        total_bins: int = len(rate)
        mean_rate: float = float(np.mean(rate))

        bins_to_combine: int = max(1, total_bins // 100)
        min_bins: int = max(1, int(100 / mean_rate)) if mean_rate > 0 else 1

        return max(bins_to_combine, min_bins)
    except Exception as exc:
        LOGGER.warning(f"Error reading light curve data for binning: {exc}")
        return 1


def _gti_labels(
        plot_files: QuerySet[Item],
        file_paths: list[str],
        labels: list[str] | None) -> list[str] | None:
    """
    Trace labels for a plot's files, prefixed by observation ID when they span several.

    Parameters
    ----------
    plot_files : QuerySet[Item]
        Files being plotted, in plotting order.
    file_paths : list[str]
        Paths of those files, in the same order.
    labels : list[str] | None
        Labels given by the caller, used when the files are from one observation.

    Returns
    -------
    list[str] | None
        One label per file, or labels if the files are from one observation.
    """
    obs_gtis: list[tuple[int, int]] = list(plot_files.values_list('obs_id', 'gti'))

    if len({obs_id for obs_id, _ in obs_gtis}) < 2:
        return labels
    if len(obs_gtis) != len(file_paths):
        return labels
    return [f'{obs_id} GTI{gti}' for obs_id, gti in obs_gtis]


def process_plots(
    files: QuerySet[Item],
    plot_req: PlotRequest,
    labels: list[str] | None = None) -> tuple[list[int], list[str], dict[str, int], dict[str, Any]]:
    """
    Process plotting requests for a given set of files.

    Parameters
    ----------
    files : QuerySet[Item]
        The database representations of files to plot.
    plot_req : PlotRequest
        The settings requested for plotting.
    labels : list[str] | None, Optional
        Custom labels for GTIs.

    Returns
    -------
    tuple[list[int], list[str], dict[str, int], dict[str, Any]]
        Maximum GTIs, plot divs, binning information, and screening summaries for each plot type.
    """
    plot_type: str
    bg_dash: str = 'solid'
    gtis: list[int]
    max_gti: list[int] = []
    file_paths: list[str]
    plot_divs: list[str] = []
    bins: dict[str, int] = {}
    screening_summaries: dict[str, Any] = {}
    plot_files: QuerySet[Item]
    plot: PlotType
    last_file: Item

    if not plot_req.plot_types:
        return max_gti, plot_divs, bins, screening_summaries

    for plot_type, plot in PLOTS.items():
        if plot_type not in plot_req.plot_types:
            continue

        plot.exists = True
        plot_files = files.filter(file_type=plot.file_type).exclude(name__regex=r'_BAND\d+')

        if not plot_files.exists():
            continue

        plot_files = plot_files.order_by('obs_id', 'gti')
        max_gti.append(cast(Item, plot_files.last()).gti)
        file_paths = [
            os.path.join(settings.DATA_DIR, file.path, file.name) for file in plot_files
        ]
        gtis = list(plot_files.values_list('gti', flat=True))
        plot_labels = _gti_labels(plot_files, file_paths, labels)
        bins[plot_type] = calculate_default_binning(file_paths[0], plot_type)  # TODO: Pre-bake default binning in database

        if plot_req.apply_screening and plot_type in ('spectrum', 'summed_spectrum'):
            passed_files, passed_gtis, results = screen_gti_files(
                file_paths,
                gtis,
                **plot_req.screening_params,
            )
            summary: dict[str, Any] = get_screening_summary(results)
            screening_summaries[plot_type] = summary

            if passed_files:
                if plot_labels is not None:
                    label_by_path: dict[str, str] = dict(zip(file_paths, plot_labels))
                    plot_labels = [label_by_path[path] for path in passed_files]
                file_paths = passed_files
                gtis = passed_gtis
            else:
                bg_dash = 'dash'
                summary['all_failed'] = True

        plot_divs.append(plot.function(
            plot_req.min_value if plot_req.min_value else bins[plot_type],
            ' '.join(map(str, plot_req.combined_obs_ids))
            if plot_req.combined_obs_ids else plot_req.obs_id,
            file_paths,
            gtis,
            gti_labels=plot_labels,
            **{'bg_dash': bg_dash} if plot_type in ('spectrum', 'summed_spectrum') else {}
        ))
    return max_gti, plot_divs, bins, screening_summaries


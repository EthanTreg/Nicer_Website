"""
Misc functions used elsewhere
"""
import re
from typing import Any

import numpy as np
from numpy import ndarray


def camel_to_snake(name: str) -> str:
    """
    Converts camel case to snake case.

    Parameters
    ----------
    name : str
        Camel case string

    Returns
    -------
    str
        Snake case string
    """
    string: str = re.sub('(.)([A-Z][a-z]+)', r'\1_\2', name)
    return re.sub('([a-z0-9])([A-Z])', r'\1_\2', string).lower()


def dict_to_snake(dict_: dict[str, Any]) -> dict[str, Any]:
    """
    Converts dictionary keys from camel case to snake case.

    Parameters
    ----------
    dict_ : dict
        Dictionary with camel case keys

    Returns
    -------
    dict
        Dictionary with snake case keys
    """
    return {camel_to_snake(k): v for k, v in dict_.items()}


def dict_to_camel(dict_: dict[str, Any]) -> dict[str, Any]:
    """
    Converts dictionary keys from snake case to camel case.

    Parameters
    ----------
    dict_ : dict
        Dictionary with snake case keys

    Returns
    -------
    dict
        Dictionary with camel case keys
    """
    return {snake_to_camel(k): v for k, v in dict_.items()}


def progress_bar(i: int, total: int, text: str = '', **kwargs: Any) -> None:
    """
    Terminal progress bar

    Parameters
    ----------
    i : int
        Current progress
    total : int
        Completion number
    text : str, default = ''
        Optional text to place at the end of the progress bar

    **kwargs
        Optional keyword arguments to pass to print
    """
    filled: int
    length: int = 50
    percent: float
    bar_fill: str
    i += 1

    filled = int(i * length / total)
    percent = i * 100 / total
    bar_fill = '█' * filled + '-' * (length - filled)
    print(f'\rProgress: |{bar_fill}| {int(percent)}%\t{text}\t', end='', **kwargs)

    if i == total:
        print()


def snake_to_camel(name: str) -> str:
    """
    Converts snake case to camel case.

    Parameters
    ----------
    name : str
        Snake case string

    Returns
    -------
    str
        Camel case string
    """
    components: list[str] = name.split('_')
    return components[0] + ''.join(x.title() for x in components[1:])


def recursive_kebab_to_snake(data: Any) -> Any:
    """
    Recursively converts dictionary keys from kebab case to snake case.

    Parameters
    ----------
    data : Any
        Data to convert

    Returns
    -------
    Any
        Data converted to snake case
    """
    if isinstance(data, dict):
        return {k.replace('-', '_'): recursive_kebab_to_snake(v) for k, v in data.items()}
    elif isinstance(data, list):
        return [recursive_kebab_to_snake(item) for item in data]
    else:
        return data


def recursive_snake_to_upper(data: Any) -> Any:
    """
    Recursively converts dictionary keys from snake case to upper case.

    Parameters
    ----------
    data : Any
        Data to convert

    Returns
    -------
    Any
        Data converted to upper case
    """
    if isinstance(data, dict):
        return {k.upper(): recursive_snake_to_upper(v) for k, v in data.items()}
    elif isinstance(data, list):
        return [recursive_snake_to_upper(item) for item in data]
    else:
        return data


def recursive_camel_to_snake(data: Any) -> Any:
    """
    Recursively converts dictionary keys from camel case to snake case.

    Parameters
    ----------
    data : Any
        Data to convert

    Returns
    -------
    Any
        Data converted to snake case
    """
    if isinstance(data, dict):
        return {camel_to_snake(k): recursive_camel_to_snake(v) for k, v in data.items()}
    elif isinstance(data, list):
        return [recursive_camel_to_snake(item) for item in data]
    else:
        return data


def recursive_snake_to_camel(data: Any) -> Any:
    """
    Recursively converts dictionary keys from snake case to camel case.

    Parameters
    ----------
    data : Any
        Data to convert

    Returns
    -------
    Any
        Data converted to camel case
    """
    if isinstance(data, dict):
        return {snake_to_camel(k): recursive_snake_to_camel(v) for k, v in data.items()}
    elif isinstance(data, list):
        return [recursive_snake_to_camel(item) for item in data]
    else:
        return data


def min_bin(
        min_value: int,
        data: ndarray[tuple[int], np.dtype[np.float64]]) -> ndarray[tuple[int], np.dtype[np.int_]]:
    """
    Calculates the bin indices to ensure each bin has the minimum number of counts.

    Parameters
    ----------
    min_value : integer
        Minimum value for each bin
    data : ndarray
        Data to measure the bin counts

    Returns
    -------
    ndarray
        Bin indices
    """
    i: int
    bin_counts: float
    count: float = 0.0
    bins: ndarray[tuple[int], np.dtype[np.int_]] = np.array([0])

    if len(data) == 0:
        return np.array([0])

    if min_value <= 0:
        return np.arange(len(data) + 1)

    for i, bin_counts in enumerate(data[:-1]):
        count += bin_counts

        if count >= min_value:
            bins = np.append(bins, i + 1)
            count = 0.0

    # Handle the last bin - if it's too small, merge with previous bin
    if len(data) > 0:
        if data[-1] < min_value and len(bins) > 1:
            # Don't create a new bin, extend the last one
            bins[-1] = len(data)
        else:
            # Create final bin
            bins = np.append(bins, len(data))

    # Ensure we have at least one bin
    if len(bins) < 2:
        bins = np.array([0, len(data)])
    return bins


def binning(
        bins: ndarray[tuple[int], np.dtype[np.int_]],
        data: ndarray[tuple[int] | tuple[int, int], np.dtype[np.float64]],
        weights: ndarray[tuple[int], np.dtype[np.float64]] | None = None) -> tuple[
            ndarray[tuple[int, int], np.dtype[np.float64]],
            ndarray[tuple[int], np.dtype[np.float64]],
            ndarray[tuple[int, int], np.dtype[np.float64]]]:
    """
    Bin data into bins.

    Parameters
    ----------
    bins : ndarray
        Array of bin edges
    data : ndarray
        Data to bin, can be 2D where the rows correspond to different datasets
        and the first row is used to determine binning
    weights : ndarray, default = None
        Widths of the bins in x-units

    Returns
    -------
    tuple[ndarray, ndarray, ndarray]
        Binned data, bin widths and Poisson uncertainty
    """
    bin_width: float
    bin_counts: ndarray[tuple[int], np.dtype[np.float64]]
    bin_widths: ndarray[tuple[int], np.dtype[np.float64]] = np.array(())
    data_bin: ndarray[tuple[int, int], np.dtype[np.float64]] = np.empty((0, len(data)))
    uncertainty: ndarray[tuple[int, int], np.dtype[np.float64]] = np.empty((0, len(data)))

    if len(bins) < 2:
        raise ValueError("Need at least 2 bin edges")

    # Swaps axes for easier indexing and ensures data is 2D
    if len(data.shape) > 1:
        data = data.swapaxes(0, 1)
    else:
        data = data[:, np.newaxis]

    # Check if data is empty
    if data.shape[0] == 0:
        return np.array([]), np.array([]), np.array([])

    if weights is None:
        weights = np.ones(data.shape[0])

    data = data * weights[:, np.newaxis]

    # Loop through array except for the last bin, and bins data
    for i, idx in enumerate(bins[:-1]):
        end_idx = bins[i + 1]

        # Ensure indices are within bounds
        idx = max(0, min(idx, data.shape[0] - 1))
        end_idx = max(idx + 1, min(end_idx, data.shape[0]))

        bin_width = float(np.sum(weights[idx:end_idx]))
        bin_counts = np.sum(data[idx:end_idx], axis=0)

        bin_widths = np.append(bin_widths, bin_width)

        # Avoid division by zero
        if bin_width > 0:
            data_bin = np.vstack((data_bin, bin_counts / bin_width))
            uncertainty = np.vstack((uncertainty, np.sqrt(np.maximum(bin_counts, 1)) / bin_width))
        else:
            # Handle zero-width bins
            data_bin = np.vstack((data_bin, bin_counts))
            uncertainty = np.vstack((uncertainty, np.sqrt(np.maximum(bin_counts, 1))))

    # Revert shape to input
    if data_bin.shape[1] != 1:
        data_bin = data_bin.swapaxes(0, 1)
        uncertainty = uncertainty.swapaxes(0, 1)
    else:
        data_bin = data_bin[:, 0]
        uncertainty = uncertainty[:, 0]

    return data_bin, bin_widths, uncertainty

"""
Utility functions for file downloads and creating archives.
"""
import os
import zipfile
import tempfile
import logging as log
from pathlib import Path
from django.http import HttpResponse, FileResponse, HttpRequest
from django.conf import settings

LOGGER: log.Logger = log.getLogger(__name__)


def create_obs_archive(obs_id: str, base_path: Path) -> HttpResponse | FileResponse:
    """
    Create a zip archive of an entire observation.

    Parameters
    ----------
    obs_id : str
        Observation ID.
    base_path : Path
        Base path to the data directory.

    Returns
    -------
    HttpResponse | FileResponse
        FileResponse containing the zip, or an HttpResponse with an error.
    """
    obs_path: Path = base_path / obs_id
    if not obs_path.exists():
        return HttpResponse('Observation not found', status=404)

    tmp: tempfile._TemporaryFileWrapper = tempfile.NamedTemporaryFile(suffix='.zip', delete=False)
    try:
        with zipfile.ZipFile(tmp.name, 'w') as archive:
            for root, _, files in os.walk(str(obs_path)):
                for file_name in files:
                    file_path: str = os.path.join(root, file_name)
                    archive_path: str = os.path.relpath(file_path, str(obs_path))
                    archive.write(file_path, archive_path)

        return FileResponse(open(tmp.name, 'rb'), as_attachment=True, filename=f'{obs_id}_full.zip')
    except Exception as exc:
        LOGGER.exception("Error creating OBS archive")
        return HttpResponse(f'Error: {exc}', status=500)


def download_data(request: HttpRequest) -> HttpResponse | FileResponse:
    """
    Handle data downloads for observations and GTIs.

    Parameters
    ----------
    request : HttpRequest
        HTTP request containing 'type', 'obs_id', 'gti_numbers', and 'quality'.

    Returns
    -------
    HttpResponse | FileResponse
        FileResponse with downloaded data, or HttpResponse with error.
    """
    data_type: str | None = request.GET.get('type')
    obs_id: str | None = request.GET.get('obsId')
    gti_numbers_str: str | None = request.GET.get('gti_numbers')
    quality: str | None = request.GET.get('quality')

    if not obs_id:
        return HttpResponse('OBS_ID is required', status=400)
    if not quality:
        return HttpResponse('Quality is required', status=400)

    quality = quality.lower()
    base_path: Path = Path(settings.DATA_DIR)
    jspipe_dir: Path = base_path / obs_id / 'jspipe'

    if not jspipe_dir.exists():
        return HttpResponse(f'Directory not found: {jspipe_dir}', status=404)

    try:
        if data_type == 'gti':
            return _handle_gti_download(obs_id, quality, gti_numbers_str, jspipe_dir)
        if data_type == 'obs':
            return create_obs_archive(obs_id, base_path)

        return HttpResponse('Invalid data type', status=400)
    except Exception as exc:
        LOGGER.exception("Error in download_data")
        return HttpResponse(f'Error: {exc}', status=500)


def _handle_gti_download(
    obs_id: str,
    quality: str,
    gti_numbers_str: str | None,
    jspipe_dir: Path) -> HttpResponse | FileResponse:
    """
    Helper to handle GTI download logic.

    Parameters
    ----------
    obs_id : str
        Observation ID
    quality : str
        Quality of the data
    gti_numbers_str : str | None
        Comma-separated GTI numbers
    jspipe_dir : Path
        Path to the directory
    """
    if not gti_numbers_str:
        gti_files: list[Path] = list(jspipe_dir.glob(f'js_ni{obs_id}*_{quality}_GTI*'))
        if not gti_files:
            return HttpResponse(f'No files found for observation {obs_id}', status=404)

        tmp = tempfile.NamedTemporaryFile(suffix='.zip', delete=False)
        with zipfile.ZipFile(tmp.name, 'w') as archive:
            for file_path in gti_files:
                archive.write(str(file_path), file_path.name)
        return FileResponse(open(tmp.name, 'rb'), as_attachment=True, filename=f'{obs_id}_all_GTI_{quality}.zip')

    gti_numbers: list[str] = gti_numbers_str.split(',')

    if len(gti_numbers) == 1:
        gti_num: str = gti_numbers[0]
        gti_files = list(jspipe_dir.glob(f'js_ni{obs_id}*_{quality}_GTI{gti_num}*'))

        if not gti_files:
            return HttpResponse(f'No files found for GTI{gti_num}', status=404)
        if len(gti_files) == 1:
            return FileResponse(open(str(gti_files[0]), 'rb'), as_attachment=True, filename=gti_files[0].name)

        tmp = tempfile.NamedTemporaryFile(suffix='.zip', delete=False)
        with zipfile.ZipFile(tmp.name, 'w') as archive:
            for file_path in gti_files:
                archive.write(str(file_path), file_path.name)
        return FileResponse(open(tmp.name, 'rb'), as_attachment=True, filename=f'{obs_id}_GTI{gti_num}_{quality}.zip')

    # Multiple GTIs as zip
    tmp = tempfile.NamedTemporaryFile(suffix='.zip', delete=False)
    with zipfile.ZipFile(tmp.name, 'w') as archive:
        files_added: bool = False
        for gti_num in gti_numbers:
            gti_files = list(jspipe_dir.glob(f'js_ni{obs_id}*_{quality}_GTI{gti_num}*'))
            for file_path in gti_files:
                archive.write(str(file_path), file_path.name)
                files_added = True

        if not files_added:
            return HttpResponse('No GTI files found', status=404)

    return FileResponse(
        open(tmp.name, 'rb'),
        as_attachment=True,
        filename=f'{obs_id}_GTI_{"-".join(gti_numbers)}_{quality}.zip'
    )


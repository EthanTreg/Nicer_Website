"""
Webpage loading for home pages.
"""
from django.shortcuts import render
from django.http import HttpRequest, HttpResponse


def about(request: HttpRequest) -> HttpResponse:
    """
    About page with general information about the website and mission

    Parameters
    ----------
    request : HttpRequest
        Http request for the about page

    Returns
    -------
    HttpResponse
        Http response containing the about page
    """
    return render(request, 'pages/about.html')


def data(request: HttpRequest) -> HttpResponse:
    """
    Page with information about data access.

    Parameters
    ----------
    request : HttpRequest
        Http request for the webpage

    Returns
    -------
    HttpResponse
        Http response containing the webpage
    """
    return render(request, 'pages/data.html')


def index(request: HttpRequest) -> HttpResponse:
    """
    Default index function to return homepage

    Parameters
    ----------
    request : HttpRequest
        Http request for the homepage

    Returns
    -------
    HttpResponse
        Http response containing the homepage
    """
    return render(request, 'pages/index.html')


def instruments(request: HttpRequest) -> HttpResponse:
    """
    Instruments page.

    Parameters
    ----------
    request : HttpRequest
        Http request for the webpage

    Returns
    -------
    HttpResponse
        Http response containing the webpage
    """
    return render(request, 'pages/instruments.html')


def mission_details(request: HttpRequest) -> HttpResponse:
    """
    Mission details page with comprehensive information about NICER

    Parameters
    ----------
    request : HttpRequest
        Http request for the mission details page

    Returns
    -------
    HttpResponse
        Http response containing the mission details page
    """
    return render(request, 'pages/mission_details.html')


def publications(request: HttpRequest) -> HttpResponse:
    """
    Publications page.

    Parameters
    ----------
    request : HttpRequest
        Http request for the webpage

    Returns
    -------
    HttpResponse
        Http response containing the webpage
    """
    return render(request, 'pages/publications.html')


def science_details(request: HttpRequest) -> HttpResponse:
    """
    Science details page with information about NICER's scientific objectives

    Parameters
    ----------
    request : HttpRequest
        Http request for the science details page

    Returns
    -------
    HttpResponse
        Http response containing the science details page
    """
    return render(request, 'pages/science_details.html')

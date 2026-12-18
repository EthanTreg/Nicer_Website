"""
URLs for the plots app to call functions in views.
"""
from django.urls import path

from nicer_website.apps.plots import views, download_utils


app_name = 'plots'  # pylint: disable=invalid-name
urlpatterns = [
    path('', views.plots, name='plots'),
    path('fetch_obs_data', views.fetch_obs_data, name='fetch_obs_data'),
    path('download', download_utils.download_data, name='download_data'),
    path('fetch_plot_data', views.fetch_plot_data, name='fetch_plot_data'),
    path('fetch_partial_obs', views.fetch_partial_obs, name='fetch_partial_obs'),
    path('fetch_source_summary', views.fetch_source_summary, name='fetch_source_summary'),
    # path('fetch_partial_obs/<int:count>', views.fetch_partial_obs, name='fetch_partial_obs'),
]

"""
URLs for home pages.
"""
from django.urls import path

from nicer_website.pages import views


app_name = 'pages'

urlpatterns = [
    path('', views.index, name='index'),
    path('data/', views.data, name='data'),
    path('about/', views.about, name='about'),
    path('instruments/', views.instruments, name='instruments'),
    path('publications/', views.publications, name='publications'),
    path('mission-details/', views.mission_details, name='mission'),
    path('science-details/', views.science_details, name='science'),
]

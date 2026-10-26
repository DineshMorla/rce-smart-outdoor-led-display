"""
Vercel Serverless Function Entry Point
RCE Smart Outdoor LED Information Display Board
Ramachandra College of Engineering, Vatluru, Eluru, Andhra Pradesh, India
"""

import os
import sys

# Add repository root directory to sys.path so 'app' and 'services' can be imported
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from app import app


class VercelPathMiddleware:
    """
    WSGI Middleware ensuring clean URL routing on Vercel.
    When Vercel rewrites requests to /api/index, PATH_INFO can be set to
    '/api/index' or '/api/index.py', causing Flask to return 404 Not Found.
    This middleware extracts the original URL from Vercel's X-Matched-Path or
    REQUEST_URI headers and fixes PATH_INFO so Flask routes match correctly.
    """
    def __init__(self, wsgi_app):
        self.wsgi_app = wsgi_app

    def __call__(self, environ, start_response):
        matched_path = environ.get("HTTP_X_MATCHED_PATH")
        raw_uri = environ.get("REQUEST_URI") or environ.get("RAW_URI")
        path_info = environ.get("PATH_INFO", "")

        # If PATH_INFO is the rewritten serverless endpoint
        if path_info in ("/api/index", "/api/index.py", "/api") or path_info.startswith("/api/index"):
            if matched_path and not matched_path.startswith("/api/index"):
                environ["PATH_INFO"] = matched_path.split("?")[0] or "/"
            elif raw_uri and not raw_uri.startswith("/api/index"):
                environ["PATH_INFO"] = raw_uri.split("?")[0] or "/"
            else:
                environ["PATH_INFO"] = "/"

        return self.wsgi_app(environ, start_response)


# Wrap Flask WSGI application with Vercel path correction
app.wsgi_app = VercelPathMiddleware(app.wsgi_app)

# Vercel's Python runtime requires a WSGI callable named 'app'
__all__ = ["app"]

"""
Vercel Serverless Function Entry Point
RCE Smart Outdoor LED Information Display Board
Ramachandra College of Engineering, Vatluru, Eluru, Andhra Pradesh, India
"""

import os
import sys
import urllib.parse
from werkzeug.middleware.proxy_fix import ProxyFix

# Add repository root directory to sys.path so 'app' and 'services' can be imported
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from app import app


class VercelPathMiddleware:
    """
    WSGI Middleware ensuring exact URL routing on Vercel serverless.
    
    Vercel rewrites all requests to /api/index?__path=$1.
    This middleware extracts the original user requested path (__path),
    restores environ['PATH_INFO'] to that path, and cleans environ['QUERY_STRING']
    so Flask routes and request.args match the client request without redirect loops.
    """
    def __init__(self, wsgi_app):
        self.wsgi_app = wsgi_app

    def __call__(self, environ, start_response):
        if "dump_env" in environ.get("QUERY_STRING", ""):
            import json
            safe_env = {k: str(v) for k, v in environ.items() if not any(s in k.lower() for s in ["key", "secret", "pass", "token", "auth"])}
            body = json.dumps(safe_env, indent=2).encode("utf-8")
            start_response("200 OK", [("Content-Type", "application/json"), ("Content-Length", str(len(body)))])
            return [body]

        qs = environ.get("QUERY_STRING", "")
        params = urllib.parse.parse_qs(qs, keep_blank_values=True)

        if "__path" in params:
            # Pop internal rewrite parameter and restore clean PATH_INFO
            captured_path = params.pop("__path")[0]
            clean_path = "/" + captured_path.lstrip("/")
            environ["PATH_INFO"] = clean_path
            
            # Reconstruct clean QUERY_STRING without the __path artifact
            environ["QUERY_STRING"] = urllib.parse.urlencode(params, doseq=True)
        else:
            # Fallback for direct invocations or legacy headers
            p = environ.get("PATH_INFO", "")
            if p in ("/api/index", "/api/index.py", "/api") or p.startswith("/api/index"):
                matched = environ.get("HTTP_X_MATCHED_PATH")
                raw = environ.get("REQUEST_URI") or environ.get("RAW_URI")
                if matched and not matched.startswith("/api/index"):
                    environ["PATH_INFO"] = matched.split("?")[0] or "/"
                elif raw and not raw.startswith("/api/index"):
                    environ["PATH_INFO"] = raw.split("?")[0] or "/"
                else:
                    environ["PATH_INFO"] = "/"

        return self.wsgi_app(environ, start_response)


# Configure reverse proxy headers (HTTPS scheme, host, and client IP)
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)

# Apply Vercel path correction middleware
app.wsgi_app = VercelPathMiddleware(app.wsgi_app)

# Vercel looks for the WSGI callable named 'app'
__all__ = ["app"]

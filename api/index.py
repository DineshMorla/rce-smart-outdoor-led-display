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

# Expose WSGI application object for Vercel Python runtime
from app import app

# Vercel's Python runtime requires a WSGI callable named 'app'
__all__ = ["app"]


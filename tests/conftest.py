"""Shared fixtures for the backend test suite.

The FastAPI app imports its rule engine from the `ai agent/` directory. That
directory has a space in its name and is not a Python package, so it is put on
sys.path here. Tests import the modules directly (they open no network
connections when FAST_MODE is on).
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AI_AGENT_DIR = ROOT / "ai agent"

if str(AI_AGENT_DIR) not in sys.path:
    sys.path.insert(0, str(AI_AGENT_DIR))

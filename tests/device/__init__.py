"""Load the shared keyboard modules as they are loaded in the browser worker."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "protocol"))

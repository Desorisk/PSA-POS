from app.api.deps import router
from app.api import auth, stalls, vendors, rentals, dashboard, reports, settings  # noqa: F401

__all__ = ["router"]

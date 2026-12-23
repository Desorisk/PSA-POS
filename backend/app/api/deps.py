from fastapi import APIRouter, Depends
from app.core.auth import require_user

# All routes registered on this router require a valid POS session token.
router = APIRouter(prefix="/api/v1", dependencies=[Depends(require_user)])

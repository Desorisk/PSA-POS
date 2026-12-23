from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.api.deps import router
from app.core.auth import issue_token, verify_password, require_user
from app.core.config import settings
from app.core.helpers import get_user_by_username
from app.db.session import get_db
from app.schemas import LoginIn, LoginOut, MeOut

public_router = APIRouter(prefix="/api/v1")


@public_router.post("/auth/login", response_model=LoginOut)
def login(payload: LoginIn, db: Session = Depends(get_db)):
    user = get_user_by_username(db, settings.admin_username)
    if (not user or not user.is_active or payload.username != settings.admin_username
            or not verify_password(payload.password, user.password_hash)):
        raise HTTPException(status_code=401, detail="Incorrect username or password")
    return {
        "access_token": issue_token(settings.admin_username),
        "username": settings.admin_username,
        "full_name": user.full_name,
        "role": user.role,
    }


@router.get("/auth/me", response_model=MeOut)
def current_user(username: str = Depends(require_user), db: Session = Depends(get_db)):
    user = get_user_by_username(db, username)
    return {
        "username": username,
        "full_name": user.full_name if user else username,
        "role": user.role if user else "cashier",
    }


@router.get("/pos/access")
def pos_access(username: str = Depends(require_user)):
    return {"access": "granted", "username": username}

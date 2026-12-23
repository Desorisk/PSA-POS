from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select
from app.api import router
from app.api.auth import public_router
from app.core.auth import password_hash
from app.core.config import settings
from app.db.schema_upgrade import ensure_schema
from app.db.session import Base, SessionLocal, engine
from app import models  # noqa: F401
from app.models import User

app = FastAPI(
    title="PSA Market API",
    version="1.0.0",
    description="Stall rental, vendor management, daily/monthly rent charges and POS rent collection API.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def create_tables():
    Base.metadata.create_all(bind=engine)
    ensure_schema(engine)
    db = SessionLocal()
    try:
        email = f"{settings.admin_username}@psa.local"
        if not db.scalar(select(User).where(User.email == email)):
            db.add(User(full_name="Administrator", email=email,
                        password_hash=password_hash(settings.admin_password), role="super_admin"))
            db.commit()
    finally:
        db.close()


@app.get("/health")
def health():
    return {"status": "ok", "service": "psa-market-api"}


app.include_router(public_router)
app.include_router(router)

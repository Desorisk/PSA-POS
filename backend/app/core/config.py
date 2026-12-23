from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://psa_user:change_this_local_password@localhost:5432/psa_market"
    admin_username: str = "admin"
    admin_password: str = "12341234"
    auth_secret: str = "local-development-secret-change-before-deployment"
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

settings = Settings()

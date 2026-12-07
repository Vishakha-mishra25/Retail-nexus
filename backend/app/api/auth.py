from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, EmailStr, Field

from backend.app.auth.auth_service import AuthService, AuthenticationError

router = APIRouter(prefix="/api/v1/auth", tags=["authentication"])
bearer = HTTPBearer(auto_error=False)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


def current_auth_service() -> AuthService:
    return AuthService()


def get_token(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> str:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Authentication required.", headers={"WWW-Authenticate": "Bearer"})
    return credentials.credentials


def require_current_user(token: str = Depends(get_token)):
    try:
        return current_auth_service().verify_token(token)
    except AuthenticationError as exc:
        raise HTTPException(status_code=401, detail=str(exc), headers={"WWW-Authenticate": "Bearer"}) from exc


@router.post("/login")
def login(payload: LoginRequest):
    try:
        return current_auth_service().authenticate(payload.email, payload.password)
    except AuthenticationError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc


@router.post("/logout")
def logout(token: str = Depends(get_token), _user=Depends(require_current_user)):
    try:
        current_auth_service().logout(token)
        return {"status": "logged_out", "message": "Your session has been revoked."}
    except AuthenticationError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc


@router.get("/me")
def me(user=Depends(require_current_user)):
    return {"user": {k: v for k, v in user.items() if k not in {"jti", "expires_at"}}}

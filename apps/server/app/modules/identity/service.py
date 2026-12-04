"""认证域业务用例：注册、登录、刷新令牌、登出。"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import ConflictError, ForbiddenError, UnauthorizedError
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    password_needs_rehash,
    refresh_token_expiry,
    verify_password,
)
from app.modules.audit import AuditService
from app.modules.identity.models import AuthSession
from app.modules.identity.repository import IdentityRepository
from app.modules.identity.schemas import (
    AuthResponse,
    LoginRequest,
    RegisterRequest,
    TokenPair,
)
from app.modules.users import UserOut, UserService


class IdentityService:
    def __init__(self, session: AsyncSession, settings: Settings) -> None:
        self._session = session
        self._settings = settings
        self._repo = IdentityRepository(session)
        self._users = UserService(session)

    # ------------------------------------------------------------------ public
    async def register(self, payload: RegisterRequest) -> AuthResponse:
        if await self._users.find_by_username(payload.username) is not None:
            raise ConflictError("用户名已被占用")
        try:
            user = await self._users.create_user(
                username=payload.username,
                display_name=payload.display_name,
            )
            await self._repo.create_credential(user.id, hash_password(payload.password))
            tokens = await self._start_session(user.id)
            await self._session.refresh(user)
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            raise ConflictError("用户名已被占用") from exc
        await AuditService(self._session).record(
            action="auth.register", actor_id=user.id, target_type="user", target_id=user.id
        )
        return AuthResponse(user=UserOut.model_validate(user), tokens=tokens)

    async def login(self, payload: LoginRequest) -> AuthResponse:
        user = await self._users.find_by_username(payload.username)
        if user is None:
            raise UnauthorizedError("用户名或密码错误")
        if user.status != "active":
            raise ForbiddenError("账号已被禁用，请联系管理员")
        credential = await self._repo.get_credential(user.id)
        if credential is None or not verify_password(payload.password, credential.password_hash):
            raise UnauthorizedError("用户名或密码错误")
        if password_needs_rehash(credential.password_hash):
            await self._repo.update_password_hash(user.id, hash_password(payload.password))
        tokens = await self._start_session(user.id)
        await self._session.refresh(user)
        await self._session.commit()
        await AuditService(self._session).record(
            action="auth.login", actor_id=user.id, target_type="user", target_id=user.id
        )
        return AuthResponse(user=UserOut.model_validate(user), tokens=tokens)

    async def refresh(self, refresh_token: str) -> TokenPair:
        token_hash = hash_refresh_token(refresh_token)
        session = await self._repo.get_active_session_by_refresh_hash(token_hash)
        if session is None:
            raise UnauthorizedError("刷新令牌无效或已过期，请重新登录")
        user = await self._users.find_by_id(session.user_id)
        if user is None or user.status != "active":
            raise UnauthorizedError("账号不可用")
        new_refresh_token = generate_refresh_token()
        await self._repo.rotate_refresh_token(session, hash_refresh_token(new_refresh_token))
        access_token, expires_in = create_access_token(
            self._settings,
            user_id=session.user_id,
            session_id=session.id,
        )
        await self._session.commit()
        return TokenPair(
            access_token=access_token,
            refresh_token=new_refresh_token,
            expires_in=expires_in,
        )

    async def logout(self, session_id: uuid.UUID) -> None:
        session = await self._repo.get_session(session_id)
        if session is not None and session.revoked_at is None:
            await self._repo.revoke_session(session)
            await self._session.commit()

    async def ensure_active_session(self, session_id: uuid.UUID) -> AuthSession:
        """校验登录会话仍然有效（access token 之外的第二道校验，支持踢下线/登出）。"""
        session = await self._repo.get_session(session_id)
        now = datetime.now(UTC)
        if session is None or session.revoked_at is not None or session.expires_at <= now:
            raise UnauthorizedError("登录会话已失效，请重新登录")
        return session

    # ----------------------------------------------------------------- private
    async def _start_session(self, user_id: uuid.UUID) -> TokenPair:
        if self._settings.single_device_login:
            await self._repo.revoke_active_sessions(user_id)
        refresh_token = generate_refresh_token()
        session = await self._repo.create_session(
            user_id=user_id,
            refresh_token_hash=hash_refresh_token(refresh_token),
            expires_at=refresh_token_expiry(self._settings),
        )
        access_token, expires_in = create_access_token(
            self._settings,
            user_id=user_id,
            session_id=session.id,
        )
        return TokenPair(
            access_token=access_token,
            refresh_token=refresh_token,
            expires_in=expires_in,
        )

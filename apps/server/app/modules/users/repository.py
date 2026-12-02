"""用户数据访问层（只允许本模块与同模块 service 使用）。"""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.users.models import User


class UserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        return await self._session.get(User, user_id)

    async def get_by_username(self, username: str) -> User | None:
        result = await self._session.execute(select(User).where(User.username == username))
        return result.scalar_one_or_none()

    async def list_by_ids(self, user_ids: list[uuid.UUID]) -> list[User]:
        if not user_ids:
            return []
        result = await self._session.execute(select(User).where(User.id.in_(user_ids)))
        return list(result.scalars().all())

    async def search_by_username(
        self, query: str, *, limit: int, exclude_id: uuid.UUID | None = None
    ) -> list[User]:
        """按用户名模糊搜索（仅 active 用户）；UI 新建会话/联系人搜索用。"""
        statement = select(User).where(User.status == "active")
        if exclude_id is not None:
            statement = statement.where(User.id != exclude_id)
        statement = statement.where(User.username.ilike(f"%{query}%")).order_by(User.username)
        result = await self._session.execute(statement.limit(limit))
        return list(result.scalars().all())

    async def create(self, *, username: str, display_name: str) -> User:
        user = User(username=username, display_name=display_name)
        self._session.add(user)
        await self._session.flush()
        return user

    async def set_public_key(self, user: User, *, public_key: str, algorithm: str) -> User:
        user.public_key = public_key
        user.key_algorithm = algorithm
        await self._session.flush()
        await self._session.commit()
        return user

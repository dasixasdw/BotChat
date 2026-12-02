"""FastAPI 依赖装配（文件域）：会话 + 配置 + 对象存储。"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.core.storage import LocalDiskStorage, StorageProvider
from app.modules.files.service import FileService

SessionDep = Annotated[AsyncSession, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


@lru_cache(maxsize=8)
def _build_storage(root: Path) -> StorageProvider:
    """同一存储根目录在进程内只建一次（LocalDiskStorage 构造会确保目录存在）。"""
    return LocalDiskStorage(root)


def get_file_storage(settings: SettingsDep) -> StorageProvider:
    """按配置选择存储实现：当前只有本地磁盘，后续 S3/MinIO 在这里切换。"""
    return _build_storage(Path(settings.files_storage_root).resolve())


def get_file_service(
    session: SessionDep,
    settings: SettingsDep,
    storage: Annotated[StorageProvider, Depends(get_file_storage)],
) -> FileService:
    return FileService(session, settings, storage)


FileServiceDep = Annotated[FileService, Depends(get_file_service)]
StorageDep = Annotated[StorageProvider, Depends(get_file_storage)]

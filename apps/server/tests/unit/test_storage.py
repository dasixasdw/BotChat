"""本地存储启动自检（Linux 部署权限问题前置暴露）。"""

from __future__ import annotations

from pathlib import Path

import pytest

from app.core.storage import prepare_storage_root


def test_creates_nested_storage_root(storage_root: Path) -> None:
    root = prepare_storage_root(storage_root / "data" / "storage")
    assert root.is_dir()
    assert root.is_absolute()
    # 自检探针不应残留
    assert list(root.iterdir()) == []


def test_rejects_path_that_is_a_file(storage_root: Path) -> None:
    blocker = storage_root / "storage"
    blocker.write_text("not a directory", encoding="utf-8")
    with pytest.raises(RuntimeError, match="文件存储目录不可用"):
        prepare_storage_root(blocker)

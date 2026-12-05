"""生成 RoboChat 占位图标（纯标准库，无需 Pillow）。

产物：apps/desktop/src-tauri/icons/{32x32.png,128x128.png,128x128@2x.png,icon.png,icon.ico}
用途：Tauri 打包/窗口图标；正式品牌素材替换后重跑即可。
"""

from __future__ import annotations

import struct
import zlib
from pathlib import Path


def _png(size: int) -> bytes:
    center = size / 2
    radius = size * 0.46
    rows: list[bytes] = []
    for y in range(size):
        row = bytearray(b"\x00")
        for x in range(size):
            distance = ((x - center) ** 2 + (y - center) ** 2) ** 0.5
            if distance > radius:
                r, g, b = 7, 11, 20  # 深色底
            else:
                # 靛蓝渐变（左上偏亮）
                t = (x + y) / (2 * size)
                r = int(79 + 70 * t)
                g = int(70 + 90 * t)
                b = 229
            row += bytes((r, g, b, 255))
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def _ico(images: list[tuple[int, bytes]]) -> bytes:
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries = bytearray()
    blobs = bytearray()
    for size, data in images:
        dimension = 0 if size >= 256 else size
        entries += struct.pack(
            "<BBBBHHII",
            dimension,
            dimension,
            0,
            0,
            1,
            32,
            len(data),
            offset,
        )
        blobs += data
        offset += len(data)
    return header + bytes(entries) + bytes(blobs)


def main() -> None:
    out_dir = Path(__file__).resolve().parents[1] / "apps/desktop/src-tauri/icons"
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, size in (
        ("32x32.png", 32),
        ("128x128.png", 128),
        ("128x128@2x.png", 256),
        ("icon.png", 512),
    ):
        (out_dir / name).write_bytes(_png(size))
    (out_dir / "icon.ico").write_bytes(_ico([(32, _png(32)), (256, _png(256))]))
    print(f"icons generated -> {out_dir}")


if __name__ == "__main__":
    main()

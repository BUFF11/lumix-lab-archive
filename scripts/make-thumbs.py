"""Generate small card thumbnails from mirrored after.jpg images.

Usage (requires Pillow):
    python scripts/make-thumbs.py

The site falls back to the full after.jpg when a thumbnail is missing, but
building thumbnails cuts card payload from ~200 KB to ~30 KB per image.
"""

from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
LUTS = ROOT / "assets" / "luts"
SIZE = (640, 427)  # 3:2, enough for 2x 320px cards


def main() -> None:
    made = 0
    skipped = 0
    for folder in sorted(LUTS.iterdir()):
        if not folder.is_dir():
            continue
        source = folder / "after.jpg"
        target = folder / "thumb.jpg"
        if not source.exists():
            skipped += 1
            continue
        if target.exists() and target.stat().st_mtime >= source.stat().st_mtime:
            skipped += 1
            continue
        with Image.open(source) as image:
            image = ImageOps.exif_transpose(image).convert("RGB")
            image = ImageOps.fit(image, SIZE, method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))
            image.save(target, "JPEG", quality=78, optimize=True, progressive=True)
        made += 1
    print(f"thumbnails: {made} created, {skipped} skipped")


if __name__ == "__main__":
    main()
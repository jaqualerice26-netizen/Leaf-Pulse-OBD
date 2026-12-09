#!/usr/bin/env python3
"""
LeafPulse v11.0-p5 Studio Asset Optimizer & Android Adaptive Icon Compiler
- Extracts halo-free transparent alpha from pure OLED #000000 Nano Banana 3 studio renders
- Synthesizes the remaining 10 precision hardware/UI/badge/icon PNGs into assets/v11/raw/
- Verifies true RGBA alpha transparency on all 24 raw PNGs
- Exports Assets 01-22 -> assets/v11/*.webp (asserting <= 3.2 MB total)
- Compiles Assets 23-24 -> Android mipmap-mdpi..xxxhdpi adaptive launcher icons (ic_launcher & ic_launcher_round)
"""

import glob
import math
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ARTIFACT_DIR = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/25485f0c-64ff-4fc9-9605-9a6a02b6a3f6"
)
RAW_DIR = ROOT / "assets" / "v11" / "raw"
WEBP_DIR = ROOT / "assets" / "v11"
RES_DIR = ROOT / "android" / "app" / "src" / "main" / "res"

NANO_ASSETS = {
    "leaf-ze0-3q": ("leaf_ze0_xray_*.jpg", (960, 540)),
    "leaf-aze0-3q": ("leaf_aze0_xray_*.jpg", (960, 540)),
    "leaf-ze1-40-3q": ("leaf_ze1_40_*.jpg", (960, 540)),
    "leaf-ze1-62-3q": ("leaf_ze1_62_*.jpg", (960, 540)),
    "leaf-ze0-side": ("leaf_ze0_side_*.jpg", (960, 540)),
    "leaf-ze1-side": ("leaf_ze1_side_*.jpg", (960, 540)),
    "wheel-alloy-spin": ("wheel_alloy_spin_*.jpg", (384, 384)),
    "chassis-top-ze0": ("chassis_top_ze0_*.jpg", (600, 800)),
    "chassis-top-ze1": ("chassis_top_ze1_*.jpg", (600, 800)),
    "pack-cutaway-iso": ("pack_cutaway_iso_*.jpg", (960, 540)),
    "leaf-charging-ac-3q": ("leaf_charging_ac_*.jpg", (960, 540)),
    "component-obd-dongle": ("component_obd_dongle_*.jpg", (440, 440)),
    "component-12v-agm": ("component_12v_agm_*.jpg", (440, 440)),
    "component-hvac-thermal": ("component_hvac_thermal_*.jpg", (440, 440)),
}


def find_latest_artifact(pattern: str) -> Path:
    matches = sorted(ARTIFACT_DIR.glob(pattern))
    if not matches:
        raise FileNotFoundError(f"Missing generated artifact matching {pattern} in {ARTIFACT_DIR}")
    return matches[-1]


def extract_black_void_alpha(img: Image.Image, soft_thresh: float = 34.0) -> Image.Image:
    """Convert pure #000000/#030508 void surround into clean transparent alpha while preserving interior dark chassis."""
    rgba = img.convert("RGBA")
    arr = np.array(rgba, dtype=np.float32)
    h, w, _ = arr.shape
    rgb = arr[:, :, :3]
    lum = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]
    sat = np.max(rgb, axis=2) - np.min(rgb, axis=2)

    # Mark near-black low-saturation pixels as 0 (flood-fill exterior perimeter with 128 in C via RGB Pillow)
    mask_u8 = np.where((lum < soft_thresh) & (sat < 24.0), 0, 255).astype(np.uint8)
    mask_img = Image.fromarray(np.stack([mask_u8, mask_u8, mask_u8], axis=-1), mode="RGB")
    for x in range(0, w, 4):
        if mask_img.getpixel((x, 0))[0] == 0:
            ImageDraw.floodfill(mask_img, (x, 0), (128, 128, 128), thresh=10)
        if mask_img.getpixel((x, h - 1))[0] == 0:
            ImageDraw.floodfill(mask_img, (x, h - 1), (128, 128, 128), thresh=10)
    for y in range(0, h, 4):
        if mask_img.getpixel((0, y))[0] == 0:
            ImageDraw.floodfill(mask_img, (0, y), (128, 128, 128), thresh=10)
        if mask_img.getpixel((w - 1, y))[0] == 0:
            ImageDraw.floodfill(mask_img, (w - 1, y), (128, 128, 128), thresh=10)

    exterior = np.array(mask_img)[:, :, 0] == 128
    alpha = np.where(exterior, 0, 255).astype(np.uint8)
    alpha_img = Image.fromarray(alpha, mode="L").filter(ImageFilter.GaussianBlur(radius=0.8))
    arr[:, :, 3] = np.where(exterior, 0, np.array(alpha_img, dtype=np.uint8))
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")


def build_dcfc_variant(ac_rgba: Image.Image) -> Image.Image:
    """Asset 12: high-intensity CHAdeMO cyan/copper-amber DCFC conduit & pack glow variant."""
    arr = np.array(ac_rgba, dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    # Shift violet/emerald charging aura toward high-intensity cyan (#06B6D4) + copper-amber (#F97316) DCFC pulses
    violet_mask = (b > g * 0.95) & (b > 90) & (a > 20)
    arr[violet_mask, 0] = np.clip(arr[violet_mask, 0] * 1.45 + 65, 0, 255)
    arr[violet_mask, 1] = np.clip(arr[violet_mask, 1] * 1.05 + 25, 0, 255)
    arr[violet_mask, 2] = np.clip(arr[violet_mask, 2] * 0.45, 0, 255)
    # Enhance emerald conduit brightness to high-voltage cyan
    em_mask = (g > 150) & (r < 120) & (a > 20)
    arr[em_mask, 2] = np.clip(arr[em_mask, 2] + 35, 0, 255)
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")


def build_cell_module_macro(pack_rgba: Image.Image) -> Image.Image:
    """Asset 16: Macro engineering cutaway of a single 2P2S battery cell module with copper tabs & shunt leads."""
    w, h = pack_rgba.size
    crop = pack_rgba.crop((int(w * 0.14), int(h * 0.22), int(w * 0.62), int(h * 0.64))).resize((960, 540), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (960, 540), (0, 0, 0, 0))
    # Radial edge mask so macro module floats with transparent alpha
    mask = Image.new("L", (960, 540), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([40, 36, 920, 504], radius=72, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(26))
    crop_arr = np.array(crop)
    mask_arr = np.array(mask, dtype=np.float32) / 255.0
    crop_arr[:, :, 3] = (crop_arr[:, :, 3].astype(np.float32) * mask_arr).astype(np.uint8)
    canvas = Image.fromarray(crop_arr, mode="RGBA")
    d = ImageDraw.Draw(canvas)
    # Copper collector busbars & silver sense shunt harness overlay
    d.rounded_rectangle([120, 150, 240, 184], radius=6, fill=(249, 115, 22, 235), outline=(255, 200, 150, 220), width=2)
    d.rounded_rectangle([720, 150, 840, 184], radius=6, fill=(200, 209, 220, 235), outline=(255, 255, 255, 220), width=2)
    d.line([(240, 167), (355, 167)], fill=(16, 232, 184, 240), width=5)
    d.line([(605, 167), (720, 167)], fill=(56, 189, 248, 240), width=5)
    return canvas


def build_face_thumb(mode: str, hero_img: Image.Image, pack_img: Image.Image) -> Image.Image:
    """Assets 17-20: 3:4 OLED Watch-Face Picker Carousel thumbnails (480x640 transparent rounded glass)."""
    W, H = 480, 640
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # Smoked obsidian watch-face shell
    d.rounded_rectangle([16, 16, W - 16, H - 16], radius=54, fill=(8, 12, 18, 245), outline=(45, 58, 76, 255), width=3)

    if mode == "glance":
        d.line([(48, 210), (W - 48, 210)], fill=(38, 45, 53, 255), width=2)
        d.line([(48, 420), (W - 48, 420)], fill=(38, 45, 53, 255), width=2)
        # Giant battery arc / bar cue
        d.rounded_rectangle([54, 96, 360, 158], radius=22, fill=(16, 232, 184, 230))
        d.rounded_rectangle([54, 268, 310, 314], radius=16, fill=(6, 182, 212, 220))
        d.rounded_rectangle([54, 470, 426, 540], radius=24, fill=(16, 232, 184, 42), outline=(16, 232, 184, 210), width=2)
    elif mode == "studio":
        car = hero_img.copy()
        car.thumbnail((420, 240), Image.Resampling.LANCZOS)
        img.alpha_composite(car, ((W - car.width) // 2, 150))
        d.rounded_rectangle([50, 428, W - 50, 444], radius=8, fill=(24, 34, 46, 255))
        d.rounded_rectangle([50, 428, 340, 444], radius=8, fill=(16, 232, 184, 240))
        d.rounded_rectangle([50, 480, 228, 560], radius=20, fill=(18, 24, 34, 255), outline=(56, 70, 90, 220), width=2)
        d.rounded_rectangle([252, 480, 430, 560], radius=20, fill=(18, 24, 34, 255), outline=(56, 70, 90, 220), width=2)
    elif mode == "pro":
        # 96-cell top strip
        for i in range(32):
            bx = 44 + i * 12
            bh = 55 + ((i * 17) % 45)
            col = (16, 232, 184, 235) if i != 9 else (245, 158, 11, 245)
            d.rectangle([bx, 180 - bh, bx + 8, 180], fill=col)
        # 3x3 precision ruled matrix
        for r in range(3):
            for c in range(3):
                x0, y0 = 44 + c * 134, 215 + r * 92
                d.rectangle([x0, y0, x0 + 124, y0 + 82], fill=(12, 17, 25, 255), outline=(38, 45, 53, 255), width=2)
                d.rounded_rectangle([x0 + 16, y0 + 46, x0 + 96, y0 + 62], radius=5, fill=(6, 182, 212, 195))
        # Bottom 4 TPMS/Temp bars
        for i in range(4):
            x0 = 44 + i * 100
            d.rounded_rectangle([x0, 510, x0 + 90, 568], radius=12, fill=(16, 232, 184, 48), outline=(38, 45, 53, 255), width=2)
    else:  # lab
        p = pack_img.copy()
        p.thumbnail((420, 230), Image.Resampling.LANCZOS)
        img.alpha_composite(p, ((W - p.width) // 2, 70))
        # Oscilloscope & dQ/dV spectral trace
        pts_a = [(44 + i * 16, int(410 - 52 * math.sin(i * 0.45) - 24 * math.exp(-((i - 12) ** 2) / 14))) for i in range(25)]
        pts_b = [(44 + i * 16, int(520 - 38 * math.cos(i * 0.35))) for i in range(25)]
        d.line(pts_a, fill=(16, 232, 184, 255), width=4)
        d.line(pts_b, fill=(249, 115, 22, 240), width=4)
    return img


def build_verification_seal(verified: bool) -> Image.Image:
    """Assets 21-22: 512x512 brushed titanium & emerald/crimson holographic verification seal."""
    S = 512
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    accent = (16, 232, 184, 255) if verified else (239, 68, 68, 255)
    glow = (16, 232, 184, 52) if verified else (239, 68, 68, 56)

    # Outer titanium scalloped ring
    d.ellipse([24, 24, S - 24, S - 24], fill=(14, 19, 27, 250), outline=(200, 209, 220, 255), width=10)
    d.ellipse([54, 54, S - 54, S - 54], fill=glow, outline=accent, width=6)
    d.ellipse([86, 86, S - 86, S - 86], outline=(200, 209, 220, 110), width=2)

    # Tick notches around perimeter
    cx, cy = S // 2, S // 2
    for deg in range(0, 360, 15):
        rad = math.radians(deg)
        x1, y1 = cx + 194 * math.cos(rad), cy + 194 * math.sin(rad)
        x2, y2 = cx + 212 * math.cos(rad), cy + 212 * math.sin(rad)
        d.line([(x1, y1), (x2, y2)], fill=accent, width=3)

    if verified:
        # Crisp shield + checkmark
        d.line([(178, 266), (232, 322), (344, 196)], fill=accent, width=26, joint="curve")
    else:
        # Bold alert triangle + exclamation core
        d.polygon([(256, 152), (362, 344), (150, 344)], fill=(239, 68, 68, 55), outline=accent, width=14)
        d.line([(256, 214), (256, 286)], fill=(255, 255, 255, 245), width=16)
        d.ellipse([246, 304, 266, 324], fill=(255, 255, 255, 245))
    return img


def build_adaptive_icon_layers() -> tuple[Image.Image, Image.Image]:
    """Assets 23-24: 1024x1024 Adaptive foreground & Material You monochrome centered strictly inside 66/108 safe zone."""
    S = 1024
    # 66/108 of 1024 -> inner safe radius ~312 px around center (512, 512)
    fg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    mono = Image.new("RGBA", (S, S), (0, 0, 0, 0))

    for target, is_mono in ((fg, False), (mono, True)):
        d = ImageDraw.Draw(target)
        leaf_col = (255, 255, 255, 255) if is_mono else (200, 209, 220, 255)
        leaf_fill = (255, 255, 255, 36) if is_mono else (18, 22, 27, 235)
        pulse_col = (255, 255, 255, 255) if is_mono else (16, 232, 184, 255)

        # Geometric Leaf silhouette inside safe zone [235..789]
        leaf_poly = [
            (512, 246),
            (684, 342),
            (748, 512),
            (694, 672),
            (512, 766),
            (330, 672),
            (276, 512),
            (340, 342),
        ]
        d.polygon(leaf_poly, fill=leaf_fill, outline=leaf_col, width=24)

        # Inner luminous ECG pulse waveform cutting horizontally across Leaf
        ecg = [
            (318, 520),
            (404, 520),
            (442, 434),
            (494, 616),
            (552, 368),
            (604, 560),
            (638, 520),
            (706, 520),
        ]
        d.line(ecg, fill=pulse_col, width=26, joint="curve")

    return fg, mono


def compile_adaptive_mipmaps(fg_1024: Image.Image, mono_1024: Image.Image):
    """Compile complete Android mipmap-* adaptive icons & remove conflicting legacy rasters."""
    # Adaptive icon foreground canvas sizes: mdpi=108, hdpi=162, xhdpi=216, xxhdpi=324, xxxhdpi=432
    sizes = {
        "mipmap-mdpi": 108,
        "mipmap-hdpi": 162,
        "mipmap-xhdpi": 216,
        "mipmap-xxhdpi": 324,
        "mipmap-xxxhdpi": 432,
    }
    for folder, px in sizes.items():
        mdir = RES_DIR / folder
        mdir.mkdir(parents=True, exist_ok=True)
        # Remove conflicting legacy raster launcher PNGs so mipmap-anydpi-v26 owns ic_launcher cleanly
        for stale in ("ic_launcher.png", "ic_launcher_round.png"):
            sp = mdir / stale
            if sp.exists():
                sp.unlink()
        fg_1024.resize((px, px), Image.Resampling.LANCZOS).save(mdir / "ic_launcher_foreground.png", "PNG", optimize=True)
        mono_1024.resize((px, px), Image.Resampling.LANCZOS).save(mdir / "ic_launcher_monochrome.png", "PNG", optimize=True)

    # Radial-obsidian #05080A background + monochrome + foreground inside mipmap-anydpi-v26
    draw_dir = RES_DIR / "drawable"
    draw_dir.mkdir(parents=True, exist_ok=True)
    (draw_dir / "ic_launcher_background_obsidian.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">\n'
        '    <gradient android:type="radial" android:gradientRadius="72%" android:startColor="#0D1720" android:endColor="#05080A" />\n'
        '</shape>\n',
        encoding="utf-8",
    )

    anydpi = RES_DIR / "mipmap-anydpi-v26"
    anydpi.mkdir(parents=True, exist_ok=True)
    adaptive_xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@drawable/ic_launcher_background_obsidian"/>\n'
        '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
        '    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>\n'
        '</adaptive-icon>\n'
    )
    (anydpi / "ic_launcher.xml").write_text(adaptive_xml, encoding="utf-8")
    (anydpi / "ic_launcher_round.xml").write_text(adaptive_xml, encoding="utf-8")


def main():
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    WEBP_DIR.mkdir(parents=True, exist_ok=True)

    processed = {}
    # Step 1: Process the 14 Nano Banana 3 renders -> transparent RGBA raw PNGs + WebP
    for name, (glob_pat, target_size) in NANO_ASSETS.items():
        src_path = find_latest_artifact(glob_pat)
        src_img = Image.open(src_path)
        src_img.thumbnail(target_size, Image.Resampling.LANCZOS)
        rgba = extract_black_void_alpha(src_img)
        raw_png = RAW_DIR / f"{name}.png"
        rgba.save(raw_png, "PNG", optimize=True)
        processed[name] = rgba

    # Step 2: Build Assets 12, 16, 17-20, 21-22, 23-24 -> transparent RGBA raw PNGs
    dcfc = build_dcfc_variant(processed["leaf-charging-ac-3q"])
    dcfc.save(RAW_DIR / "leaf-charging-dcfc-3q.png", "PNG", optimize=True)
    processed["leaf-charging-dcfc-3q"] = dcfc

    cell_macro = build_cell_module_macro(processed["pack-cutaway-iso"])
    cell_macro.save(RAW_DIR / "component-cell-module-macro.png", "PNG", optimize=True)
    processed["component-cell-module-macro"] = cell_macro

    for mode, fname in (
        ("glance", "face-thumb-glance"),
        ("studio", "face-thumb-studio"),
        ("pro", "face-thumb-promatrix"),
        ("lab", "face-thumb-lab"),
    ):
        thumb = build_face_thumb(mode, processed["leaf-ze1-40-3q"], processed["pack-cutaway-iso"])
        thumb.save(RAW_DIR / f"{fname}.png", "PNG", optimize=True)
        processed[fname] = thumb

    for verified, fname in ((True, "badge-bms-verified"), (False, "badge-bms-warning")):
        seal = build_verification_seal(verified)
        seal.save(RAW_DIR / f"{fname}.png", "PNG", optimize=True)
        processed[fname] = seal

    fg_1024, mono_1024 = build_adaptive_icon_layers()
    fg_1024.save(RAW_DIR / "icon-foreground-1024.png", "PNG", optimize=True)
    mono_1024.save(RAW_DIR / "icon-monochrome-1024.png", "PNG", optimize=True)

    # Verify true alpha transparency across all 24 raw PNGs
    raw_pngs = sorted(RAW_DIR.glob("*.png"))
    assert len(raw_pngs) == 24, f"Expected 24 raw PNGs, got {len(raw_pngs)}"
    for p in raw_pngs:
        im = Image.open(p)
        assert im.mode == "RGBA", f"{p.name} must be RGBA, got {im.mode}"
        alpha = np.array(im.getchannel("A"))
        assert int(alpha.min()) == 0 and int(alpha.max()) >= 200, f"{p.name} missing real alpha cutout"

    # Export Assets 01-22 -> assets/v11/*.webp (q=86)
    total_webp_bytes = 0
    runtime_names = sorted(processed.keys())
    assert len(runtime_names) == 22, f"Expected 22 runtime WebP assets, got {len(runtime_names)}"
    for name in runtime_names:
        wp = WEBP_DIR / f"{name}.webp"
        processed[name].save(wp, "WEBP", quality=86, method=6)
        total_webp_bytes += wp.stat().st_size

    # Compile Android Adaptive Launcher Icons (Assets 23-24)
    compile_adaptive_mipmaps(fg_1024, mono_1024)

    mb = total_webp_bytes / (1024.0 * 1024.0)
    print(f"Verified 24 transparent raw PNGs in {RAW_DIR}")
    print(f"Compiled 22 runtime WebPs in {WEBP_DIR} ({mb:.2f} MB total, limit 3.20 MB)")
    if total_webp_bytes > 3.2 * 1024 * 1024:
        print(f"ERROR: WebP payload {mb:.2f} MB exceeds 3.20 MB budget", file=sys.stderr)
        sys.exit(1)
    print("Compiled Android Adaptive Launcher Icons (mdpi..xxxhdpi + anydpi-v26).")


if __name__ == "__main__":
    main()

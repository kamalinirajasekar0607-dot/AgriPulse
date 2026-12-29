"""
AgriPulse ML Dataset Preparation Pipeline
=========================================
Downloads and prepares real, publicly accessible fruit & vegetable freshness images
without fabricating data:
1. zijianchen98/Fruit-freshness-detection-dataset (Apple, Banana, Orange; fresh / normal / rotten)
2. dhruv110110/fruit-and-vegetable-waste-detection-using-ml (fresh_fruits, fresh_vegetables, spoiled_fruits, spoiled_vegetables)

Outputs normalized 3-class visual freshness splits in `ml/datasets/images/`:
  - `Fresh`          (healthy/peak produce)
  - `Early_Spoilage` (normal/intermediate aging produce)
  - `Spoiled`        (moderate-to-severe visible decay / mold / bruising)
"""

from __future__ import annotations

import concurrent.futures
import io
import json
import os
import random
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import requests
from PIL import Image

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "datasets"
IMG_OUT_DIR = DATA_DIR / "images"
MANIFEST_PATH = DATA_DIR / "dataset_manifest.json"

CLASSES = ["Fresh", "Early_Spoilage", "Spoiled"]
SEED = 42


def ensure_dirs() -> None:
    for split in ["train", "val", "test"]:
        for cls in CLASSES:
            (IMG_OUT_DIR / split / cls).mkdir(parents=True, exist_ok=True)


def save_clean_rgb(img: Image.Image, out_path: Path, max_side: int = 320) -> bool:
    try:
        rgb = img.convert("RGB")
        w, h = rgb.size
        if w < 24 or h < 24:
            return False
        scale = min(1.0, max_side / max(w, h))
        if scale < 1.0:
            rgb = rgb.resize((max(24, int(w * scale)), max(24, int(h * scale))), Image.Resampling.BILINEAR)
        rgb.save(out_path, format="JPEG", quality=90)
        return True
    except Exception:
        return False


def download_zijianchen_crops(raw_pool: dict[str, list[Path]]) -> dict[str, int]:
    """Download Fruit-freshness-detection-dataset archive and crop labeled objects via XML."""
    cache_dir = DATA_DIR / "_raw_zijianchen"
    cache_dir.mkdir(parents=True, exist_ok=True)
    zip_path = DATA_DIR / "zijianchen98.zip"

    if not zip_path.exists():
        url = "https://github.com/zijianchen98/Fruit-freshness-detection-dataset/archive/refs/heads/main.zip"
        print(f"[Dataset 1] Downloading {url} ...")
        resp = requests.get(url, timeout=120)
        resp.raise_for_status()
        zip_path.write_bytes(resp.content)
    else:
        print("[Dataset 1] Using cached zijianchen98.zip")

    counts = {"Fresh": 0, "Early_Spoilage": 0, "Spoiled": 0}
    with zipfile.ZipFile(zip_path, "r") as zf:
        names = zf.namelist()
        xml_files = [n for n in names if "/Annotations/" in n and n.endswith(".xml")]
        img_lookup = {
            Path(n).stem: n
            for n in names
            if "/JPEGImages/" in n and n.lower().endswith((".jpg", ".jpeg", ".png"))
        }

        for xml_name in xml_files:
            stem = Path(xml_name).stem
            img_entry = img_lookup.get(stem)
            if not img_entry:
                continue
            try:
                root = ET.fromstring(zf.read(xml_name))
                img_bytes = zf.read(img_entry)
                full_img = Image.open(io.BytesIO(img_bytes))
                iw, ih = full_img.size
            except Exception:
                continue

            for idx, obj in enumerate(root.findall("object")):
                label_raw = (obj.findtext("name") or "").strip().lower()
                if label_raw.startswith("fresh_"):
                    cls = "Fresh"
                elif label_raw.startswith("normal_"):
                    cls = "Early_Spoilage"
                elif label_raw.startswith("rotten_"):
                    cls = "Spoiled"
                else:
                    continue

                bnd = obj.find("bndbox")
                if bnd is None:
                    continue
                try:
                    xmin = max(0, int(float(bnd.findtext("xmin") or 0)))
                    ymin = max(0, int(float(bnd.findtext("ymin") or 0)))
                    xmax = min(iw, int(float(bnd.findtext("xmax") or iw)))
                    ymax = min(ih, int(float(bnd.findtext("ymax") or ih)))
                    if xmax - xmin < 28 or ymax - ymin < 28:
                        continue
                    crop = full_img.crop((xmin, ymin, xmax, ymax))
                except Exception:
                    continue

                out_file = cache_dir / f"{cls}_{stem}_{idx}.jpg"
                if save_clean_rgb(crop, out_file):
                    raw_pool[cls].append(out_file)
                    counts[cls] += 1

    print("[Dataset 1] Extracted labeled object crops:", counts)
    return counts


def download_dhruv_produce(raw_pool: dict[str, list[Path]], max_per_folder: int = 260) -> dict[str, int]:
    """Download fresh & spoiled fruit and vegetable images from dhruv110110 repo."""
    cache_dir = DATA_DIR / "_raw_dhruv"
    cache_dir.mkdir(parents=True, exist_ok=True)

    folder_map = {
        "fresh_fruits": "Fresh",
        "fresh_vegetables": "Fresh",
        "spoiled_fruits": "Spoiled",
        "spoiled_vegetables": "Spoiled",
    }
    counts: dict[str, int] = {k: 0 for k in folder_map}
    tasks: list[tuple[str, str, str, Path]] = []

    for folder, cls in folder_map.items():
        api_url = f"https://api.github.com/repos/dhruv110110/fruit-and-vegetable-waste-detection-using-ml/contents/dataset/{folder}"
        resp = requests.get(api_url, timeout=30)
        resp.raise_for_status()
        items = [
            it
            for it in resp.json()
            if it.get("type") == "file" and it.get("download_url")
        ]
        random.Random(SEED).shuffle(items)
        for it in items[:max_per_folder]:
            out_path = cache_dir / f"{folder}_{it['name']}.jpg"
            tasks.append((folder, cls, it["download_url"], out_path))

    def fetch_one(task: tuple[str, str, str, Path]) -> tuple[str, str, Path | None]:
        folder, cls, url, out_path = task
        if out_path.exists() and out_path.stat().st_size > 1000:
            return folder, cls, out_path
        try:
            r = requests.get(url, timeout=20)
            if r.status_code != 200:
                return folder, cls, None
            img = Image.open(io.BytesIO(r.content))
            if save_clean_rgb(img, out_path):
                return folder, cls, out_path
        except Exception:
            return folder, cls, None
        return folder, cls, None

    print(f"[Dataset 2] Downloading {len(tasks)} fruit & vegetable images...")
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        for folder, cls, saved in pool.map(fetch_one, tasks):
            if saved is not None:
                raw_pool[cls].append(saved)
                counts[folder] += 1

    print("[Dataset 2] Prepared fruit & vegetable counts:", counts)
    return counts


def create_stratified_splits(raw_pool: dict[str, list[Path]]) -> dict[str, dict[str, int]]:
    rng = random.Random(SEED)
    summary: dict[str, dict[str, int]] = {"train": {}, "val": {}, "test": {}}

    # Cap Fresh/Spoiled slightly so classes remain reasonably balanced for training
    max_per_class = 700
    for cls in CLASSES:
        files = list(raw_pool[cls])
        rng.shuffle(files)
        files = files[:max_per_class]

        n = len(files)
        n_train = int(n * 0.72)
        n_val = int(n * 0.14)
        splits = {
            "train": files[:n_train],
            "val": files[n_train : n_train + n_val],
            "test": files[n_train + n_val :],
        }
        for split_name, split_files in splits.items():
            dest_dir = IMG_OUT_DIR / split_name / cls
            for old in dest_dir.glob("*.jpg"):
                old.unlink()
            for idx, src in enumerate(split_files):
                dst = dest_dir / f"{cls}_{idx:04d}.jpg"
                dst.write_bytes(src.read_bytes())
            summary[split_name][cls] = len(split_files)

    return summary


def main() -> None:
    ensure_dirs()
    raw_pool: dict[str, list[Path]] = {c: [] for c in CLASSES}

    d1_counts = download_zijianchen_crops(raw_pool)
    d2_counts = download_dhruv_produce(raw_pool, max_per_folder=220)
    split_summary = create_stratified_splits(raw_pool)

    manifest = {
        "sources": [
            "zijianchen98/Fruit-freshness-detection-dataset (Apple, Banana, Orange; fresh/normal/rotten)",
            "dhruv110110/fruit-and-vegetable-waste-detection-using-ml (fresh_fruits, fresh_vegetables, spoiled_fruits, spoiled_vegetables)",
        ],
        "classes": CLASSES,
        "rawCounts": {
            "zijianchen98": d1_counts,
            "dhruv110110": d2_counts,
        },
        "splits": split_summary,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print("Dataset preparation complete. Split summary:")
    print(json.dumps(split_summary, indent=2))


if __name__ == "__main__":
    main()

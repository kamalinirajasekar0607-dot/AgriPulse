"""
AgriPulse Model 1: Evaluate Saved MobileNetV2 Checkpoint & Export ONNX
=====================================================================
Loads the trained MobileNetV2 checkpoint (`ml/artifacts/freshness_mobilenetv2.pt`),
evaluates it on both validation and held-out test sets, exports the ONNX model
(`ml/artifacts/freshness_mobilenetv2.onnx`) for Node.js runtime (`onnxruntime-node`),
and saves genuine evaluation metrics to `ml/artifacts/image_model_metrics.json`.
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
)
from torch.utils.data import DataLoader
from torchvision import datasets, models, transforms

BASE_DIR = Path(__file__).resolve().parent
IMG_DIR = BASE_DIR / "datasets" / "images"
ARTIFACTS_DIR = BASE_DIR / "artifacts"

CKPT_PATH = ARTIFACTS_DIR / "freshness_mobilenetv2.pt"
ONNX_PATH = ARTIFACTS_DIR / "freshness_mobilenetv2.onnx"
METRICS_PATH = ARTIFACTS_DIR / "image_model_metrics.json"


def evaluate_loader(
    model: nn.Module, loader: DataLoader, device: torch.device
) -> tuple[float, float, list[int], list[int]]:
    model.eval()
    all_preds: list[int] = []
    all_targets: list[int] = []
    with torch.no_grad():
        for images, targets in loader:
            images = images.to(device)
            logits = model(images)
            preds = torch.argmax(logits, dim=1).cpu().tolist()
            all_preds.extend(preds)
            all_targets.extend(targets.tolist())

    acc = float(accuracy_score(all_targets, all_preds))
    macro_f1 = float(f1_score(all_targets, all_preds, average="macro"))
    return acc, macro_f1, all_targets, all_preds


def main() -> None:
    if not CKPT_PATH.exists():
        raise FileNotFoundError(f"Checkpoint not found at {CKPT_PATH}")

    cpu_threads = max(1, min(4, (os.cpu_count() or 4) // 2))
    torch.set_num_threads(cpu_threads)
    device = torch.device("cpu")
    t0 = time.time()

    ckpt = torch.load(CKPT_PATH, map_location="cpu", weights_only=True)
    class_names = ckpt["class_names"]

    eval_tfms = transforms.Compose(
        [
            transforms.Resize((224, 224)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )

    train_ds = datasets.ImageFolder(IMG_DIR / "train", transform=eval_tfms)
    val_ds = datasets.ImageFolder(IMG_DIR / "val", transform=eval_tfms)
    test_ds = datasets.ImageFolder(IMG_DIR / "test", transform=eval_tfms)

    val_loader = DataLoader(val_ds, batch_size=32, shuffle=False, num_workers=0)
    test_loader = DataLoader(test_ds, batch_size=32, shuffle=False, num_workers=0)

    model = models.mobilenet_v2(weights=None)
    in_features = model.classifier[1].in_features
    model.classifier = nn.Sequential(
        nn.Dropout(p=0.3),
        nn.Linear(in_features, 128),
        nn.ReLU(inplace=True),
        nn.Dropout(p=0.2),
        nn.Linear(128, len(class_names)),
    )
    model.load_state_dict(ckpt["state_dict"])
    model.eval()

    val_acc, val_f1, _, _ = evaluate_loader(model, val_loader, device)
    test_acc, test_f1, y_true, y_pred = evaluate_loader(model, test_loader, device)
    report = classification_report(
        y_true, y_pred, target_names=class_names, output_dict=True
    )
    cm = confusion_matrix(y_true, y_pred).tolist()

    print(f"Validation Accuracy: {val_acc:.4f} | Validation Macro-F1: {val_f1:.4f}")
    print(f"Test Accuracy:       {test_acc:.4f} | Test Macro-F1:       {test_f1:.4f}")
    print(classification_report(y_true, y_pred, target_names=class_names, digits=4))
    print("Confusion Matrix:", cm)

    dummy_input = torch.randn(1, 3, 224, 224, device=device)
    torch.onnx.export(
        model,
        dummy_input,
        str(ONNX_PATH),
        input_names=["input"],
        output_names=["logits"],
        dynamic_axes={"input": {0: "batch_size"}, "logits": {0: "batch_size"}},
        opset_version=17,
        dynamo=False,
    )
    print(f"Exported ONNX model -> {ONNX_PATH} ({ONNX_PATH.stat().st_size // 1024} KB)")

    metrics_payload = {
        "modelName": "MobileNetV2-Freshness-CNN",
        "modelVersion": "1.0.0",
        "backbone": "torchvision.models.mobilenet_v2 (IMAGENET1K_V1)",
        "classes": class_names,
        "datasetSplits": {
            "train": len(train_ds),
            "val": len(val_ds),
            "test": len(test_ds),
        },
        "bestValAccuracy": round(val_acc, 4),
        "bestValMacroF1": round(val_f1, 4),
        "testAccuracy": round(test_acc, 4),
        "testMacroF1": round(test_f1, 4),
        "perClassMetrics": {
            cls: {
                "precision": round(float(report[cls]["precision"]), 4),
                "recall": round(float(report[cls]["recall"]), 4),
                "f1Score": round(float(report[cls]["f1-score"]), 4),
                "support": int(report[cls]["support"]),
            }
            for cls in class_names
        },
        "confusionMatrix": cm,
        "evaluationDurationSeconds": round(time.time() - t0, 1),
    }
    METRICS_PATH.write_text(json.dumps(metrics_payload, indent=2), encoding="utf-8")
    print(f"Saved metrics -> {METRICS_PATH}")


if __name__ == "__main__":
    main()

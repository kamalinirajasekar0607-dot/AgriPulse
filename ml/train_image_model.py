"""
AgriPulse Model 1: MobileNetV2 Freshness Image Classifier Training & Evaluation
=============================================================================
Trains a PyTorch MobileNetV2 transfer-learning CNN on the already-prepared
multi-fruit and multi-vegetable dataset (`Fresh`, `Early_Spoilage`, `Spoiled`),
evaluates on the held-out test set, exports ONNX for Node.js runtime
(`onnxruntime-node`), and records genuine evaluation metrics in
`ml/artifacts/image_model_metrics.json`.

Laptop-safe CPU configuration: caps PyTorch threads to avoid freezing UI,
saves checkpoint on best validation F1, and flushes progress each epoch.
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
ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

ONNX_PATH = ARTIFACTS_DIR / "freshness_mobilenetv2.onnx"
CKPT_PATH = ARTIFACTS_DIR / "freshness_mobilenetv2.pt"
METRICS_PATH = ARTIFACTS_DIR / "image_model_metrics.json"

SEED = 42
BATCH_SIZE = 32
EPOCHS_HEAD = 5
EPOCHS_FINETUNE = 2


def set_seed(seed: int) -> None:
    torch.manual_seed(seed)
    np.random.seed(seed)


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
    set_seed(SEED)
    # Cap CPU threads so training remains responsive on laptop hardware
    cpu_threads = max(1, min(4, (os.cpu_count() or 4) // 2))
    torch.set_num_threads(cpu_threads)

    device = torch.device("cpu")
    start_time = time.time()

    train_tfms = transforms.Compose(
        [
            transforms.Resize((224, 224)),
            transforms.RandomHorizontalFlip(),
            transforms.ColorJitter(brightness=0.12, contrast=0.12, saturation=0.12),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )

    eval_tfms = transforms.Compose(
        [
            transforms.Resize((224, 224)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )

    train_ds = datasets.ImageFolder(IMG_DIR / "train", transform=train_tfms)
    val_ds = datasets.ImageFolder(IMG_DIR / "val", transform=eval_tfms)
    test_ds = datasets.ImageFolder(IMG_DIR / "test", transform=eval_tfms)

    class_names = train_ds.classes
    print(f"Using {cpu_threads} CPU threads | Classes ({len(class_names)}): {class_names}", flush=True)
    print(
        f"Dataset sizes -> train: {len(train_ds)}, val: {len(val_ds)}, test: {len(test_ds)}",
        flush=True,
    )

    targets = np.array(train_ds.targets)
    class_counts = np.bincount(targets)
    weights = len(targets) / (len(class_names) * np.maximum(class_counts, 1))
    class_weights = torch.tensor(weights, dtype=torch.float32, device=device)

    train_loader = DataLoader(train_ds, batch_size=BATCH_SIZE, shuffle=True, num_workers=0)
    val_loader = DataLoader(val_ds, batch_size=BATCH_SIZE, shuffle=False, num_workers=0)
    test_loader = DataLoader(test_ds, batch_size=BATCH_SIZE, shuffle=False, num_workers=0)

    # Cached ImageNet weights from previous step are reused automatically by torchvision
    model = models.mobilenet_v2(weights=models.MobileNet_V2_Weights.IMAGENET1K_V1)
    for param in model.features.parameters():
        param.requires_grad = False

    in_features = model.classifier[1].in_features
    model.classifier = nn.Sequential(
        nn.Dropout(p=0.3),
        nn.Linear(in_features, 128),
        nn.ReLU(inplace=True),
        nn.Dropout(p=0.2),
        nn.Linear(128, len(class_names)),
    )
    model = model.to(device)

    criterion = nn.CrossEntropyLoss(weight=class_weights)
    optimizer = torch.optim.AdamW(model.classifier.parameters(), lr=1e-3, weight_decay=1e-4)

    best_val_f1 = -1.0
    best_state = None
    history: list[dict[str, float]] = []

    print("\n--- Stage 1: Training Classifier Head (Frozen MobileNetV2 Backbone) ---", flush=True)
    for epoch in range(1, EPOCHS_HEAD + 1):
        ep_t0 = time.time()
        model.train()
        running_loss = 0.0
        for imgs, lbls in train_loader:
            imgs, lbls = imgs.to(device), lbls.to(device)
            optimizer.zero_grad()
            logits = model(imgs)
            loss = criterion(logits, lbls)
            loss.backward()
            optimizer.step()
            running_loss += float(loss.item()) * imgs.size(0)

        train_loss = running_loss / len(train_ds)
        val_acc, val_f1, _, _ = evaluate_loader(model, val_loader, device)
        history.append(
            {
                "epoch": epoch,
                "stage": 1,
                "trainLoss": round(train_loss, 4),
                "valAccuracy": round(val_acc, 4),
                "valMacroF1": round(val_f1, 4),
            }
        )
        print(
            f"Epoch {epoch}/{EPOCHS_HEAD} ({time.time()-ep_t0:.1f}s) | train_loss={train_loss:.4f} | val_acc={val_acc:.4f} | val_f1={val_f1:.4f}",
            flush=True,
        )
        if val_f1 > best_val_f1:
            best_val_f1 = val_f1
            best_state = {k: v.cpu().clone() for k, v in model.state_dict().items()}
            torch.save({"state_dict": best_state, "class_names": class_names}, CKPT_PATH)

    # Fine-tune top 2 inverted residual blocks lightly
    print("\n--- Stage 2: Fine-Tuning Top 2 MobileNetV2 Blocks ---", flush=True)
    for layer in model.features[-2:]:
        for param in layer.parameters():
            param.requires_grad = True

    ft_params = [p for p in model.parameters() if p.requires_grad]
    optimizer_ft = torch.optim.AdamW(ft_params, lr=1.5e-4, weight_decay=1e-4)

    for epoch in range(1, EPOCHS_FINETUNE + 1):
        ep_t0 = time.time()
        model.train()
        running_loss = 0.0
        for imgs, lbls in train_loader:
            imgs, lbls = imgs.to(device), lbls.to(device)
            optimizer_ft.zero_grad()
            logits = model(imgs)
            loss = criterion(logits, lbls)
            loss.backward()
            optimizer_ft.step()
            running_loss += float(loss.item()) * imgs.size(0)

        train_loss = running_loss / len(train_ds)
        val_acc, val_f1, _, _ = evaluate_loader(model, val_loader, device)
        history.append(
            {
                "epoch": EPOCHS_HEAD + epoch,
                "stage": 2,
                "trainLoss": round(train_loss, 4),
                "valAccuracy": round(val_acc, 4),
                "valMacroF1": round(val_f1, 4),
            }
        )
        print(
            f"Fine-Tune Epoch {epoch}/{EPOCHS_FINETUNE} ({time.time()-ep_t0:.1f}s) | train_loss={train_loss:.4f} | val_acc={val_acc:.4f} | val_f1={val_f1:.4f}",
            flush=True,
        )
        if val_f1 > best_val_f1:
            best_val_f1 = val_f1
            best_state = {k: v.cpu().clone() for k, v in model.state_dict().items()}
            torch.save({"state_dict": best_state, "class_names": class_names}, CKPT_PATH)

    if best_state is not None:
        model.load_state_dict(best_state)

    test_acc, test_f1, y_true, y_pred = evaluate_loader(model, test_loader, device)
    report = classification_report(
        y_true, y_pred, target_names=class_names, output_dict=True
    )
    cm = confusion_matrix(y_true, y_pred).tolist()

    print("\n=== Held-Out Test Evaluation (MobileNetV2) ===", flush=True)
    print(f"Test Accuracy: {test_acc:.4f} | Test Macro-F1: {test_f1:.4f}", flush=True)
    print(classification_report(y_true, y_pred, target_names=class_names, digits=4), flush=True)
    print("Confusion Matrix:", cm, flush=True)

    torch.save(
        {
            "state_dict": model.state_dict(),
            "class_names": class_names,
            "architecture": "MobileNetV2 (ImageNet1K_V1 transfer learning)",
        },
        CKPT_PATH,
    )

    model.eval()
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
    print(f"Exported ONNX model to {ONNX_PATH} ({ONNX_PATH.stat().st_size // 1024} KB)", flush=True)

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
        "bestValMacroF1": round(best_val_f1, 4),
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
        "trainingDurationSeconds": round(time.time() - start_time, 1),
        "trainingHistory": history,
    }
    METRICS_PATH.write_text(json.dumps(metrics_payload, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()

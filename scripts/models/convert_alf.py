"""Convert AtomicoLabs/ALF-pii-nano (MIT) to ONNX + dynamic int8 for Transformers.js.

Benchmark tooling only (phase 4 feasibility). Output goes to .models/ (gitignored);
weights are never committed. Run in a throwaway venv:

    python -m venv venv && venv/bin/pip install torch transformers onnxruntime onnx sentencepiece
    venv/bin/python scripts/models/convert_alf.py

Layout written (what Transformers.js expects for dtype "q8"):
    .models/alf-pii-nano/{config.json,tokenizer.json,tokenizer_config.json,special_tokens_map.json}
    .models/alf-pii-nano/onnx/model_quantized.onnx
"""
import os, shutil, sys
from pathlib import Path

import torch
from transformers import AutoModelForTokenClassification, AutoTokenizer
from onnxruntime.quantization import QuantType, quantize_dynamic

REPO = "AtomicoLabs/ALF-pii-nano"
REVISION = os.environ.get("ALF_REVISION", "a223ecf7bcbb634cfa6e4d32a7569d3a85be629b")  # pinned for reproducibility
OUT = Path(__file__).resolve().parents[2] / ".models" / "alf-pii-nano"

def main() -> None:
    (OUT / "onnx").mkdir(parents=True, exist_ok=True)
    tok = AutoTokenizer.from_pretrained(REPO, revision=REVISION)
    model = AutoModelForTokenClassification.from_pretrained(REPO, revision=REVISION).eval()
    tok.save_pretrained(OUT)
    model.config.save_pretrained(OUT)

    sample = tok("Me llamo Ana Pérez y vivo en Calle Falsa 123.", return_tensors="pt")
    fp32 = OUT / "onnx" / "model.onnx"
    with torch.no_grad():
        torch.onnx.export(
            model,
            (sample["input_ids"], sample["attention_mask"]),
            str(fp32),
            input_names=["input_ids", "attention_mask"],
            output_names=["logits"],
            dynamic_axes={"input_ids": {0: "batch", 1: "seq"}, "attention_mask": {0: "batch", 1: "seq"}, "logits": {0: "batch", 1: "seq"}},
            opset_version=17,
            dynamo=False,
        )
    quantize_dynamic(str(fp32), str(OUT / "onnx" / "model_quantized.onnx"), weight_type=QuantType.QInt8)

    # Sanity check: int8 and PyTorch agree on the argmax labels for the sample.
    import numpy as np, onnxruntime as ort
    sess = ort.InferenceSession(str(OUT / "onnx" / "model_quantized.onnx"))
    q = sess.run(["logits"], {k: sample[k].numpy() for k in ("input_ids", "attention_mask")})[0].argmax(-1)
    with torch.no_grad():
        ref = model(**sample).logits.argmax(-1).numpy()
    agree = float((q == ref).mean())
    for f in sorted(OUT.rglob("*")):
        if f.is_file(): print(f"{f.relative_to(OUT)}  {f.stat().st_size/1e6:.1f} MB")
    print(f"int8 vs fp32 token-label agreement on sample: {agree:.2%}")
    if os.environ.get("KEEP_FP32"): return
    fp32.unlink()  # keep only what the benchmark loads
    data = fp32.with_suffix(".onnx.data")
    if data.exists(): data.unlink()

if __name__ == "__main__":
    sys.exit(main())

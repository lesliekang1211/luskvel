"""Generate the same reproducible NumPy experiment for all 3 offline mockups."""
from pathlib import Path
import json
import numpy as np


def calculate(d_mm):
    # Millimetres throughout. np.sinc(u) = sin(pi*u)/(pi*u).
    lam, L, a, d = 532e-6, 1200, 0.05, d_mm
    x = np.linspace(-16, 16, 801)
    u = x / (lam * L)
    envelope = np.sinc(a * u) ** 2
    intensity = envelope * np.cos(np.pi * d * u) ** 2
    assert intensity[400] == 1 and np.allclose(intensity, intensity[::-1])
    assert np.all((intensity >= 0) & (intensity <= envelope))
    print(f"d = {d:.2f} mm   Δx = {lam * L / d:.4f} mm   x₁ = {lam * L / a:.3f} mm")
    return {"gap": d, "pitch": round(lam * L / d, 4), "zero": round(lam * L / a, 3),
            "intensity": intensity.round(6).tolist(), "envelope": envelope.round(6).tolist()}


if __name__ == "__main__":
    cases = [calculate(i / 100) for i in range(15, 36, 5)]
    Path(__file__).with_name("data.js").write_text("const cases = " + json.dumps(cases, separators=(",", ":")) + "\n", encoding="utf-8")

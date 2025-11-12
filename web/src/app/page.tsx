"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./page.module.css";

type Prediction = {
  median: number;
  p25: number;
  p75: number;
};

function createSeededRandom(seed: string) {
  // xmur3 hash to seed sfc32 PRNG
  function xmur3(str: string) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      h ^= h >>> 16;
      return h >>> 0;
    };
  }

  function sfc32(a: number, b: number, c: number, d: number) {
    return function () {
      a >>>= 0;
      b >>>= 0;
      c >>>= 0;
      d >>>= 0;
      let t = (a + b) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0;
      t = (t + d) | 0;
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
  }

  const seedFn = xmur3(seed);
  const rnd = sfc32(seedFn(), seedFn(), seedFn(), seedFn());
  return rnd;
}

function generateCrash(rand: () => number): number {
  // Heavy-tail distribution: 1 + Pareto-like tail for realism
  const u = Math.max(1e-9, rand());
  const alpha = 3.0; // tail index
  const base = 1 + Math.pow(1 / u, 1 / alpha) / 10; // compress range
  // Clamp to reasonable upper bound
  return Math.min(50, Math.max(1.01, parseFloat(base.toFixed(2))));
}

function quantiles(values: number[], qs: number[]): number[] {
  const v = [...values].sort((a, b) => a - b);
  return qs.map((q) => {
    const pos = (v.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    if (v[base + 1] !== undefined) return v[base] + rest * (v[base + 1] - v[base]);
    return v[base];
  });
}

function useHistory(seed: string, count: number) {
  return useMemo(() => {
    const rnd = createSeededRandom(seed);
    const arr: number[] = [];
    for (let i = 0; i < count; i++) arr.push(generateCrash(rnd));
    return arr;
  }, [seed, count]);
}

function drawChart(canvas: HTMLCanvasElement, data: number[], pred?: Prediction) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = (canvas.width = canvas.clientWidth * devicePixelRatio);
  const h = (canvas.height = canvas.clientHeight * devicePixelRatio);
  ctx.scale(devicePixelRatio, devicePixelRatio);

  // Background
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, w, h);

  // Axes
  const pad = 24;
  const innerW = w / devicePixelRatio - pad * 2;
  const innerH = h / devicePixelRatio - pad * 2;
  const x0 = pad;
  const y0 = pad;

  const maxY = Math.max(5, Math.max(...data, pred ? pred.p75 : 0));

  // Grid
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  const steps = 5;
  for (let i = 0; i <= steps; i++) {
    const y = y0 + (innerH * i) / steps;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + innerW, y);
    ctx.stroke();
  }

  // Scale helpers
  const x = (i: number) => x0 + (innerW * i) / Math.max(1, data.length - 1);
  const y = (v: number) => y0 + innerH - (innerH * v) / maxY;

  // Band (p25..p75)
  if (pred) {
    ctx.fillStyle = "rgba(34, 197, 94, 0.25)";
    const bandX0 = x0 + innerW + 8;
    // draw band as rectangle on the right margin area
    const bandW = 16;
    ctx.fillRect(bandX0, y(pred.p75), bandW, Math.max(2, y(pred.p25) - y(pred.p75)));

    // median tick
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bandX0 - 6, y(pred.median));
    ctx.lineTo(bandX0 + bandW + 6, y(pred.median));
    ctx.stroke();
  }

  // Line
  ctx.strokeStyle = "#22c55e";
  ctx.lineWidth = 2;
  ctx.beginPath();
  data.forEach((v, i) => {
    const px = x(i);
    const py = y(v);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  // Points
  ctx.fillStyle = "#22c55e";
  data.forEach((v, i) => {
    const px = x(i);
    const py = y(v);
    ctx.beginPath();
    ctx.arc(px, py, 2.5, 0, Math.PI * 2);
    ctx.fill();
  });
}

export default function Home() {
  const [seed, setSeed] = useState<string>(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [historySize, setHistorySize] = useState<number>(60);
  const history = useHistory(seed, historySize);
  const [prediction, setPrediction] = useState<Prediction | undefined>();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (canvasRef.current) drawChart(canvasRef.current, history, prediction);
  }, [history, prediction]);

  const onRegenerate = () => {
    setPrediction(undefined);
    // trigger history recompute by nudging size temporarily
    setHistorySize((s) => s + 1);
    setTimeout(() => setHistorySize((s) => s - 1), 0);
  };

  const onPredict = () => {
    // Fit simple quantiles from recent window
    const window = history.slice(-30);
    const [p25, median, p75] = quantiles(window, [0.25, 0.5, 0.75]);
    setPrediction({ p25, median, p75 });
  };

  const recent = history.slice(-25).reverse();

  return (
    <div className={styles.page}>
      <div className={styles.main}>
        <section className={styles.panel}>
          <div className={styles.header}>
            <h1 className={styles.title}>Aviator Predictor</h1>
            <span className={styles.muted}>For entertainment purposes only</span>
          </div>

          <div className={styles.controls}>
            <input
              className={styles.input}
              placeholder="Seed (e.g., 2025-11-12T10:30)"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
            />
            <div className={styles.buttonRow}>
              <button className={styles.button + " " + styles.secondary} onClick={onRegenerate}>
                Regenerate
              </button>
              <button className={styles.button} onClick={onPredict}>Predict Next</button>
            </div>
          </div>

          <canvas ref={canvasRef} className={styles.chart} />

          <div className={styles.legend}>
            <span><span className={styles.dot + " " + styles.dotPrimary}></span> history</span>
            <span><span className={styles.dot + " " + styles.dotBand}></span> next: p25?p75 band, line = median</span>
          </div>
        </section>

        <aside className={styles.panel}>
          <div className={styles.header}>
            <h2 className={styles.title}>Recent Rounds</h2>
            <span className={styles.muted}>latest first</span>
          </div>
          <div className={styles.list}>
            {recent.map((v, i) => (
              <div key={i} className={styles.pill}>{v.toFixed(2)}x</div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

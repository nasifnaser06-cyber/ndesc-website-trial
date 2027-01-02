"use client";

import { useEffect, useState } from "react";
import { qrMatrix } from "@/lib/qr";

export type PassInfo = { name: string; pass: string; participantId: string; code: string };
const PASS_NAME: Record<string, string> = { solo: "Solo pass", team: "Team pass", online: "Online segments" };

/** Draws the whole pass as one picture, so what people see is exactly what they download. */
async function drawPass(p: PassInfo, trial: boolean): Promise<string> {
  await document.fonts?.ready;
  const W = 1080, H = 1480, QR = 760;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d")!;
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  const line = (text: string, y: number, size: number, weight: number, color: string) => {
    let s = size;
    g.font = `${weight} ${s}px ${family}`;
    while (g.measureText(text).width > W - 120 && s > 24) { s -= 2; g.font = `${weight} ${s}px ${family}`; }
    g.fillStyle = color;
    g.fillText(text, W / 2, y);
  };
  g.textAlign = "center";
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#0a4a70"; g.fillRect(0, 0, W, 190);
  line(trial ? "NESS X trial pass" : "NESS X", 92, 64, 800, "#ffffff");
  line("28 to 30 January 2027, Notre Dame College, Dhaka", 150, 34, 600, "#ebf5f9");

  const m = qrMatrix(p.code), cell = Math.floor(QR / 21), size = cell * 21, left = (W - size) / 2, top = 190 + cell * 4 - 60;
  g.fillStyle = "#000000";
  m.forEach((row, r) => row.forEach((on, c) => { if (on) g.fillRect(left + c * cell, top + r * cell, cell, cell); }));

  const y = top + size + 130;
  line(p.participantId, y, 84, 800, "#0a4a70");
  line(p.name, y + 84, 52, 700, "#15233b");
  line(PASS_NAME[p.pass] ?? p.pass, y + 146, 38, 600, "#44546a");
  line(trial ? "This is a test. It is not a real NESS X pass." : "Show this QR and your student ID card at the entrance.", y + 206, 32, 600, "#44546a");
  return cv.toDataURL("image/png");
}

export default function PassCard({ pass, trial = false }: { pass: PassInfo; trial?: boolean }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    drawPass(pass, trial).then((u) => { if (on) setSrc(u); }).catch(() => { if (on) setFailed(true); });
    return () => { on = false; };
  }, [pass, trial]);

  if (failed) return <p>Your pass is ready, {pass.participantId}, but this browser couldn&apos;t draw it. Use the pass in your email.</p>;
  return (
    <figure className="reg-pass-card">
      {src ? (
        // A data picture made on this device, so next/image has nothing to optimise.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} width={1080} height={1480} alt={`NESS X pass for ${pass.name}, ${pass.participantId}, with a QR code`} />
      ) : <div className="reg-pass-wait" aria-hidden="true" />}
      <figcaption>
        <a className="btn" href={src || undefined} download={`${pass.participantId}.png`} aria-disabled={!src}>Download pass (PNG)</a>
        <p className="small">If nothing downloads, press and hold the picture and choose Save image. This can happen when the page is opened inside Facebook or Messenger.</p>
      </figcaption>
    </figure>
  );
}

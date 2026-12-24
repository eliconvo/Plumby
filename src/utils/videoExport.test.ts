import test from 'node:test';
import assert from 'node:assert/strict';
import type { KinematicPoint } from '../types/lift';
import { interpolateTrajectoryAtTime } from './videoExport';

const makePoint = (timeSec: number, xPx: number, yPx: number, vyMs: number): KinematicPoint => ({
  timeSec,
  xPx,
  yPx,
  xCm: (xPx - 100) / 2,
  yCm: (400 - yPx) / 2,
  vxMs: 0,
  vyMs,
  speedMs: Math.abs(vyMs),
  accelMs2: 0,
  powerWatts: 500,
  phase: vyMs >= 0 ? 'concentric' : 'eccentric',
  deviationCm: Math.abs((xPx - 100) / 2),
});

test('interpolateTrajectoryAtTime computes exact sub-frame coordinates between timestamps', () => {
  const pts: KinematicPoint[] = [
    makePoint(0.0, 100, 400, 0.0),
    makePoint(0.1, 110, 360, 0.8),
    makePoint(0.2, 114, 300, 1.2),
  ];

  const mid = interpolateTrajectoryAtTime(pts, 0.15);
  assert.ok(mid.currentPt !== null);
  assert.equal(mid.completed.length, 3);
  assert.ok(Math.abs(mid.currentPt.xPx - 112) < 1e-6);
  assert.ok(Math.abs(mid.currentPt.yPx - 330) < 1e-6);
  assert.ok(Math.abs(mid.currentPt.vyMs - 1.0) < 1e-6);

  const atStart = interpolateTrajectoryAtTime(pts, -0.1);
  assert.equal(atStart.currentPt?.yPx, 400);

  const atEnd = interpolateTrajectoryAtTime(pts, 0.5);
  assert.equal(atEnd.currentPt?.yPx, 300);
});

test('selectSupportedH264Codec returns null safely when VideoEncoder is unavailable', async () => {
  const { selectSupportedH264Codec } = await import('./videoExport');
  const codec = await selectSupportedH264Codec(720, 480, 30);
  assert.equal(codec, null);
});

test('decoded marker advances only when the next frame is displayed and stays inside trim', () => {
  const points = [
    {...makePoint(1,100,300,1),frameEndSec:1.04},
    {...makePoint(1.04,110,260,1),frameEndSec:1.06},
  ];
  const at = (time: number) => interpolateTrajectoryAtTime(points,time).currentPt;
  assert.equal(at(0.99),null);
  assert.equal(at(1.039)?.xPx,100);
  assert.equal(at(1.04)?.xPx,110);
  assert.equal(at(1.07),null);
});

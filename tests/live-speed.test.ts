import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { LiveSpeed } from '../src/core/live-speed';
import { createLiveSpeedMeter, placeMeter } from '../src/capture/live-speed-meter';

test('live speed counts keys in the most recent second and decays to zero while idle', () => {
  const speed = new LiveSpeed();
  assert.equal(speed.rate(0), 0);
  for (let at = 1000; at < 2000; at += 100) speed.record(at); // 10 keys within one second
  assert.equal(speed.rate(1950), 10);
  assert.equal(speed.peak, 10);
  assert.equal(speed.rate(2500), 4, 'keys older than one second leave the window');
  assert.equal(speed.rate(3000), 0);
  assert.equal(speed.peak, 10, 'the best second is retained');
  speed.record(3100);
  assert.equal(speed.rate(3100), 1);
  speed.reset();
  assert.equal(speed.rate(3100), 0);
  assert.equal(speed.peak, 0);
});

test('live speed boundary: a key exactly one second old is no longer counted; clock steps back restart', () => {
  const speed = new LiveSpeed();
  speed.record(1000); speed.record(1500);
  assert.equal(speed.rate(2000), 1);
  speed.record(500);
  assert.equal(speed.rate(500), 1);
  assert.equal(speed.peak, 2);
});

test('meter is placed outside the game when there is room, inside only when allowed', () => {
  const meter = { width: 100, height: 30 }, viewport = { width: 1200, height: 800 };
  assert.deepEqual(placeMeter({ x: 100, y: 200, width: 500, height: 400 }, meter, viewport, false), { x: 500, y: 164 });
  assert.deepEqual(placeMeter({ x: 100, y: 0, width: 500, height: 400 }, meter, viewport, false), { x: 606, y: 4 });
  const full = { x: 0, y: 0, width: 1200, height: 800 };
  assert.equal(placeMeter(full, meter, viewport, false), null, 'tab capture never covers the game');
  assert.deepEqual(placeMeter(full, meter, viewport, true), { x: 1092, y: 12 });
  assert.equal(placeMeter({ x: 0, y: 0, width: 0, height: 0 }, meter, viewport, true), null);
  // A game wider than the viewport keeps the inside meter visible at the viewport's right edge.
  assert.deepEqual(placeMeter({ x: 0, y: 0, width: 960, height: 800 }, meter, { width: 600, height: 800 }, true), { x: 492, y: 12 });
  assert.equal(placeMeter({ x: 0, y: 0, width: 960, height: 800 }, meter, { width: 100, height: 800 }, true), null);
});

test('meter renders the current rate in a pointer-transparent shadow root and hides without a game', () => {
  const browser = new Window({ url: 'https://sushida.net/play.html', width: 1200, height: 800 });
  const document = browser.document as unknown as Document;
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  Object.defineProperty(canvas, 'getBoundingClientRect', { value: () => ({ left: 100, top: 200, width: 500, height: 400, right: 600, bottom: 600 }) });
  const meter = createLiveSpeedMeter(document);
  meter.update(0, null, false);
  assert.equal(meter.element, null, 'nothing is added before a game is shown');
  for (let at = 0; at < 1000; at += 125) meter.record(at);
  meter.update(999, canvas, false);
  const host = meter.element!;
  assert.ok(host.isConnected);
  assert.equal(host.style.pointerEvents, 'none');
  assert.equal(host.style.display, 'block');
  assert.equal(host.shadowRoot!.querySelector('b')!.textContent, '8');
  assert.equal(host.shadowRoot!.querySelector('i')!.textContent, '最高 8');
  meter.update(2500, canvas, false);
  assert.equal(host.shadowRoot!.querySelector('b')!.textContent, '0');
  meter.update(2500, null, false);
  assert.equal(host.style.display, 'none');
  meter.reset();
  assert.equal(host.shadowRoot!.querySelector('i')!.textContent, '最高 0');
  browser.close();
});

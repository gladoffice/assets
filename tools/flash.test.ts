// SPDX-License-Identifier: Apache-2.0
// node --test tools/flash.test.ts : made-up films whose answer follows from the words of WCAG 2.3.1
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Flashes, samples } from './flash.ts'

const FPS = 30
const BLACK = [16, 16, 16]
const WHITE = [235, 235, 235]
const RED = [255, 0, 0]
type Paint = (x: number, y: number, t: number) => number[]

/** percent of the worst field of a picture drawn 192 wide (x and y count its pixels), shown on WCAG's screen or `shown` px wide */
function film(paint: Paint, { height = 144, seconds = 3, fps = FPS, shown = 0 } = {}) {
  const [w, h] = samples(192, height, shown)
  const flashes = new Flashes(w, h, fps)
  const frame = new Uint8Array(w * h * 3)
  for (let k = 0; k < Math.round(seconds * fps); k++) {
    for (let y = 0, o = 0; y < h; y++)
      for (let x = 0; x < w; x++) for (const c of paint(((x + 0.5) * 192) / w, ((y + 0.5) * height) / h, k / fps)) frame[o++] = c
    flashes.add(frame)
  }
  return flashes.end().percent
}
/** on and off `hz` times a second */
const on = (t: number, hz = 5) => Math.floor(t * hz * 2 + 1e-6) % 2 === 0
const grey = (v: number) => [v, v, v]
const near = (is: number, want: number, by = 1.5) => assert.ok(Math.abs(is - want) <= by, `${is} % is not ${want} %`)
/** the states one after the other, ten a second, the last one held */
const row =
  (states: number[][]): Paint =>
  (_x, _y, t) =>
    states[Math.min(states.length - 1, Math.floor(t * 10 + 1e-6))]!

test('stripes that change places flash, each in its place', () => {
  assert.equal(film((x, _y, t) => ((Math.floor(x / 8) % 2 === 0) === on(t) ? WHITE : BLACK)), 100)
})

test('a start between the two states hides nothing', () => {
  assert.equal(film((_x, _y, t) => grey(t < 0.1 ? 128 : on(t) ? 102 : 144)), 100)
})

test('a dark red against near black is a red flash', () => {
  assert.equal(film((_x, _y, t) => (on(t) ? [128, 0, 0] : grey(8))), 100)
})

test('an orange before the red hides no red flash', () => {
  const cycle = [RED, grey(127)]
  const orange = [189, 104, 0]
  assert.equal(film(row([orange, ...cycle, ...cycle, ...cycle, ...cycle, RED])), 100)
  assert.equal(film(row([orange, ...cycle, ...cycle, ...cycle, RED])), 0)
})

test('general and red flashes at one moment are one area', () => {
  // a field is 64 px wide: 8 px of white are 12.5 % of it, 16 px of red 25 %
  const paint: Paint = (x, _y, t) => {
    if (x >= 24) return BLACK
    return x < 8 ? (on(t) ? WHITE : BLACK) : on(t) ? RED : grey(127)
  }
  near(film(paint), 37.5)
})

test('greys whose neighbouring peaks and valleys are less than 0.1 apart do not flash', () => {
  const states = [0, 80, 55, 100, 55, 80].map(grey)
  assert.equal(film((_x, _y, t) => states[Math.round(t * FPS) % 6]!), 0)
})

test('a light measures as large as it is', () => {
  near(film((x, _y, t) => (x >= 90 && x < 102 && on(t) ? WHITE : BLACK)), 18.75)
})

test('lights that flash one after the other are not one area', () => {
  const four = (t: number, from: number) => t >= from - 1e-6 && t < from + 4 / 15 - 1e-6 && on(t - from, 15)
  const two =
    (second: number): Paint =>
    (x, _y, t) =>
      (x < 8 && four(t, 1)) || (x >= 24 && x < 32 && four(t, second)) ? WHITE : BLACK
  near(film(two(1.4)), 12.5)
  near(film(two(1)), 25)
})

test('the field is that of the screen, not a part of the film', () => {
  const light: Paint = (x, y, t) => (Math.abs(x - 96) < 32 && Math.abs(y - 72) < 24 && on(t) ? WHITE : BLACK)
  near(film(light, { shown: 384 }), 14.1)
  near(film(light), 100)
})

test('a full strobe flashes, upright and at 60 frames a second too', () => {
  assert.equal(film((_x, _y, t) => (on(t) ? WHITE : BLACK)), 100)
  assert.equal(film((_x, _y, t) => (on(t) ? WHITE : BLACK), { height: 341 }), 100)
  assert.equal(film((_x, _y, t) => (on(t, 30) ? WHITE : BLACK), { fps: 60 }), 100)
})

test('three flashes in a second pass and four do not', () => {
  const times =
    (count: number): Paint =>
    (_x, _y, t) =>
      t >= 1 && t < 1 + count / 5 - 1e-6 && on(t) ? WHITE : BLACK
  assert.equal(film(times(3)), 0)
  assert.equal(film(times(4)), 100)
})

test('a seventh change, half of a fourth flash, passes', () => {
  assert.equal(film((_x, _y, t) => (t >= 1.6 - 1e-6 || (t >= 1 && on(t)) ? WHITE : BLACK)), 0)
})

test('three flashes a second pass for as long as they go on', () => {
  assert.equal(film((_x, _y, t) => (on(t, 3) ? WHITE : BLACK)), 0)
})

test('changes among the light tones do not count', () => {
  assert.equal(film((_x, _y, t) => grey(on(t) ? 255 : 240)), 0)
})

test('a slow fade to white and back does not flash, nor does the noise of a video on it', () => {
  const fade = (t: number) => Math.round(200 * Math.sin((t / 3) * Math.PI))
  const noise = (x: number, y: number, t: number) => Math.round(2 * Math.sin(x * 12.9 + y * 78.2 + t * 997))
  assert.equal(film((_x, _y, t) => grey(fade(t))), 0)
  assert.equal(film((x, y, t) => grey(Math.max(0, fade(t) + noise(x, y, t)))), 0)
})

test('the noise of a video hides no flash', () => {
  // up and down five times a second, a step back within each slope
  const states = [60, 88, 86, 130, 100, 102].map(grey)
  assert.equal(film((_x, _y, t) => states[Math.round(t * FPS) % 6]!), 100)
})

test('a balanced pattern finer than 0.1 degree does not flash', () => {
  // as ffmpeg reads it: each sample the average of stripes half as wide as itself, which slide
  const width = 192 / samples(192, 144)[0]
  const stripes = (x: number, t: number) => {
    let sum = 0
    for (let i = 0; i < 16; i++) sum += (x / width + i / 16 + t * 7.3) % 1 < 0.5 ? 235 : 16
    return Math.round(sum / 16)
  }
  assert.equal(film((x, _y, t) => grey(stripes(x, t))), 0)
})

test('a camera that moves over a detailed picture makes no flash, as its places change at different moments', () => {
  // tiles of 12 px in six tones, past which the picture draws back or slides
  const tone = (a: number, b: number) => grey([20, 200, 90, 235, 60, 150][(((Math.floor(a / 12) * 7 + Math.floor(b / 12) * 11) % 6) + 6) % 6]!)
  assert.ok(film((x, y, t) => tone(x + t * 110, y)) < 25)
  assert.ok(film((x, y, t) => tone((x - 96) * (1 + t), (y - 72) * (1 + t))) < 25)
})

test('a strobe beside a moving picture is found', () => {
  const tone = (a: number, b: number) => grey([20, 200, 90, 235, 60, 150][(Math.floor(a / 12) * 7 + Math.floor(b / 12) * 11) % 6]!)
  near(film((x, y, t) => (x < 32 ? (on(t) ? WHITE : BLACK) : tone(x + t * 110, y))), 50, 8)
})

test('a strobe with a soft slope flashes, in the dark and in the light parts of its picture', () => {
  const light = (t: number) => 0.5 + 0.5 * Math.sin(t * 5 * 2 * Math.PI)
  assert.equal(film((x, _y, t) => grey(Math.round((x % 24 < 12 ? 235 : 130) * light(t)))), 100)
})

test('one slow change that all places share is one moment, not eight', () => {
  // a fade of a third of a second, then seven changes in each tile, at frames of its own
  const changes = (x: number, y: number, t: number) => {
    const tile = Math.floor(x / 4) * 37 + Math.floor(y / 4) * 101
    return [...Array(7).keys()].filter((i) => 41 + i * 2 + ((tile * (i + 3) * 7919) % 11) / 5.5 <= t * FPS).length
  }
  const paint: Paint = (x, y, t) => (t < 4 / 3 ? grey(Math.round(16 + 84 * Math.min(1, Math.max(0, (t - 1) * 3)))) : changes(x, y, t) % 2 ? BLACK : grey(100))
  assert.ok(film(paint) < 25)
})

test('a soft strobe whose halves change in turn flashes in both', () => {
  const light = (t: number) => Math.abs(((t * 4) % 1) * 2 - 1)
  assert.equal(film((x, _y, t) => grey(Math.round(16 + 219 * light(x % 32 < 16 ? t : t + 1 / 8)))), 100)
})

test('an edge that passes once does not flash', () => {
  assert.equal(film((x, _y, t) => (x < t * 100 ? WHITE : BLACK)), 0)
})

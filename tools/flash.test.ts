// SPDX-License-Identifier: Apache-2.0
// node --test flash.test.ts : made-up films whose answer is known
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FPS, WIDTH, measure, readHeight } from './flash.ts'

const H = readHeight(1920, 1080)
const BLACK = [16, 16, 16]
const WHITE = [235, 235, 235]
type Paint = (x: number, y: number, t: number) => number[]

/** three seconds of a picture; x and y run from 0 to 1, t in seconds */
function film(paint: Paint, height = H) {
  const n = 3 * FPS
  const out = new Uint8Array(n * WIDTH * height * 3)
  let o = 0
  for (let k = 0; k < n; k++)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < WIDTH; x++) for (const c of paint(x / WIDTH, y / height, k / FPS)) out[o++] = c
  return measure(out, height)
}
/** on and off `hz` times a second */
const on = (t: number, hz: number) => Math.floor(t * hz * 2 + 1e-6) % 2 === 0

test('a full strobe flashes everywhere', () => {
  assert.equal(film((_x, _y, t) => (on(t, 5) ? WHITE : BLACK)).light.percent, 100)
})

test('a strobe on 40 % of the picture fills a field', () => {
  assert.equal(film((x, _y, t) => (x < 0.4 && on(t, 5) ? WHITE : BLACK)).light.percent, 100)
})

test('half against half does not cancel out', () => {
  assert.equal(film((x, _y, t) => (x < 0.5 === on(t, 5) ? WHITE : BLACK)).light.percent, 100)
})

test('squares of a quarter that change places flash', () => {
  const swap: Paint = (x, y, t) => ((Math.floor(x * 4) + Math.floor((y * 4 * 9) / 16)) % 2 === 0) === on(t, 5) ? WHITE : BLACK
  assert.ok(film(swap).light.percent > 50)
})

test('thin stripes that slide do not flash', () => {
  for (const speed of [0.1, 0.4, 1]) {
    const slide: Paint = (x, _y, t) => ((x + t * speed) * 48) % 1 < 0.5 ? WHITE : BLACK
    assert.equal(film(slide).light.percent, 0)
  }
})

test('a slow fade to white and back does not flash', () => {
  assert.equal(film((_x, _y, t) => Array(3).fill(Math.round(235 * Math.sin((t / 3) * Math.PI)))).light.percent, 0)
})

test('three flashes in a second pass and four do not', () => {
  const times = (count: number): Paint => (_x, _y, t) => (t >= 1 && t < 1 + count / 5 && on(t, 5) ? WHITE : BLACK)
  assert.equal(film(times(3)).light.percent, 0)
  assert.equal(film(times(4)).light.percent, 100)
})

test('a seventh change, half of a fourth flash, passes', () => {
  // white from 1.6 s on: four times up, three times down
  assert.equal(film((_x, _y, t) => (t >= 1.6 - 1e-6 || (t >= 1 && on(t, 5)) ? WHITE : BLACK)).light.percent, 0)
})

test('a small light that blinks stays under the limit', () => {
  const { light } = film((x, y, t) => (Math.abs(x - 0.5) < 0.03 && Math.abs(y - 0.5) < 0.05 && on(t, 5) ? WHITE : BLACK))
  assert.ok(light.percent > 0 && light.percent < 25, String(light.percent))
})

test('changes among the light tones do not count', () => {
  assert.equal(film((_x, _y, t) => (on(t, 5) ? [255, 255, 255] : [240, 240, 240])).light.percent, 0)
})

test('red against a grey of the same luminance is a red flash only', () => {
  const { light, red } = film((_x, _y, t) => (on(t, 5) ? [255, 0, 0] : [127, 127, 127]))
  assert.equal(light.percent, 0)
  assert.equal(red.percent, 100)
})

test('an upright film is measured the same way', () => {
  assert.equal(film((_x, y, t) => (y < 0.4 && on(t, 5) ? WHITE : BLACK), readHeight(1080, 1920)).light.percent, 100)
})

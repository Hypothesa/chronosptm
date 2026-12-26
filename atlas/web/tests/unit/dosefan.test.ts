// The dose response's fan on a card (src/lib/explore/dosefan.ts): the labels never overlap and keep their order,
// lines that end together share a label, and a line that would stretch the y axis more than 3× runs off the chart
// with its value in words. Invented numbers, modelled on the S5 card of the demo run (100 % plunging toward −20).
import { describe, expect, it } from 'vitest'
import { fanDomain, fitLabels, labelText, offWords, placeLabels, shareLabels } from '../../src/lib/explore/dosefan'

describe('the dose fan', () => {
  it('labels: spread apart by at least the gap, in their order, inside the plot; a moved label has a leader', () => {
    const placed = placeLabels([{ y: 50, text: '25 %' }, { y: 52, text: '50 %' }, { y: 53, text: '75 %' }, { y: 120, text: '100 %' }], 10, 140, 13)
    expect(placed.map((p) => p.text)).toEqual(['25 %', '50 %', '75 %', '100 %'])
    for (let i = 1; i < placed.length; i++) expect(placed[i].y - placed[i - 1].y).toBeGreaterThanOrEqual(13 - 1e-9)
    for (const p of placed) {
      expect(p.y).toBeGreaterThanOrEqual(10)
      expect(p.y).toBeLessThanOrEqual(140)
    }
    // one that needs no room keeps its place and has no leader
    expect(placed[3]).toMatchObject({ y: 120, end: 120, leader: false })
    expect(placed.slice(0, 3).some((p) => p.leader)).toBe(true)
    expect(placed.map((p) => p.end)).toEqual([50, 52, 53, 120])
  })

  it('labels: clamped inside the plot from both ends, still apart, in their order', () => {
    const low = placeLabels([{ y: 200, text: 'a' }, { y: 201, text: 'b' }, { y: 199, text: 'c' }], 0, 100, 13)
    expect(low.map((p) => p.text)).toEqual(['c', 'a', 'b'])
    expect(low.map((p) => p.y)).toEqual([74, 87, 100])
    const high = placeLabels([{ y: -40, text: 'a' }, { y: -39, text: 'b' }], 0, 100, 13)
    expect(high.map((p) => p.y)).toEqual([0, 13])
    // no room for the gap: spread evenly over the plot, never on top of each other
    const tight = placeLabels([{ y: 5, text: 'a' }, { y: 5, text: 'b' }, { y: 5, text: 'c' }], 0, 20, 13)
    expect(tight.map((p) => p.y)).toEqual([0, 10, 20])
    expect(placeLabels([], 0, 100, 13)).toEqual([])
  })

  it('lines that end within a pixel of each other share one label: a range when 3 or more doses run on, else a list', () => {
    expect(labelText([25, 50, 75, 100])).toBe('25–100 %')
    expect(labelText([50, 75, 100])).toBe('50–100 %')
    expect(labelText([25, 50])).toBe('25, 50 %')
    expect(labelText([25, 75])).toBe('25, 75 %')
    expect(labelText([100])).toBe('100 %')
    const shared = shareLabels([{ y: 40.2, pct: 50 }, { y: 40, pct: 25 }, { y: 40.9, pct: 75 }, { y: 80, pct: 100 }])
    expect(shared).toEqual([{ y: 40, pcts: [25, 50, 75], text: '25–75 %' }, { y: 80, pcts: [100], text: '100 %' }])
    // within a pixel of the one before, by turns
    expect(shareLabels([{ y: 10, pct: 25 }, { y: 12, pct: 50 }]).map((s) => s.text)).toEqual(['25 %', '50 %'])
  })

  it('a column too short for every label a line apart: the two nearest share one, until it holds them', () => {
    const groups = shareLabels([{ y: 10, pct: 25 }, { y: 12, pct: 50 }, { y: 30, pct: 75 }, { y: 50, pct: 100 }])
    expect(fitLabels(groups, 0, 60, 14)).toEqual(groups)
    const fit = fitLabels(groups, 0, 30, 14)
    expect(fit.map((g) => g.text)).toEqual(['25, 50 %', '75 %', '100 %'])
    expect(fit[0]).toMatchObject({ y: 11, pcts: [25, 50] })
    expect(fitLabels(groups, 0, 10, 14).map((g) => g.text)).toEqual(['25–100 %'])
    // the labels it gives fit a line apart
    const placed = placeLabels(fit.map((g) => ({ y: g.y, text: g.text })), 0, 30, 14)
    for (let i = 1; i < placed.length; i++) expect(placed[i].y - placed[i - 1].y).toBeGreaterThanOrEqual(14)
  })

  it('the y axis takes measured, as fitted and your change, and a dose line unless it makes the span more than 3× wider', () => {
    // the S5 card: measured and the model lines between −1.4 and 1.9; the 100 % line plunges to −20.3 by 10 min
    const base = [0, 1.1, 1.9, 1.5, 0.6, 0.2, -1.4, -1.2]
    const times = [0, 5, 10, 120, 240]
    const doses = [
      [0, -0.2, -0.4, -0.5, -0.5],
      [0, -0.5, -0.9, -1.1, -1.2],
      [0, -0.9, -1.6, -2.1, -2.3],
      [0, -12.1, -20.3, null, null],
    ]
    const d = fanDomain(base, doses)
    expect(d.off).toEqual([false, false, false, true])
    expect(d.lo).toBe(-2.3)
    expect(d.hi).toBe(1.9)
    // its label says where it goes, in words, with the card's time unit
    expect(offWords(100, times, doses[3], d, 'min')).toEqual({ dir: 'down', text: '100 % ↓ to −20.3 by 10 min', t: 10, exit: expect.closeTo(5 * (2.3 / 12.1), 9) })
    // going up, and at the end of the run
    const up = fanDomain([0, 1], [[0, 2, 9.25]])
    expect(up.off).toEqual([true])
    expect(offWords(75, [0, 120, 240], [0, 2, 9.25], up, 'min').text).toBe('75 % ↑ to 9.25 by 240 min')
    // within 3× it is taken
    expect(fanDomain([0, 1], [[0, -2]]).off).toEqual([false])
    // nothing else to go by: every dose line is taken
    expect(fanDomain([], [[0, -20]])).toEqual({ lo: -20, hi: 0, off: [false] })
  })
})

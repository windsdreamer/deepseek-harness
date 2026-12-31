import { describe, expect, it } from 'vitest'
import { clampWidth, computeColumns } from '../src/client/columns.ts'

describe('clampWidth', () => {
  it('clamps into the range and rounds', () => {
    expect(clampWidth(250.4, 240, 420)).toBe(250)
    expect(clampWidth(100, 240, 420)).toBe(240)
    expect(clampWidth(9999, 240, 420)).toBe(420)
  })
})

describe('computeColumns', () => {
  it('gives each edge column its preference when the center has enough room', () => {
    expect(computeColumns(1920, 280, 864)).toEqual({ sidebar: 280, leftbar: 0, center: 776, rightbar: 864 })
  })

  it('keeps only the left rail when both panels are closed', () => {
    expect(computeColumns(1920, 0, 0)).toEqual({ sidebar: 56, leftbar: 0, center: 1864, rightbar: 0 })
  })

  it('aligns an expanded sidebar to the fold midpoint without widening a collapsed rail', () => {
    expect(computeColumns(951, 280, 864, 56, true)).toEqual({ sidebar: 475.5, leftbar: 0, center: 475.5, rightbar: 0 })
    expect(computeColumns(951, 0, 0, 56, true)).toEqual({ sidebar: 56, leftbar: 0, center: 895, rightbar: 0 })
  })

  it('clamps sidebar preferences and limits the right panel to 70% of the frame', () => {
    expect(computeColumns(3000, 9999, 9999)).toEqual({ sidebar: 420, leftbar: 0, center: 480, rightbar: 2100 })
    expect(computeColumns(1920, 1, 1)).toEqual({ sidebar: 264, leftbar: 0, center: 1356, rightbar: 300 })
  })

  it.each([
    [1300, 280, 620, 400],
    [1100, 280, 420, 400],
    [1120, 420, 300, 400],
    [1119, 420, 0, 699],
    [1024, 420, 0, 604],
    [756, 0, 300, 400],
    [755, 0, 0, 699],
    [455, 0, 0, 399],
    [20, 0, 0, 0],
  ])('solves frame %i and sidebar %i to right %i and center %i', (viewport, sidebar, rightbar, center) => {
    expect(computeColumns(viewport, sidebar, 864)).toEqual({ sidebar: sidebar || 56, leftbar: 0, center, rightbar })
  })

  it('does not reduce the wide sidebar to keep a normal right panel open', () => {
    expect(computeColumns(1024, 420, 500)).toEqual({ sidebar: 420, leftbar: 0, center: 604, rightbar: 0 })
  })

  it('restores a still-open preference when the frame widens', () => {
    expect(computeColumns(1100, 280, 864).rightbar).toBe(420)
    expect(computeColumns(1920, 280, 864).rightbar).toBe(864)
  })

  it('leaves a closed right track closed when the frame widens', () => {
    expect(computeColumns(755, 0, 0).rightbar).toBe(0)
    expect(computeColumns(1920, 0, 0).rightbar).toBe(0)
  })

  it('reserves the left auxiliary column before the right column', () => {
    expect(computeColumns(1920, 280, 0, 56, false, 320)).toEqual({ sidebar: 280, leftbar: 320, center: 1320, rightbar: 0 })
    expect(computeColumns(1200, 280, 400, 56, false, 320)).toEqual({ sidebar: 280, leftbar: 320, center: 600, rightbar: 0 })
  })

  it('clamps the left auxiliary column and drops it when the center cannot stay protected', () => {
    expect(computeColumns(3000, 280, 0, 56, false, 9999)).toEqual({ sidebar: 280, leftbar: 480, center: 2240, rightbar: 0 })
    expect(computeColumns(3000, 280, 0, 56, false, 1)).toEqual({ sidebar: 280, leftbar: 260, center: 2460, rightbar: 0 })
    expect(computeColumns(900, 280, 0, 56, false, 320)).toEqual({ sidebar: 280, leftbar: 0, center: 620, rightbar: 0 })
  })
})

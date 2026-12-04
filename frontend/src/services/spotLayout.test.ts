import { describe, expect, it } from 'vitest'
import {
  getPillarNumber,
  getPillarNumbersForPage,
  getSpotPageForId,
  getSpotSections,
  getSpots,
  spotStatusText,
} from './spotLayout'

describe('parking spot layout', () => {
  it('uses the database Adithayathon levels and three-digit spot codes', () => {
    const floors = getSpotSections('adt', 'Adithayathon Parking', 150)

    expect(floors.map(({ id, spotCount }) => [id, spotCount])).toEqual([
      ['L1', 50],
      ['L2', 50],
      ['L3', 50],
    ])
    expect(getSpots(floors[0]!).at(0)?.label).toBe('L1-001')
    expect(getSpots(floors[2]!).at(-1)?.label).toBe('L3-050')
  })

  it('uses the database Physics rows and two-digit spot codes', () => {
    const sections = getSpotSections('phy', 'Faculty of Science (Physics) Parking', 90)

    expect(sections.map(({ id, label, spotCount }) => [id, label, spotCount])).toEqual([
      ['A', 'A', 30],
      ['B', 'B', 30],
      ['C', 'C', 30],
    ])
    expect(getSpots(sections[0]!).at(0)?.label).toBe('A-01')
    expect(getSpots(sections[2]!).at(-1)?.label).toBe('C-30')
  })

  it('increments pillar numbers in pairs for each ten-spot group', () => {
    expect(getPillarNumbersForPage(0)).toEqual({ left: 1, right: 2 })
    expect(getPillarNumbersForPage(1)).toEqual({ left: 3, right: 4 })
    expect(getPillarNumbersForPage(2)).toEqual({ left: 5, right: 6 })
    expect(getPillarNumber(0)).toBe(1)
    expect(getPillarNumber(4)).toBe(1)
    expect(getPillarNumber(5)).toBe(2)
    expect(getPillarNumber(10)).toBe(3)
    expect(getPillarNumber(29)).toBe(6)
  })

  it('finds the map page for a spot in its section', () => {
    const section = getSpotSections('phy', 'Faculty of Science (Physics) Parking', 90)[1]!

    expect(getSpotPageForId(section, 'B-01')).toBe(0)
    expect(getSpotPageForId(section, 'B-12')).toBe(1)
    expect(getSpotPageForId(section, 'B-30')).toBe(2)
  })
})

describe('spot map text and the reserved spot (EVIDENCE B13)', () => {
  it('shows "Reserved" only to the driver holding the spot and "Occupied" to everyone else', () => {
    expect(spotStatusText('in_session', true, 'A-07')).toBe('Reserved')
    expect(spotStatusText('in_session', false, 'A-07')).toBe('Occupied')
    expect(spotStatusText('occupied', false, 'A-07')).toBe('Occupied')
    expect(spotStatusText('available', false, 'A-07')).toBe('A-07')
    expect(spotStatusText('stale', false, 'A-07')).toBe('Old data')
    expect(spotStatusText(undefined, false, 'A-07')).toBe('Unknown')
  })

  it('finds the map page that shows the reserved spot', () => {
    const rowA = getSpotSections('phy', 'Faculty of Science (Physics) Parking', 90).find((s) => s.id === 'A')!
    expect(getSpotPageForId(rowA, 'A-01')).toBe(0)
    expect(getSpotPageForId(rowA, 'A-10')).toBe(0)
    expect(getSpotPageForId(rowA, 'A-11')).toBe(1)
    expect(getSpotPageForId(rowA, 'A-30')).toBe(2)
    expect(getSpotPageForId(rowA, 'B-01')).toBe(0)
    const l2 = getSpotSections('adt', 'Adithayathon Parking', 150).find((s) => s.id === 'L2')!
    expect(getSpotPageForId(l2, 'L2-014')).toBe(1)
  })
})

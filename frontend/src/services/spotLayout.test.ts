import { describe, expect, it } from 'vitest'
import {
  getPillarNumber,
  getPillarNumbersForPage,
  getSpotPageForId,
  getSpotSections,
  getSpots,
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

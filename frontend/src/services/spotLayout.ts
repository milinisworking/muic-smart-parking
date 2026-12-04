export interface SpotSection {
  id: string
  label: string
  spotCount: number
  availabilityOffset: number
}

export interface ParkingSpot {
  id: string
  label: string
  index: number
}

export const SPOTS_PER_PAGE = 10
export const SPOTS_PER_SIDE = 5

export function getParkingBuildingType(
  zoneId: string,
  zoneName: string,
): 'adithayathon' | 'physics' | null {
  const identity = `${zoneId} ${zoneName}`.toLowerCase()
  if (identity.includes('physics') || identity.includes('phy')) return 'physics'
  if (identity.includes('aditaya') || identity.includes('adithaya') || identity.includes('adt')) {
    return 'adithayathon'
  }
  return null
}

export function getSpotSections(zoneId: string, zoneName: string, capacity: number): SpotSection[] {
  const buildingType = getParkingBuildingType(zoneId, zoneName)
  if (buildingType === 'physics') {
    return [
      { id: 'A', label: 'A', spotCount: 30, availabilityOffset: 0 },
      { id: 'B', label: 'B', spotCount: 30, availabilityOffset: 30 },
      { id: 'C', label: 'C', spotCount: 30, availabilityOffset: 60 },
    ]
  }

  if (buildingType === 'adithayathon') {
    const floorCount = 3
    const spotsPerFloor = Math.floor(capacity / floorCount)
    const extraSpots = capacity % floorCount
    let availabilityOffset = 0
    return Array.from({ length: floorCount }, (_, index) => {
      const spotCount = spotsPerFloor + (index < extraSpots ? 1 : 0)
      const section = {
        id: `L${index + 1}`,
        label: `L${index + 1}`,
        spotCount,
        availabilityOffset,
      }
      availabilityOffset += spotCount
      return section
    })
  }

  return [{ id: 'P1', label: 'Parking', spotCount: Math.max(0, capacity), availabilityOffset: 0 }]
}

export function getSpots(section: SpotSection): ParkingSpot[] {
  return Array.from({ length: section.spotCount }, (_, index) => ({
    id: formatSpotCode(section.id, index + 1),
    label: formatSpotCode(section.id, index + 1),
    index,
  }))
}

export function getSpotNumberDigits(sectionId: string): number {
  return sectionId.startsWith('L') ? 3 : 2
}

export function formatSpotCode(sectionId: string, spotNumber: number): string {
  return `${sectionId}-${String(spotNumber).padStart(getSpotNumberDigits(sectionId), '0')}`
}

export function getPillarNumbersForPage(page: number): { left: number; right: number } {
  return { left: page * 2 + 1, right: page * 2 + 2 }
}

export function getPillarNumber(spotIndex: number): number {
  return Math.floor(spotIndex / SPOTS_PER_SIDE) + 1
}

export function getPillarNumberForSpotId(spotId: string): number | null {
  const spotNumber = Number(spotId.split('-').at(-1))
  if (!Number.isInteger(spotNumber) || spotNumber < 1) return null
  return getPillarNumber(spotNumber - 1)
}

export function getSpotPageCount(section: SpotSection): number {
  return Math.ceil(section.spotCount / SPOTS_PER_PAGE)
}

export function getSpotPageForId(section: SpotSection, spotId: string): number {
  const index = getSpots(section).findIndex((spot) => spot.id === spotId)
  return index < 0 ? 0 : Math.floor(index / SPOTS_PER_PAGE)
}

export function getSpotsOnPage(section: SpotSection, page: number): ParkingSpot[] {
  const start = Math.max(0, page) * SPOTS_PER_PAGE
  return getSpots(section).slice(start, start + SPOTS_PER_PAGE)
}

export function isAvailableByZoneSnapshot(
  section: SpotSection,
  spot: ParkingSpot,
  availableCount: number,
): boolean {
  return section.availabilityOffset + spot.index < Math.max(0, availableCount)
}

// Page of the spot map (SPOTS_PER_PAGE spots per page) that shows this spot; 0 if it is not in the section.
export function getSpotPageForId(section: SpotSection, spotId: string): number {
  const index = getSpots(section).findIndex((spot) => spot.id === spotId)
  return index < 0 ? 0 : Math.floor(index / SPOTS_PER_PAGE)
}

// Text on a spot of the map. A spot held by a session reads "Reserved" only for its holder; for every
// other driver it reads "Occupied", the same as an Occupied report, so nobody learns whose session it is.
export function spotStatusText(status: string | undefined, heldByYou: boolean, label: string): string {
  switch (status) {
    case 'available': return label
    case 'occupied': return 'Occupied'
    case 'in_session': return heldByYou ? 'Reserved' : 'Occupied'
    case 'stale': return 'Old data'
    default: return 'Unknown'
  }
}

export type ZoneStatus = 'Available' | 'Full' | 'Stale'

export interface Zone {
  id: string
  name: string
  capacity: number
  available: number
  updatedMinutesAgo: number
  status: ZoneStatus
}

export interface OperatorEntry {
  id: number
  time: string
  value: number
  accepted: boolean
  reason: string
  zoneName: string
}

export const initialZones: Zone[] = [
  { id: 'adithayathon', name: 'Adithayathon Parking', capacity: 150, available: 0, updatedMinutesAgo: 2, status: 'Full' },
  { id: 'park-2', name: 'Park 2 Starbucks Parking', capacity: 150, available: 4, updatedMinutesAgo: 2, status: 'Available' },
  { id: 'stale-zone', name: 'MUIC East Lot', capacity: 80, available: 12, updatedMinutesAgo: 12, status: 'Stale' },
]

export const initialOperatorEntries: OperatorEntry[] = [
  { id: 1, time: '21:45', value: 4, accepted: true, reason: 'Latest accepted', zoneName: 'Park 2 Starbucks Parking' },
  { id: 2, time: '21:47', value: 151, accepted: false, reason: 'Above capacity (150)', zoneName: 'Park 2 Starbucks Parking' },
  { id: 3, time: '21:47', value: -1, accepted: false, reason: 'Below zero', zoneName: 'Park 2 Starbucks Parking' },
  { id: 4, time: '21:40', value: 7, accepted: false, reason: 'Older than latest (21:45)', zoneName: 'Park 2 Starbucks Parking' },
  { id: 5, time: '21:30', value: 0, accepted: true, reason: 'Shown as Full', zoneName: 'Park 2 Starbucks Parking' },
]

export const spotNumbers = Array.from({ length: 20 }, (_, index) => index + 1)

export const occupiedSpots = new Set([1, 3, 5, 8, 10, 11, 14, 17, 20])

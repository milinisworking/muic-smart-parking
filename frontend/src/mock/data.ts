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
  { id: 'phy', name: 'Faculty of Science (Physics) Parking', capacity: 90, available: 4, updatedMinutesAgo: 2, status: 'Available' },
  { id: 'stale-zone', name: 'MUIC East Lot', capacity: 80, available: 12, updatedMinutesAgo: 12, status: 'Stale' },
]

export const initialOperatorEntries: OperatorEntry[] = [
  { id: 1, time: '21:45', value: 4, accepted: true, reason: 'Latest accepted', zoneName: 'Faculty of Science (Physics) Parking' },
  { id: 2, time: '21:47', value: 91, accepted: false, reason: 'Above capacity (90)', zoneName: 'Faculty of Science (Physics) Parking' },
  { id: 3, time: '21:47', value: -1, accepted: false, reason: 'Below zero', zoneName: 'Faculty of Science (Physics) Parking' },
  { id: 4, time: '21:40', value: 7, accepted: false, reason: 'Older than latest (21:45)', zoneName: 'Faculty of Science (Physics) Parking' },
  { id: 5, time: '21:30', value: 0, accepted: true, reason: 'Shown as Full', zoneName: 'Faculty of Science (Physics) Parking' },
]

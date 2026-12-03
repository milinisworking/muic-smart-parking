export type ZoneStatus = 'Available' | 'Full' | 'Stale'

export interface Zone {
  id: string
  name: string
  capacity: number
  available: number
  updatedMinutesAgo: number
  status: ZoneStatus
}

export const initialZones: Zone[] = [
  { id: 'adithayathon', name: 'Adithayathon Parking', capacity: 150, available: 0, updatedMinutesAgo: 2, status: 'Full' },
  { id: 'phy', name: 'Faculty of Science (Physics) Parking', capacity: 90, available: 4, updatedMinutesAgo: 2, status: 'Available' },
  { id: 'stale-zone', name: 'MUIC East Lot', capacity: 80, available: 12, updatedMinutesAgo: 12, status: 'Stale' },
]

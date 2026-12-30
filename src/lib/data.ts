import farmsJson from '../data/farms.json'
import plannedJson from '../data/planned.json'
import zonesJson from '../data/zones.json'
import type { Area, Farm, PlannedSite, Unplaced } from './types'

// JSON imports widen literals and tuples, so the shapes are asserted once here.
export const FARMS = farmsJson as unknown as Farm[]
export const PLANNED = plannedJson.sites as unknown as PlannedSite[]
/** Announced projects with no published location outline. */
export const UNPLACED = plannedJson.unplaced as Unplaced[]
export const STATE_GEOM = zonesJson.state as unknown as Area
export const NORTH_GEOM = zonesJson.zones.northern as unknown as Area

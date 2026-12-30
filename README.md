# SolarView

A map of 115 solar farms in southern and central Arizona: what they produce, what they earn, their share of each local grid, and 69 future sites in yellow with a 2035 forecast. It runs entirely in the browser.

```
npm install
npm start         # fastest: builds, then opens http://localhost:4173
npm run dev      # for editing: http://localhost:5173
npm test
npm run build    # static site in dist/
```

## Data

- **Capacity and grid operator:** EIA-860M, November 2026. A few sites feed more than one grid and are split by plant.
- **Farm outlines:** USGS/LBNL USPVDB v4.0, and OpenStreetMap for newer plants.
- **Peak demand (2026):** APS 9,164 MW, SRP 9,072 MW, TEP 2,421 MW, from the project brief.
- **Not included:** Northern Arizona, plants under 1 MW, and rooftop systems EIA does not list.
- **Wilmot Energy Center II** has no published outline. It is traced from December 2026 satellite photos: new panel blocks near the first Wilmot farm, with the area expected of 100 MW.

### Future sites

`scripts/build-planned.mjs` holds every site with its source link and says who published its outline. Checked in December 2026.

- **Outlines** come from BLM's rights-of-way register and land descriptions, Maricopa and Pinal county planning cases, county parcels, or the developer's or a newspaper's site map. Where an acreage is published, the outline is within 7% of it (most within 3%). The exception is Ranegras Plains (+19%), whose notice lists whole parcels around a smaller array.
- **Pioneer** joins BrightNight's own parcels with the state parcels that match its aerial map. **Marigold** is the land SRP owns in the area it described. Both are best matches, not published boundaries.
- **Not drawn:** 17 projects with no published outline are listed by name.
- **Left out:** Northern Arizona, projects denied or withdrawn (Silver King's county case, Silver Reef, the 660-acre Red Rock site), and Eagle Eye, whose BLM application closed in April 2026.
- MW is as reported. Some sources quote solar and battery together (Harquahala Sun, Hyder, Vulcan, Three Points). Most open BLM applications publish no MW.

Survey records draw many sites as staircases with power-line strips attached. `scripts/smooth.mjs` cleans these up: it merges touching parcels, removes narrow strips and small detached pieces, and straightens edges. On federal land it also turns long staircases into diagonals. These sites say "simplified" next to their border source. Most areas change by less than 5%; the largest changes are Vulture City (−26%) and Calypte (−18%), where long power-line routes were removed.

### 2035 forecast

| Input | Value | Basis |
|---|---|---|
| Built, "likely" | 100% of projects under construction, 50% of approved, 13% of proposed | 13% is Berkeley Lab's *Queued Up 2026* completion rate; 50% is an assumption |
| Peak demand in 2035 | APS 12,000 MW, SRP 14,096 MW, TEP 2,980 MW | APS and SRP forecasts; TEP is our estimate from 1.2% yearly growth plus 286 MW of signed data-center load |
| Arizona's electricity use | grows as fast as those peaks combined | assumption |
| Output of a new MW | the model above, at 1.27 MW of panels per grid MW | average of today's farms |
| No announced buyer | split between grids like today's solar | assumption |

Only projects with a published MW count, plus undrawn ones that are on EIA's planned list. Retirements, price changes and curtailment are not modelled.

## How the numbers work

- **Energy** = DC capacity × yearly sunlight (2,850 kWh/m² tracking, 2,400 fixed) × 0.80 system losses × 0.96 heat loss. Solana is solar-thermal and uses a 32% capacity factor.
- **Sales** = energy × $55/MWh, an assumed flat price. Real contracts differ. Costs are not subtracted.
- **Share of a local grid** = solar capacity ÷ that utility's peak demand. It is not the share of energy used.
- **Share of Arizona's electricity** = modelled September output ÷ EIA's 12,389 GWh for September 2026.

`archive/full-dashboard.zip` holds the earlier version with sliders, substations, financials and GeoJSON import.

## Simulation

Choose **Simulation**, pick a plant type and click its corners on the map (finish with a double-click, Enter, or the Finish button). The size, yearly output, type and grid of each plant can be changed afterwards. Simulated plants appear in teal, never enter the real totals, and disappear when you switch back to **Real solar farms**.

| Type | MW per km² | Runs, share of the year | Build cost, $/kW | CO₂, lb/kWh | Water, gal/MWh |
|---|---|---|---|---|---|
| Solar | 43 | 31.8% | 1,250–1,850 | 0 | 1 |
| Wind | 3 | 25% | 1,900–2,750 | 0 | 0 |
| Coal | 247 | 48.7% | 3,495–7,405 | 2.31 | 687 |
| Oil | 247 | 8.9% | 1,100–1,650 | 2.46 | 826 |
| Nuclear | 247 | 91.0% | 12,300–17,570 | 0 | 672 |

- **Land.** Solar: average of the farms in this app. Wind: [NREL, 2009](https://tethys.pnnl.gov/sites/default/files/publications/Denholm_et_al_2009.pdf). Coal and nuclear: 1 acre per MW, the top of the 0.5–1.0 range from [Thunder Said Energy](https://thundersaidenergy.com/downloads/is-there-enough-land-for-an-energy-transition/), close to Palo Verde's 4,000 acres. Oil is assumed to match coal. Mines and fuel supply are not included.
- **Yearly output.** Solar uses this app's own model. Wind is our estimate from two Arizona wind farms (about 20% and 25%); the US average is 34%. Coal and nuclear: [US averages for 2025](https://www.nacleanenergy.com/solar/renewables-were-26-of-u-s-electrical-generation-and-36-of-installed-capacity-in-2025-as-eia-projects-even-faster-solar-wind-battery-growth-in-2026). Oil: US oil-fired steam plants in 2024, [EIA table 6.07.A](https://www.eia.gov/electricity/monthly/epm_table_grapher.php?t=epmt_6_07_a).
- **Build cost.** [Lazard LCOE+, July 2026](https://www.lazard.com/media/kcfconhf/lazards-lcoeplus_vf.pdf). It has no oil plant, so oil uses its gas peaking plant.
- **CO₂.** [EIA](https://www.eia.gov/tools/faqs/faq.php?id=74&t=11), from the plant itself, not from building it or producing fuel.
- **Water.** [Macknick et al., 2012](https://openei.org/datasets/files/969/pub/1748-9326_7_4_045802.pdf), medians with cooling towers. It has no oil plant, so oil uses its gas steam plant.
- Size grows with the drawn area, with no upper limit. Large nuclear or coal areas can therefore exceed anything ever built, so the app compares them with Palo Verde (3,937 MW) and the former Navajo coal plant (2,250 MW). It does not check whether enough cooling water exists.
- **All local grids** adds up APS, SRP and TEP and compares capacity with their combined peak demand (20,657 MW in 2026, 29,076 MW in 2035). It leaves out plants that feed California or other outside grids.
- Every plant sells at the same $55 per MWh and demand stays the same, so new plants replace other power. The model ignores fuel cost, permits, power lines and the hour of the day. Grid share is capacity divided by peak demand, and solar does not reach full output at the evening peak.

## Map photos

- **Newest (default):** Copernicus Sentinel-2 from the last 120 days, newest cloud-free photo on top, through Microsoft Planetary Computer (no key). About 10 m per pixel, so farms are clear but single panels are not. It loads from zoom 10; wider views use Esri.
- **Sharpest:** Esri World Imagery. More detail, but a mix of dates, so farms built recently may be missing.

## Accuracy check (December 2026)

A detector (gradient-boosted trees) was trained on the farms' own pixels in six Sentinel-2 bands, then run over the whole study area at about 32 m per pixel. Each farm was scored by a model trained without its map block.

- It recognised 91 of 113 known farms. Most misses are rooftops, or arrays that were glaring or very dark in the photo. It supports the map but does not replace the official lists.
- It flagged 566 places outside the outlines. All were reviewed by eye. Nearly all were fields, mines, feedlots or rock.
- **Fixed:** McFarland B was drawn on Ironwood Solar's site, 12 km away. Ironwood now has its own outline (built, not yet operating). Three blocks moved from West Line and Central Line to Eleven Mile, because they were bare ground in mid-2023.
- **Added:** TSMC Arizona's solar canopy (14.5 MW, the company's figure, not on EIA's list). A newer second canopy there has no published size and is not counted.
- **Left out:** Casa Blanca Canal Solar (1.3 MW, not on EIA's list, grid operator not confirmed) and a farm near Vidal, across the river in California.

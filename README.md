# India Power Map

A learning project. Pick any place in India and see who supplies its electricity, which power plants it probably comes from, a likely route along real transmission lines, and a typical day hour by hour.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer. In a terminal opened in this folder:

```
npm install
npm run dev
```

Save a file in `src` and the page updates by itself. Press Ctrl+C to stop. `npm run build` checks the types and makes a finished site in `dist`.

Read `LEARN.md` to understand the code, one idea at a time.

## What is known and what is estimated

| | Gujarat | Other states |
|---|---|---|
| Supplier | One or two companies for each pincode | One company for each district, or two where a district is split |
| Plants and shares | Copied from the regulator's orders | **Our estimate** |
| Route | Likely path | Likely path |
| Typical day | Estimate | Estimate |

Torrent Power's figures are actual purchases for April 2024 to March 2025. The state companies' figures are the approved plan for April 2026 to March 2027. Don't compare the two directly, or with the other states.

## How a place gets its company

The first of these that fits wins:

1. `data-raw/suppliers.csv`: Ahmedabad and Gandhinagar, pincode by pincode.
2. `data-raw/states/company_pincodes.csv`: exceptions inside a district, such as Kanpur city, Mulund or Jamshedpur.
3. `data-raw/states/company_districts.csv`: one company for each district, with its source. `*` means all the others.
4. The state's only company.

19,119 pincodes get one company and 357 get two. **District lists** mostly come from the companies' own sites, regulators or Wikipedia; the `source` column says which. Gujarat and Jammu and Kashmir are from general knowledge. **Which pincodes fall inside a city's boundary is our own matching**, and is the least certain part: Delhi, Mumbai, Kolkata, Greater Noida, Asansol, Jamshedpur and the franchise cities.

`prepare_places.py` stops if a district is missing, misspelt or listed twice, or if an exception matches no pincode.

## How the state estimate works

India publishes no single list of which plant supplies which state. `prepare_states.py` applies one rule everywhere:

1. A state uses its own plants first: state-owned, private, and its own solar and wind.
2. If they make more than it uses, the rest goes to its region's pool. Central plants, and solar and wind sold between states, go straight to that pool.
3. States that need more draw on their region's pool, in proportion to need.
4. What is left forms a national pool for any need that remains.

It covers April 2025 to March 2026, India's financial year.

How much of a state's solar and wind is its own, and how much is sold between states, is judged from one day's official lists (15 September 2026). So Rajasthan keeps 22% of its solar, for example.

**Checks.** Stations sent out about 1,764 billion units, and states used 1,692 billion. The other 15 billion in the national total of 1,707 is not assigned to a state in the official table. For Vindhyachal the model gives Maharashtra 24% and Gujarat 22%; official Western Region tables from 2016 list 30 to 36% and 18 to 27% for its units. For Kudankulam it gives Tamil Nadu 39%, Karnataka 12% and Kerala 14%, against firm shares of 46%, 22% and 13%. But it gives Telangana 31%, where the official table lists none. **So trust the fuel mix, and treat any single plant as a guess.**

Known weak points: private plants with contracts in other states are treated as local first. The Damodar Valley Corporation's use is split evenly between Jharkhand and West Bengal. Ladakh is counted with Jammu and Kashmir. The islands are assumed to use what they make.

## How the routes work

- Lines of 220 kV and above, and substations, are from OpenStreetMap. Lines ending within 1 km of a substation are taken to meet there. Holes up to 15 km are bridged and drawn dashed.
- The route is the cheapest path. Higher voltage is cheaper per kilometre. Those weights are our choice, in `COST`.
- Check: SUGEN's route to Ahmedabad leaves the 400 kV lines about 4 km from Pirana substation. Torrent Power's investor presentations say SUGEN's 400 kV line ends at Pirana.
- Real power spreads over every connected line. High-voltage direct current (HVDC) lines are left out.

## How the typical day works

Demand follows the state's own readings from 25 September to 31 December 2026, so there is no summer in it. Solar, wind and hydro follow India's average hourly pattern for 2026. Nuclear and biomass run flat. Coal, gas and bought power fill the rest. Where the sums give an unlikely result, the app says so under the chart.

## Files

| File | What it does |
|---|---|
| `src/main.ts` | Start here. Loads data, handles clicks, connects everything |
| `src/places.ts`, `src/search.ts` | Pincodes, nearest place, and the search box |
| `src/supply.ts`, `src/day.ts` | Where the power comes from, for the year and by the hour |
| `src/route.ts` | Finds the path from a place to each plant |
| `src/plants.ts`, `src/map.ts`, `src/panel.ts`, `src/dayPanel.ts` | Plants, the map, the side panel, the day chart |
| `src/flow.ts`, `src/sky.ts`, `src/theme.ts`, `src/style.css` | The moving sparks, the colours of each hour, light and dark, the look of the page |

The scripts need Python 3 only. Run them in this order after changing data:

| Script | Makes |
|---|---|
| `prepare_data.py` | Plants and boundaries |
| `prepare_places.py` | `places.json`, `areas.json`. Edit the CSV files above to correct a company |
| `prepare_supply.py`, then `prepare_states.py` | `supply.json` |
| `prepare_day.py` | `day.json` |
| `prepare_network.py` | `network.json`. Only needed when the grid files change |
| `condense_states.py` | The yearly tables in `data-raw/states`, from the raw reports |
| `condense_boundaries.py` | `data-raw/basemap.json`: the outline and state lines. The only script that needs extra packages |
| `condense_readings.py` | The small tables in `data-raw/day`, from the raw readings |

## Data and licences

- Plants, station output, demand and national readings: [Power Map of India](https://github.com/reclaimchennai/power-map-india) by Reclaim Chennai, 31 December 2026. It compiles CEA, National Power Portal, MERIT and Vidyut Pravah data (Government of India). Its own additions are CC BY 4.0.
- Boundaries (`basemap.json`): [India states](https://github.com/datameet/maps/tree/master/States) by the DataMeet India community, CC BY 4.0, simplified. We compared the outline with DataMeet's copy of the Survey of India boundary. It is simplified for the screen and not certified by the Survey of India.
- Transmission lines, substations and many plants: © OpenStreetMap contributors, [ODbL 1.0](https://www.openstreetmap.org/copyright). `data-raw/grid`, `plants_master.csv`, `network.json` and `plants.geojson` contain or are made from them, so keep them under ODbL.
- Pincodes: Department of Posts (GODL-India) and ISB India Data Portal (ODC-By 1.0), combined by [india-pincodes](https://github.com/ashutoshsinghai/india-pincodes) (CC BY 4.0). `post_offices_india.csv` is adapted from an ODC-By licensed database.
- What each station made (`station_year.csv`): CEA's daily generation reports, from the Power Map of India above, added up by `condense_states.py`.
- What each state used (`official_2025_26.csv`): energy supplied in 2025-26, from the [India Power Sector Outlook and Performance Compendium 2026-27](https://brics-dcoe.global/wp-content/themes/brics/assets/pdf/E%20India%20Power%20Sector%20Outlook%20&%20Performance%20Compendium.pdf), Annex II. We checked Delhi against the Ministry of Power's answers to Parliament, and it matches.
- Solar, wind, bio and small hydro by state (`official_2025_26.csv`): [Renewable Energy Statistics 2025-26](https://cdnbbsr.s3waas.gov.in/s3716e1b8c6cd17b771da77391355749f3/uploads/2026/09/202609231305042812.pdf), Ministry of New and Renewable Energy, Table 9.2.
- Torrent Power's purchases: [GERC order, Case 2585 of 2025](https://gercin.org/viewdocument/T3JkZXJzX2ZpbGVzXzU2NjFfMjctMDctMjAyNl81MDA4MjU4), Tables 4-4, 4-7 and 4-11. State companies: [Case 2584 of 2025](https://gercin.org/viewdocument/T3JkZXJzX2ZpbGVzXzU2NjBfMjctMDctMjAyNl80NDcyODQ5), Table 5-23.
- Suppliers in Ahmedabad and Gandhinagar: put together by hand from those orders, UGVCL's office names, and guides by [Sunfit](https://www.sunfitsolar.in/discom/torrent-power) and [Heaven Green](https://www.heavengreenenergy.com/solar/ahmedabad), which are not official. For other states see the `source` column in `company_districts.csv`.
- Typeface: [Anek Latin](https://github.com/EkType/Anek) by Ek Type, SIL Open Font License 1.1. The files and licence are in `src/fonts`.
- Ideas: [Headwatts](https://headwatts.rmcentush.com) and [Power](https://power.pras.fun). No code or data was taken from either.

## Copyright

© 2026 Subhash Kumar. The code is shared for viewing and learning. Please ask before reusing it. The data and font keep their own licences, listed above.

## Known limits

- A click uses the nearest pincode's centre, so it can pick the wrong side of a state border.
- The app names a company, but the plants shown outside Gujarat are still for the whole state. Two companies in one state show the same power mix.
- Large industries may buy from someone else, such as the Damodar Valley Corporation (DVC) in Jharkhand and West Bengal. Small licence areas, such as Thrissur city, are not shown.
- Companies change. Uttar Pradesh plans to privatise DVVNL and PuVVNL, and Telangana approved a third company in December 2025.
- A few post offices have a wrong position in the source, such as 131030 (Kundli), so a click near the wrong spot can name the wrong district.
- Wind farms outside Tamil Nadu are mostly missing from the plant layer, though their output is counted.
- 1,588 of 2,017 solar sizes on the map are estimates from panel area.
- Seven plants were 80 to 780 km out of place in the source and are corrected in `prepare_data.py`. "Adani Power Limited Raipur TPP" is still wrong, and there may be others.
- The sparks show direction and each plant's estimated share. They are not a live reading.
- Nothing updates by itself.

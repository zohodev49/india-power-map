# What to learn here

# Stage 1: the map

Read the code in this order. Each part has one idea and one thing to try.

## 1. Look at the data first: `scripts/prepare_data.py`

Open `data-raw/plants_master.csv` in Excel before reading the script. Real data has problems, and the script deals with each one openly:

- One state is spelt two ways.
- `0` MW means "not listed", not zero.
- Some wind farms also appear inside a larger wind belt, so adding everything counts them twice.

**Try:** filter the CSV to Gujarat and wind. What do you find, and what does it say about the map?

## 2. GeoJSON

`public/data/plants.geojson` is a list of features. Each has a `geometry` (where) and `properties` (what). Coordinates are **longitude, then latitude**, the reverse of Google Maps.

**Try:** swap the two in the script and run it. The check stops you. Why is that better than a wrong map?

## 3. Sources and layers: `src/map.ts`

A **source** is data. A **layer** draws a source. The land, borders, plants and white selection ring are four layers from three sources.

**Try:** move the `borders` layer after `plants`. What changes?

## 4. Expressions: `src/map.ts`

`['get', 'mw']` is not JavaScript maths. It is an instruction the graphics card runs for each circle.

The radius uses a square root because people compare **area**. Without it, a plant twice as big would look four times as big.

**Try:** remove `sqrt`, lower the scale to 0.01, and compare Vindhyachal with a small plant.

## 5. One state, one update: `src/main.ts`

All choices live in `filters`. Every click edits it, then calls `update()`, which redraws everything. Nothing can get out of step. React works on the same idea.

**Try:** add a "smallest size" filter: one field in `Filters`, one line in `isVisible`, one input in `index.html`.

## 6. Clicking a circle: `plantsAt` in `src/map.ts`

Circles are pixels, not page elements, so MapLibre has to be asked what is under the pointer. The 4-pixel box makes tiny dots easier to hit.

**Try:** set `r` to 0 and click a small solar plant.

## Check yourself

1. Why is the mapped solar total lower than the official one?
2. Why are planned plants never added to the "running" total?
3. Which file would you change to add a new fuel colour?

# Stage 2: from a pincode to a supplier

## 7. Joining two tables: `scripts/prepare_places.py`

`post_offices_india.csv` knows where each pincode is. `suppliers.csv` knows who supplies it. The pincode links them, like a lookup field in a database. If `suppliers.csv` has a pincode that India Post does not, the script stops and names it.

**Try:** change one pincode in `suppliers.csv` to 999999 and run the script.

## 8. Checking your own table

The Ahmedabad table is partly judgement, so it needs a test. Add up `area_sqkm` for the rows that are surely Torrent Power: 301 sq km. With the unsure ones it is 952. Torrent's filings give the licence area as about 356 sq km, inside that range. That number was not used to build the table.

**Try:** do that sum yourself in Excel. Then mark five rural pincodes as Torrent Power and see what happens to it.

## 9. Saying "I don't know"

A supplier follows its licence area, which cuts across pincodes. So a place can hold a second possible supplier in `other`, and the panel shows both. A confident wrong answer is worse than an honest "either".

**Try:** look at your own bill. If your pincode is wrong or unsure, fix its row in `suppliers.csv` and run the script. You will have improved the data.

## 10. Median, not average

A few post offices have wrong positions. The average moves towards a bad point. The median ignores it. Another dataset placed Koba's centre 31 km away.

**Try:** change `median` to `mean` in the script and compare a few places.

## 11. Search and ranking: `src/places.ts`

An exact name comes first, then names that start with your text, then names where a later word does.

**Try:** search "vad". Then make the search forgive one spelling mistake, so "Bopall" still finds Bopal.

## 12. The address is state too: `src/main.ts`

Picking a place only changes the address to `#380015`. A listener reads the address and draws the place. So links, bookmarks and the Back button all work with no extra code.

**Try:** open two places, then press Back.

## Check yourself

1. Why does the script compare the two sets of pincodes before joining?
2. Why is `suppliers.csv` kept separate from `post_offices_india.csv`?
3. Why doesn't the app list the plants nearest to your pincode as your supply?

# Stage 3: from a supplier to its plants

## 13. Contracts, not distance: `data-raw/torrent_purchases.csv`

The nearest plant is not always your plant. What links a supplier to a plant is a purchase, so this stage starts from the regulator's list of what Torrent Power bought.

**Try:** open the order linked in the README and find Table 4-11. Check three rows against the CSV.

## 14. Totals catch typing mistakes: `scripts/prepare_supply.py`

The rows were copied by hand, so the script adds them up and compares four sums with totals printed in the order.

**Try:** change SUGEN's 2923.78 to 2932.78 and run it. Then swap the figures of two wind farms. Why is only the first mistake caught?

## 15. Five kinds of source

A row is a `plant`, a `group` (fuel known), a `trader` (seller known), the `exchange` (nothing known), or `other`. Only plants get a line. Forcing the rest onto the map would be inventing data.

**Try:** the exchange is the biggest single source. Find a published fuel mix for it, and decide how you would show an estimate without mixing it up with recorded figures.

## 16. The same data, two views: `src/supply.ts`

`parts()` adds the rows up for the bars. `namedPlants()` picks rows for the list and the lines. Neither knows about the page or the map, so both are easy to test.

**Try:** in the browser console, add up the shares in `data/supply.json`. How close to 1 do you get, and why not exactly?

## 17. Showing doubt on a map: `showSupply` in `src/map.ts`

A filled dot is a known plant. A hollow dot is an approximate place. Dashes mark a guess. Thickness shows the share. The other plants fade so the eye goes to the right ones.

**Try:** Torrent Saurya Urja 2 has sites in Surendranagar and Patan. How would you draw it without claiming how the power splits between them?

## Check yourself

1. Why are these shares for Ahmedabad and Surat together?
2. Pras's site shows a different share for SUGEN. Give two honest reasons that could happen.
3. Why does the Sabarmati line look so short, and is that a problem?
4. UGVCL's figures are a plan and Torrent Power's are a record. What can you not conclude by comparing them?

# Stage 4: along the real lines

## 18. Lines become a graph: `scripts/prepare_network.py`

A map line is only a drawing. To route over it you need a **graph**: points, and links between them. Two lines connect if they share a point, so the script cuts every line at its shared points.

**Try:** run the script and read what it prints. Joined only by shared points, there are 6,411 separate networks. Why so many, when India has one grid?

## 19. Assumptions, written down

Lines stop at a substation's fence, so the script joins those ending within 1 km of its centre. It then bridges remaining holes, shortest first, up to 15 km. Both are guesses, so both are constants at the top of the file, and bridges are drawn dashed.

**Try:** set `GAP_KM` to 5, run it, and see what changes. Put it back afterwards.

## 20. Union-find: the `Groups` class

"Are these two points already connected?" is asked thousands of times. Union-find answers almost instantly by giving each group one leader.

**Try:** write the slow version, which walks the graph for every question, and time it on 1,000 lines.

## 21. Dijkstra's shortest path: `spread` in `src/route.ts`

Start at your place. Always continue from the cheapest point reached so far. When it finishes, you have the best path to **every** plant, not just one. That is why it starts from the place and not from each plant.

**Try:** set all four `COST` values to 1 and run the script. Which routes leave the big lines, and is that realistic?

## 22. Ship only what is needed

The raw grid files are 14 MB. The browser gets 3 MB, or under 1 MB compressed. Three choices do that: leave out lines under 220 kV, merge pieces that simply follow each other, and drop points that barely bend a line.

**Try:** change the limit in `simplify` from 0.008 to 0.05. How small is the file, and how bad do the lines look?

## 23. Test against something you did not use

Torrent Power says SUGEN's 400 kV line ends at Pirana. The router was never told that, yet its route leaves the 400 kV lines about 4 km from there. One good independent check is worth many repeated runs.

**Try:** find another plant whose line you can look up, and check its route.

## Check yourself

1. Why is "shortest path" not how electricity really flows?
2. Each route is longer than the straight line, often by 20 to 80%. Name two reasons.
3. Why did wrong plant positions matter more here than in stage 1?

# Stage 5: a typical day

## 24. Readings lie: `gujarat_shape` in `scripts/prepare_day.py`

Open `data-raw/day/gujarat_demand.csv` and look at 17 November. The feed says 25,160 from 10:45 am into the next morning. That is a stuck value, not steady demand. Other rows say 0, as if all Gujarat had switched off.

**Try:** stop dropping the faulty rows, and use `mean` instead of `median`. How much does each hour move?

## 25. Shape and size are separate

We know how much solar Torrent Power bought in a year, but not when. We know when India's solar runs, but not Torrent's. So the script takes the **size** from one and the **shape** from the other. A shape is 24 numbers that average 1.

**Try:** Gujarat is in the west, so its sun sets later than India's average. How would you correct for that?

## 26. An average of averages: `scripts/condense_readings.py`

Some days were read far more often than others. Averaging every reading at once would let those days dominate. So the script averages each day first, and then the days.

**Try:** think of a survey where the same mistake would change the answer.

## 27. Let a model fail in public

For UGVCL the sums say coal drops to 39% of normal at 1 pm. That is not believable, and it is useful: it means the plan has more midday sun than the state can use directly. The app prints that instead of hiding it.

**Try:** add a rule that coal never falls below 80%. Something else must then give. What, and how would you show it?

## 28. One small function keeps the rest simple: `atHour` in `src/day.ts`

`atHour` returns the same kind of list as before, with shares for one hour. The bars, the plant list, the routes and the map needed no idea that time exists.

**Try:** write `atMonth` the same way. Which data would you need?

## Check yourself

1. Why must every hour's shares add up to 100%, and every source's 24 hours to its yearly figure?
2. Which would improve Torrent's day more: better solar data, or the city's own demand?
3. Which numbers in this app are measured, which are planned and which are estimated? Is that clear on screen?

# Stage 6: all India

## 29. When there is no list: `scripts/prepare_states.py`

Gujarat's figures were copied from official orders. Doing that for 36 states would take weeks. So this stage uses a **model**: a rule applied the same way everywhere. Each state uses its own plants first. Any extra goes to its region's pool. States that need more draw on that pool, then on a national one.

**Try:** find the four steps of the rule in the function `model`. Which one would you argue with?

## 30. Books must balance

Two sources that know nothing of each other agree: power stations sent out about 1,764 billion units, and states used 1,692. That is 4% apart. If they had differed by 20%, the model would have been worthless before it started.

**Try:** set every value in `LEAVES` to 1 and run the script. What happens to the amount left over?

## 31. Know what your model is bad at

An official table lists these firm shares of Kudankulam: Tamil Nadu 46%, Karnataka 22%, Kerala 13%, and none for Telangana. The model says 39%, 12%, 14%, and 31% for Telangana. So Kerala is right, two states are roughly right, and one is wrong. That is why the app says a single plant may be wrong.

**Try:** the model shares by need. Real contracts are decades old. Add an optional CSV of known shares that overrides the pool for those plants.

## 32. Two files, one search box: `src/places.ts`

19,476 pincodes load at once. The 146,000 smaller post office names are 2 MB, so they load only when you click the search box.

**Try:** open the Network tab in your browser's developer tools and watch when `areas.json` arrives.

## 33. A click is just another address: `src/main.ts`

Clicking the map sets the address to `#23.0210,72.5714`. The code that already read `#380015` now reads this too, so links and the Back button work for any spot.

**Try:** click near a state border. The app uses the nearest pincode's centre, so it can pick the wrong side. How would you fix that with `states.geojson`?

## 34. Rules first, exceptions second: `scripts/prepare_places.py`

19,476 pincodes need a company. Typing them all would take weeks and hide mistakes. Instead one table covers 746 districts, and a second holds only 35 lines of exceptions, such as Kanpur city. The first match wins, so the special case is always tried before the general one.

**Try:** find your own district in `company_districts.csv`. Then add an exception for one pincode in `company_pincodes.csv` and run the script.

## 35. Make bad data stop the program

`company_by_district` uses `assert` to stop if a district is missing, misspelt or listed twice. A crash today is better than a wrong name nobody notices.

**Try:** misspell one district in the CSV and run the script. Read the message.

## 36. Ask the neighbours

A pincode whose six nearest neighbours all have a different company is suspicious. That test found Dhampur filed under Aligarh, when it is in Bijnor, about 160 km away. Four such mistakes are corrected in `DISTRICT_FIX`.

**Try:** a real border also makes neighbours disagree. How would you tell a border from a mistake?

## Check yourself

1. Why is a rule applied everywhere easier to trust than 36 special cases?
2. A state makes more than it uses. Where does the rest go in the model, and in real life?
3. Which is more dangerous: a model that is wrong, or one that doesn't say when?

# Stage 7: make it move

## 37. The still and the moving are separate: `src/flow.ts`

MapLibre draws the lines, which rarely change. A see-through canvas on top draws only the sparks, about 60 times a second. Redrawing the whole map for every spark would be far slower.

**Try:** change `0.075` in `draw`. That is the speed, in pixels per millisecond. Why is it in pixels and not kilometres?

## 38. Motion should say something

A spark always runs from the plant to the place, because that is the claim the app makes. Bigger suppliers get more sparks. At night the solar lines go quiet. The lamp comes on only when the lines arrive. If a movement tells you nothing, leave it out.

**Try:** make every plant send the same number of sparks (`show` in `flow.ts`). What did you lose?

## 39. A colour for every hour: `src/sky.ts`

The file lists the sky at eight times of day. `skyAt` mixes the two nearest. The map and the page both take their colours from that one answer, so they can't disagree.

**Try:** make a monsoon sky. Which numbers need to change, and which must not?

## 40. Test colours, don't guess

About 1 man in 12 sees red and green differently. The first set of brighter fuel colours looked good, but hydro and nuclear were almost the same to some of them. A small script tried thousands of sets and scored each pair, on the night, dawn and noon map.

**Try:** in Chrome's developer tools, open Rendering and choose "Emulate vision deficiencies".

## 41. Let people turn it off

Moving pictures make some people ill. If the computer is set to reduce motion, the sparks and slides stop and the lines simply appear. Nothing you can read depends on the movement.

**Try:** turn on "Reduce motion" in your system settings and reload.

## 42. Two themes, one set of names: `src/theme.ts`

The styles never say "dark blue". They say `var(--sea)` or `var(--coal)`, and each theme fills in those names. The map and the canvas can't read those names, so they ask `fuelHex` instead. The light theme needs its own fuel colours: yellow glows at night and vanishes on white.

**Try:** add a third theme. How few places do you need to change?

## 43. Fewer things to go wrong

The typeface first came from an npm package. The page broke until `npm install` was run again. Now the font files are in `src/fonts`, with their licence. A dependency saves work, but it is also one more thing that can be missing.

**Try:** list what is in `package.json`. Which of those could you copy in, and which would be a bad idea to?

## 44. Know where every number comes from

The first state totals came from someone's collection that stated no licence. Before going public, they were replaced with government reports and an openly licensed copy of CEA's data. Two different routes gave nearly the same answer: Uttar Pradesh is 73% coal in one and 72% in the other. That is also a good test of the model.

**Try:** add up the solar column in `official_2025_26.csv`. The report's own total is 174,756.51.

## 45. Look at the lines too: `scripts/condense_boundaries.py`

India's outline was right from the start, but the thin state lines came from an older file. They followed the Line of Control and had no border between Jammu and Kashmir and Ladakh. Checking the outline alone would have missed it. Drawing both layers in different colours showed it at once.

The script keeps only lines shared by two states. It simplifies all states together, so neighbours still share one line and no gaps open up.

**Try:** search `states.geojson` for "Ladakh". Which two borders does it have?

## Check yourself

1. Why does the opening page use the same estimates as the rest, and not random sparks?
2. What would break if the sparks were drawn by MapLibre?
3. The number of sparks follows an estimate. Where does the app say so?

## Next: your turn

1. Correct your own pincode in `suppliers.csv`.
2. Add known plant shares for one state (lesson 31).
3. Check one city's pincodes in `company_pincodes.csv` against real bills.
4. Put the site online with GitHub Pages. Keep the credits and licences in the README.

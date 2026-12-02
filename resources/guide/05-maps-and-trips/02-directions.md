# Directions

**Where to find it:** Menu > **Maps** > search for a place or click the map > **Directions** on its card.

**Directions**, the first button on a place's card, finds the way there. The panel changes to **Directions**, with the place as the destination. Choose where to start in the **Start** box, or press **Start here** on another place's card to make that place the start. Either end can be typed, or clicked on the map. Swap them with the arrows between the two boxes. The arrow at the top left of the panel closes **Directions** and goes back.

Choose **Walk**, **Drive**, **Cycle** or **Metro** in the buttons at the top of the panel. The way is drawn on the map, and the panel shows how long it takes and how far it is, with the steps listed below. Press a step to see it on the map.

Times by walking, driving and cycling are worked out with Valhalla on OpenStreetMap. This panel does not do buses or trains other than the metro. For those, plan the day in a trip (Menu > **Trips**), where **Transit**, beside the way between two stops, opens it in Amap or Google Maps.

## By metro

**Metro** finds the way by the city's metro. It walks you to a station's nearest entrance, then lists each ride: the line in its colour, which way it goes ("towards …"), where you get on and off, and how many stops. Each change and the exit to leave by are listed too. Under the time it says how many changes there are, and when walking would be quicker. The rides are drawn on the map along the track, in their lines' colours with the line's number on them, and the walks are dashed. The map marks where to get on, where to change and where to get off, and the entrance and exit numbers. The metro's own lines fade while a route is shown. Press a ride or a walk in the list to see it alone on the map, and press it again to see the whole route.

An assistant connected over [MCP](/guide/settings/ai-clients) can find the same way with `get-metro-route`, and keep it on a trip.

The metro comes from OpenStreetMap. The first time anyone in the app asks about a city, its metro is fetched, which can take up to a minute. The panel says so while it waits. After that it's kept, and fetched again once a month. Times are estimates from the distances between stations, a wait for each train and a walk at each change. They aren't timetables, and fares aren't shown.

## The metro on the map

Press **Metro** beside **Map**, **Light**, **Dark** and **Satellite** at the top right of the map to show the city's metro. The lines are drawn in their own colours, with their numbers along them. Each line has its own dot at each station, on its track. Where lines meet, their dots are bigger and joined by a dashed line: the walk between their platforms. Closer in, the stations' names show at the station itself, in English and in the city's own writing. Closer still, each exit shows its number. Click a station to open it like any place, for example to get **Directions** to it. Press **Metro** again to hide it. The choice is kept in this browser, and a trip's map has the same button.

## Kilometres or miles

Press the distance under a route's time to switch between kilometres and miles. Your choice is kept in this browser, and trips follow it too. The words of each turn come from the map service as they are.

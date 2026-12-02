# Plan a trip

**Where to find it:** Menu > **Trips** > **New trip**, or open a trip from the list. The plan is in the panel on the left of the map (on a phone, the panel at the bottom, which you pull up or down). In a project, switch to the project at the top of the menu first.

A trip is a plan for travel, day by day: the flight in and the flight home, the hotels, and each day's stops in the order you will see them, with the way between them worked out.

![A trip's day, its stops in order with the way between them](/images/guide/trips.png)

## Start one

Press **New trip** at the top of the Trips list. The trip opens with its name at the top of the panel: click the name to change it. Beside it a small word says whether it is saved. Under the name are the dates, the number of days and the trip's total cost, then three buttons: the flights, the hotels and **Trip**. Press **Trip** to give it its **First day** and its **Currency**, such as ¥, $ or THB. Change the first day later, and the hotels and flights move with it.

## Flights and hotels

- **Add flights**: this is the first of the three buttons under the trip's name, with a plane on it. Once flights are set, it reads like "in 3 Dec 14:05" instead. It opens **Flights**, with the flight in (**Arriving**) and the flight home (**Flying home**), each with its airport and time. The first day starts after the transfer from the airport.
- **Add a hotel**: the second button, with a bed on it. It shows the hotel's name once there is one. It opens **Hotels**: type in **Find your hotel** (later **Add another hotel**), then set its **Check in**, **Check out** and what it costs. Its nights are counted for you.
- **Days start and end at the hotel**: the tick box at the foot of **Hotels**. Each day's way begins and ends at the hotel booked for that night.
- A place's card on the map also has **Hotel** and **Airport** buttons, to make that place a hotel or an airport. Only people who can edit the trip see them.

## A day

Choose a day from the row of day buttons at the top of the panel: **All days**, then **Day 1**, **Day 2** and so on. **+ Day** at the end of the row adds a day. Under a day's stops, **Earlier** and **Later** move the whole day one place along the trip. Its stops and ways go with it, and it takes the date of where it lands. **Remove Day** takes the day away, and its stops join the day before. For the day you chose, add places in the box at the foot of the panel (**Add a place to Day 1**), by clicking the map, or from your saved places: type a saved place's name in that box and it is offered. Each stop shows how long is spent there and what it costs, such as "60 min". Press that line, or the pencil that appears beside it when you point at the stop, to change how long, what it costs and its note, such as "Tickets at gate 2, closes early on Sundays", or to **Remove** the stop. Drag a stop by the grip at its right edge to put it in another order.

Above the stops, in the same panel:

- **Getting about** is the three small buttons at the right of the day's heading: walking, driving or cycling for the day. Point at one to see its name.
- **Quickest order** reorders the day's stops for the shortest way round. It is a button above the stops, and is greyed until the day has two stops.
- **Opening hours** looks up the hours of the stops not yet checked, from Google, to see which are open when you get there. It is the button next to **Quickest order**, with the number still to check in brackets. When all are checked it reads **Hours checked**.
- **Add a rest** puts a break into the day: **Here**, where you are, or **At the hotel**. The two buttons are under the box for adding a place.
- Each stop shows when you arrive and leave, from the day's start time and the way between. The day's start time is under the day's heading, after **from**.

In a project where you are a viewer, you see the plan but these buttons are not shown.

## The way between two stops

It is worked out for you, and shown between two stops as a line such as "12 min walk". At the right of that line are two small buttons. To say how you will really go, such as "Line 2 to Lujiazui, exit 6", press the pencil and give its minutes, its fare and a note. The line then shows **yours**, and the same pencil changes or clears it. **Transit** opens a short menu. **Metro route** in it shows the way by metro: the walk to a station, each ride, the changes and the exit. If you can edit the trip, **Use for this leg** puts that route in as the leg, as Metro with its minutes and the route as its note. On the trip's map, a leg by Metro is drawn along its metro route, with the lines' numbers on it, instead of the day's walk or drive.

Press the words of a leg, such as "12 min walk", to see that leg alone on the map. The rest of the day fades. Press it again, or pick another day, to see the whole day. The menu can also open the way in Amap or Google Maps.

## The whole trip

**All days**, the first of the day buttons at the top of the panel, shows every day on the map in a colour of its own, and lists them. The trip's total cost is at the top of the panel, on the right of the line with the dates: stops, rides and hotels together.

**A budget:** under **Trip > Budget**, type what the whole trip may cost, in its currency. The total then reads, for example, "¥20,000 of ¥25,000", with a thin bar under it and how much is left. Once the costs go past the budget, the bar turns red and says how much over it is. Empty the box to take the budget away.

## Add it to a calendar

**Where to find it:** Menu > **Trips** > open a trip > **Trip** (the third button under the trip's name) > **Add to a calendar (.ics)**.

It downloads one calendar file, the kind Google Calendar, Apple Calendar and Outlook import. It holds each stop at the times the plan works out, the flight in, the flight home and each hotel from check-in to check-out. Rests are left out. Times are the plan's local times with no time zone, so a calendar shows them as written. The file does not follow later changes to the trip: download it again after a change.

:::callout 💡
In a note, type **/trip** to show a whole trip or one day of it. A table or a note can read a trip's costs: `trip("Kyoto").day(2).cost`, `trip("Kyoto").total_cost`.
:::

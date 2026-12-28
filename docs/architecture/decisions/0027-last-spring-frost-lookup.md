# ADR-0027: Last spring frost lookup

- Status: Accepted
- Date: 2026-12-28

## Context

[Automatic planning](0025-recommendation-evidence.md#automatic-planning) counts sowing and planting
dates from the garden's last spring frost. Many gardeners do not know that date. Hortinis has no
backend, works offline and sends nothing about the garden anywhere, so any lookup is an exception
that must stay small, visible and optional.

## Decision

- **What is stored.** The garden keeps one answer: a day and a month, or "No spring frost here",
  with its origin (`gardener` or `open-meteo`). The gardener can enter it by hand, correct it or
  clear it at any time. Hortinis works without it: planning then uses the catalog calendar alone.
- **Provider.** [Open-Meteo](https://open-meteo.com/): its geocoding service finds a town, and its
  historical weather service (ERA5) gives the daily minimum temperatures of 1991 to 2020.
- **On request only.** Nothing is sent before the gardener taps Search or chooses a town, and the
  screen first says what is sent. There is no automatic lookup, no location permission and no live
  weather.
- **What is sent.** First the town name with the number of results and the language wanted. Then the
  chosen town's position rounded to 0.1°, about 10 km, with the dates and the measure asked for. As
  with any request, the provider also sees the device's IP address.
- **What is kept.** Only the date, or that there is none, and its origin. The town, its position and
  the temperatures are never stored or logged, and nothing is saved before the gardener accepts the
  result.
- **How the date is found.** For each year, the last day before 1 July with a minimum at or below
  0 °C, then the average day of the years that have one. With fewer than 15 such years out of 30,
  the place has no spring frost. Places in the southern hemisphere are not supported.
- **An average, not a safe date.** In some years it freezes later. Every screen that shows the date
  says so.
- **Credits.** The lookup credits Open-Meteo (CC BY 4.0), Copernicus/ERA5 for the weather data and
  GeoNames for the towns.

## Limits

- Open-Meteo's free service is for non-commercial use only. A commercial release needs a paid plan or
  another provider first.
- Its logs may keep the coordinates of requests for up to 90 days. Rounding keeps them from pointing
  at the garden.
- ERA5 describes an area, not a garden: a valley floor or a town centre can differ. For
  Bordeaux-Mérignac the provider gave 11 March, against 6 March from the weather station.
- The lookup needs a connection. Offline, or when the provider does not answer, the gardener enters
  the date by hand and the stored one does not change.

## Alternatives considered

- **Manual entry only** sends nothing, but leaves gardeners who do not know the date without
  frost-relative dates. It stays available beside the lookup.
- **`hortinis-climate`**, a data set of our own read on the device, would send nothing. Its accepted
  direction is such a lookup, but it has no data yet. It can replace the provider later without
  changing what is stored, except for one more origin.
- **Asking the device for its location** is more precise than planning needs and reveals more than a
  town name.

## Consequences

- `AGENTS.md` names this lookup as the one exception to its privacy rules.
- One service holds every call to the provider, so replacing it touches one place. No test calls it.
- A corrected date changes no filled-in value by itself: the season draft names the crops that used
  the old one and offers to fill in again.

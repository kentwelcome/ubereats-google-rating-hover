# Uber Eats Google Rating Hover Extension

Chrome extension that adds Google Maps rating info when hovering Uber Eats store listing cards.

## Features

- Runs on `https://www.ubereats.com/*`
- Detects store cards in dynamic/infinite-scroll pages
- On hover, fetches and displays:
  - Google rating (`★4.3` format)
  - Review count (`(1,245 reviews)` format)
  - Optional `Open in Google Maps` link
- Caches successful lookups in memory for 24 hours per browser session

## Setup

1. Open Chrome and go to `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this folder:
   - `/Users/kent/GitHub/ubereats-google-review-ext`
5. Open extension details and click **Extension options**
6. Paste your Google Places API key and click **Save**

## Google Cloud Requirements

Enable Places API (New) and allow requests to:

- `https://places.googleapis.com/v1/places:searchText`

You can restrict API key usage in Google Cloud Console.

## How it works

- Content script extracts store name + nearby hint text from each Uber Eats listing card.
- On hover, it sends `GET_PLACE_RATING` to the background service worker.
- Background queries Places Text Search, ranks top candidates, and returns best match.

## Message Contract

Request:

```json
{
  "type": "GET_PLACE_RATING",
  "payload": {
    "storeName": "string",
    "areaHint": "string (optional)"
  }
}
```

Success response:

```json
{
  "ok": true,
  "data": {
    "rating": 4.3,
    "userRatingCount": 1245,
    "placeId": "...",
    "mapsUrl": "https://www.google.com/maps/place/?q=place_id:..."
  }
}
```

Error response:

```json
{
  "ok": false,
  "error": "NO_KEY | NO_MATCH | API_ERROR | RATE_LIMITED"
}
```

## Known limitations (v1)

- Targets listing cards only, not restaurant detail pages.
- Card selectors rely on Uber Eats DOM patterns that may change.
- Cache is in-memory only (resets when extension service worker unloads/reloads).

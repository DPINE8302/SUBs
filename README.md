# Subway Builder

An interactive map for drawing subway tracks, placing stations and testing passenger journeys.

## Run locally

Use Node.js 22 or later. Run `npm ci`, then `npm run dev`. Run `npm run build` for a static site in `dist/`.

The default map uses OpenStreetMap tiles and requires internet. No Gemini or Mapbox key is needed to start; map settings accept your own optional custom map style. The simulator runs in a bundled browser worker.

## GitHub Pages

Set the repository’s Pages source to **GitHub Actions**. The included workflow builds and uploads only `dist/`.

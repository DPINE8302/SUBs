# Subway Builder 2.0

A Svelte subway-building simulator. Explore the included Bangkok demo network, build tracks and stations, and run the passenger and train simulation.

## Local development

Use Node.js 22 or later. From the repository root run `npm ci`, then `npm run dev`.
Run `npm run check` to type-check the application.

## Static deployment

Run `npm run build` to generate the site in `app/build/`. For a project subdirectory, set `BASE_PATH` before building (the Pages workflow sets `/SUBs-2.0`). The older tracked `dist/` is not used by this build.

Set the repository’s Pages source to **GitHub Actions** and run the included workflow. The site does not require an API key to begin, but OpenStreetMap tiles still require internet; an optional Mapbox token can be configured in Map Settings.

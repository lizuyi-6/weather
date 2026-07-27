# Synthetic Spatial Demo Data

These files are deliberately small, hand-authored fixtures for developing a future spatial data Provider interface.

## Honesty and safety

- Every dataset declares `source.mode` as `synthetic`.
- The coordinates, objects, measurements, weather values, and airspace volume are invented. They do not describe a real city, sensor network, weather event, or regulated airspace.
- The timestamps are fixed example values. They are not evidence of a live feed or a recent observation.
- Accuracy values are `null` where no measured accuracy exists. Spatial resolution or sample spacing must not be interpreted as accuracy.
- `license.id` is `NOASSERTION`: no external source is claimed, but these fixtures do not grant redistribution rights beyond the repository's own policy.
- Do not use these files for navigation, dispatch, public safety, weather decisions, compliance, or operational planning.

## Files

| File | Provider-oriented role | Payload size |
| --- | --- | --- |
| `city-model-manifest.example.json` | Inline procedural city-model manifest | Two invented building footprints |
| `telemetry.example.json` | Point telemetry snapshot | Two invented entities |
| `weather-field.example.json` | Regular-grid environmental field | Four invented samples |
| `airspace.example.geojson` | GeoJSON airspace-volume layer | One invented polygon |

## Shared metadata contract

Each machine-readable file includes these explicit fields:

- `source.mode`: always `synthetic`, with no upstream feed.
- `license`: machine-readable license status and a plain-language statement.
- `crs`: coordinate reference, axis order, and height reference. Geometry uses longitude then latitude in `OGC:CRS84`.
- `generatedAt`: when the fixed example payload claims to have been generated.
- `observedAt`: the synthetic sample time, or `null` when the dataset is a static definition rather than an observation.
- `freshness`: states that the fixture is static and non-live; it makes no freshness guarantee.
- `accuracy`: contains no invented precision claim.
- `bounds`: west, south, east, north, and optional height range with explicit units.
- `units`: canonical units for coordinates, heights, and measured or modeled values.

The numeric extent near longitude `0` and latitude `0` is only an arbitrary coordinate fixture. No real-world place or feature at those coordinates is asserted. In the GeoJSON file, the top-level metadata fields are GeoJSON foreign members; the `FeatureCollection`, feature, geometry, coordinates, and `bbox` remain standard GeoJSON structures.

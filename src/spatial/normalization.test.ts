import { describe, expect, it } from 'vitest'
import {
  normalizeCityModelDataset,
  normalizeGisLayerDataset,
  normalizeSpatialBounds,
  normalizeTelemetryDataset,
  normalizeWeatherFieldDataset,
  SpatialValidationError,
} from './normalization'
import type { SourceMode, SpatialValidationErrorCode } from './index'

const NORMALIZATION_TIME = '2026-07-26T10:05:00Z'

const geographicCoordinateReferenceSystem = {
  authority: 'EPSG',
  code: 4326,
  axisOrder: 'longitude-latitude',
  unit: 'degrees',
}

const geographicBounds = {
  kind: 'geographic',
  coordinateReferenceSystem: geographicCoordinateReferenceSystem,
  west: 116.0,
  south: 39.5,
  east: 117.0,
  north: 40.5,
  crossesAntimeridian: false,
}

function createSourceMetadata(mode: SourceMode = 'snapshot') {
  return {
    sourceId: 'city-data-source-1',
    providerName: 'Example Municipal Data Office',
    mode,
    freshness: {
      status: 'fresh',
      observedAt: '2026-07-26T10:00:00Z',
      retrievedAt: '2026-07-26T10:01:00Z',
      expiresAt: '2026-07-26T11:00:00Z',
    },
    license: {
      identifier: 'ODC-BY-1.0',
      name: 'Open Data Commons Attribution License',
      attribution: 'Example Municipal Data Office',
      redistribution: 'permitted',
      url: 'https://example.test/license',
    },
    accuracy: {
      horizontalMeters: 2,
      verticalMeters: 3,
      assessment: 'provider-documented',
      description: 'Published survey accuracy.',
    },
  }
}

function createCityModelPayload() {
  return {
    kind: 'city-model',
    cityId: 'example-city',
    displayName: 'Example City',
    bounds: structuredClone(geographicBounds),
    tiles: {
      format: '3d-tiles',
      specificationVersion: '1.1',
      tilesetUri: 'https://example.test/city/tileset.json',
      geometricErrorMeters: 1.5,
      coordinateReferenceSystem: {
        authority: 'EPSG',
        code: 4978,
        axisOrder: 'x-y-z',
        unit: 'meters',
      },
      upAxis: 'Z',
    },
    source: createSourceMetadata('synthetic'),
  }
}

function createGisLayerPayload() {
  return {
    kind: 'gis-layer',
    layerId: 'roads',
    displayName: 'Road Centerlines',
    bounds: structuredClone(geographicBounds),
    coordinateReferenceSystem: structuredClone(geographicCoordinateReferenceSystem),
    geoJson: {
      format: 'geojson',
      specification: 'RFC7946',
      featureCollection: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            id: 'road-1',
            geometry: {
              type: 'LineString',
              coordinates: [
                [116.2, 39.8],
                [116.4, 40.0],
              ],
            },
            properties: {
              classification: 'primary',
            },
          },
        ],
      },
    },
    source: createSourceMetadata(),
  }
}

function createTelemetryPayload() {
  return {
    kind: 'telemetry',
    streamId: 'traffic-sensors',
    bounds: structuredClone(geographicBounds),
    coordinateReferenceSystem: structuredClone(geographicCoordinateReferenceSystem),
    telemetry: {
      format: 'telemetry',
      schemaVersion: '1.0.0',
      fields: [
        {
          fieldName: 'vehicleCount',
          displayName: 'Vehicle Count',
          dataType: 'number',
          unit: 'vehicles',
          description: 'Vehicles observed in the sample interval.',
        },
      ],
      samples: [
        {
          sampleId: 'sample-1',
          sensorId: 'sensor-1',
          observedAt: '2026-07-26T09:59:00Z',
          position: [116.4, 39.9],
          values: {
            vehicleCount: 24,
          },
        },
      ],
    },
    source: createSourceMetadata('live'),
  }
}

function createWeatherFieldPayload() {
  return {
    kind: 'weather-field',
    fieldId: 'city-temperature-grid',
    validAt: '2026-07-26T10:00:00Z',
    bounds: structuredClone(geographicBounds),
    coordinateReferenceSystem: structuredClone(geographicCoordinateReferenceSystem),
    grid: {
      format: 'weather-grid',
      rows: 2,
      columns: 2,
      origin: [116.2, 39.8],
      columnStep: 0.2,
      rowStep: 0.2,
      horizontalResolutionMeters: 15_000,
      temporalResolutionSeconds: 3_600,
      fieldSemantics: 'grid-cell-average',
      supportsMicroScaleRealtime: false,
      variables: [
        {
          fieldName: 'temperature',
          displayName: 'Air Temperature',
          unit: 'degC',
          uncertainty: 1.5,
        },
      ],
    },
    values: {
      temperature: [25.1, 25.3, 24.9, null],
    },
    source: createSourceMetadata('live'),
  }
}

function expectValidationFailure(
  action: () => unknown,
  code: SpatialValidationErrorCode,
  path: string,
): void {
  let capturedError: unknown

  try {
    action()
  } catch (error) {
    capturedError = error
  }

  expect(capturedError).toBeInstanceOf(SpatialValidationError)
  expect(capturedError).toMatchObject({ code, path })
}

describe('spatial provider payload normalization', () => {
  it('preserves an explicit synthetic source marker on a valid 3D Tiles city model', () => {
    const normalizedCityModel = normalizeCityModelDataset(
      createCityModelPayload(),
      { now: NORMALIZATION_TIME },
    )

    expect(normalizedCityModel.source.mode).toBe('synthetic')
    expect(normalizedCityModel.tiles).toMatchObject({
      format: '3d-tiles',
      specificationVersion: '1.1',
      geometricErrorMeters: 1.5,
    })
  })

  it('rejects a source whose expiration time has already passed', () => {
    const payload = createCityModelPayload()
    payload.source.freshness.expiresAt = '2026-07-26T10:04:59Z'

    expectValidationFailure(
      () => normalizeCityModelDataset(payload, { now: NORMALIZATION_TIME }),
      'SOURCE_NOT_FRESH',
      'cityModel.source.freshness.expiresAt',
    )
  })

  it('rejects a payload with no source metadata', () => {
    const payload = createCityModelPayload()
    Reflect.deleteProperty(payload, 'source')

    expectValidationFailure(
      () => normalizeCityModelDataset(payload, { now: NORMALIZATION_TIME }),
      'MISSING_REQUIRED',
      'cityModel.source',
    )
  })

  it('rejects a source with no license metadata', () => {
    const payload = createCityModelPayload()
    Reflect.deleteProperty(payload.source, 'license')

    expectValidationFailure(
      () => normalizeCityModelDataset(payload, { now: NORMALIZATION_TIME }),
      'MISSING_REQUIRED',
      'cityModel.source.license',
    )
  })

  it('rejects a source with no declared accuracy', () => {
    const payload = createCityModelPayload()
    Reflect.deleteProperty(payload.source, 'accuracy')

    expectValidationFailure(
      () => normalizeCityModelDataset(payload, { now: NORMALIZATION_TIME }),
      'MISSING_REQUIRED',
      'cityModel.source.accuracy',
    )
  })

  it('rejects longitude outside the legal geographic coordinate range', () => {
    const invalidBounds = structuredClone(geographicBounds)
    invalidBounds.east = 181

    expectValidationFailure(
      () => normalizeSpatialBounds(invalidBounds),
      'COORDINATE_OUT_OF_RANGE',
      'bounds.east',
    )
  })

  it('rejects illegal coordinates nested inside a GeoJSON feature', () => {
    const payload = createGisLayerPayload()
    payload.geoJson.featureCollection.features[0].geometry.coordinates[1] = [200, 40]

    expectValidationFailure(
      () => normalizeGisLayerDataset(payload, { now: NORMALIZATION_TIME }),
      'COORDINATE_OUT_OF_RANGE',
      'gisLayer.geoJson.featureCollection.features[0].geometry.coordinates[1][0]',
    )
  })

  it('rejects an unclosed GeoJSON polygon ring', () => {
    const payload = createGisLayerPayload()
    Reflect.set(payload.geoJson.featureCollection.features[0], 'geometry', {
      type: 'Polygon',
      coordinates: [[
        [116.2, 39.8],
        [116.4, 39.8],
        [116.4, 40.0],
        [116.2, 40.0],
      ]],
    })

    expectValidationFailure(
      () => normalizeGisLayerDataset(payload, { now: NORMALIZATION_TIME }),
      'INVALID_VALUE',
      'gisLayer.geoJson.featureCollection.features[0].geometry.coordinates[0]',
    )
  })

  it('rejects an invalid telemetry observation timestamp', () => {
    const payload = createTelemetryPayload()
    payload.telemetry.samples[0].observedAt = 'not-a-timestamp'

    expectValidationFailure(
      () => normalizeTelemetryDataset(payload, { now: NORMALIZATION_TIME }),
      'INVALID_TIMESTAMP',
      'telemetryDataset.telemetry.samples[0].observedAt',
    )
  })

  it('rejects telemetry newer than its source freshness declaration', () => {
    const payload = createTelemetryPayload()
    payload.telemetry.samples[0].observedAt = '2026-07-26T10:00:01Z'

    expectValidationFailure(
      () => normalizeTelemetryDataset(payload, { now: NORMALIZATION_TIME }),
      'INVALID_TIMESTAMP',
      'telemetryDataset.telemetry.samples[0].observedAt',
    )
  })

  it('rejects telemetry positions outside declared spatial bounds', () => {
    const payload = createTelemetryPayload()
    payload.telemetry.samples[0].position = [118, 40]

    expectValidationFailure(
      () => normalizeTelemetryDataset(payload, { now: NORMALIZATION_TIME }),
      'POSITION_OUTSIDE_BOUNDS',
      'telemetryDataset.telemetry.samples[0].position',
    )
  })

  it('rejects weather grids that claim micro-scale real-time capability', () => {
    const payload = createWeatherFieldPayload()
    payload.grid.supportsMicroScaleRealtime = true

    expectValidationFailure(
      () => normalizeWeatherFieldDataset(payload, { now: NORMALIZATION_TIME }),
      'UNSUPPORTED_WEATHER_CLAIM',
      'weatherField.grid.supportsMicroScaleRealtime',
    )
  })

  it('rejects weather semantics that masquerade as a micro-scale real-time field', () => {
    const payload = createWeatherFieldPayload()
    payload.grid.fieldSemantics = 'micro-scale-real-time'

    expectValidationFailure(
      () => normalizeWeatherFieldDataset(payload, { now: NORMALIZATION_TIME }),
      'UNSUPPORTED_WEATHER_CLAIM',
      'weatherField.grid.fieldSemantics',
    )
  })

  it('rejects weather arrays whose size does not match the declared grid', () => {
    const payload = createWeatherFieldPayload()
    payload.values.temperature = [25.1, 25.3, 24.9]

    expectValidationFailure(
      () => normalizeWeatherFieldDataset(payload, { now: NORMALIZATION_TIME }),
      'INVALID_VALUE',
      'weatherField.values.temperature',
    )
  })

  it('accepts a weather grid only as an explicit cell-average field', () => {
    const normalizedWeatherField = normalizeWeatherFieldDataset(
      createWeatherFieldPayload(),
      { now: NORMALIZATION_TIME },
    )

    expect(normalizedWeatherField.grid.fieldSemantics).toBe('grid-cell-average')
    expect(normalizedWeatherField.grid.supportsMicroScaleRealtime).toBe(false)
    expect(normalizedWeatherField.source.mode).toBe('live')
  })
})

export type SourceMode = 'live' | 'snapshot' | 'synthetic'

export interface FreshnessMetadata {
  status: 'fresh'
  observedAt: string
  retrievedAt: string
  expiresAt: string
}

export interface DataLicenseMetadata {
  identifier: string
  name: string
  attribution: string
  redistribution: 'permitted' | 'restricted'
  url?: string
}

export interface AccuracyMetadata {
  horizontalMeters: number
  verticalMeters?: number
  assessment: 'provider-documented' | 'independently-verified' | 'estimated'
  description: string
}

export interface DataSourceMetadata {
  sourceId: string
  providerName: string
  mode: SourceMode
  freshness: FreshnessMetadata
  license: DataLicenseMetadata
  accuracy: AccuracyMetadata
}

export type CoordinateAxisOrder =
  | 'longitude-latitude'
  | 'easting-northing'
  | 'x-y-z'

export interface CoordinateReferenceSystem {
  authority: 'EPSG'
  code: number
  axisOrder: CoordinateAxisOrder
  unit: 'degrees' | 'meters'
}

export interface GeographicBounds {
  kind: 'geographic'
  coordinateReferenceSystem: CoordinateReferenceSystem
  west: number
  south: number
  east: number
  north: number
  crossesAntimeridian: boolean
  minimumHeightMeters?: number
  maximumHeightMeters?: number
}

export interface ProjectedBounds {
  kind: 'projected'
  coordinateReferenceSystem: CoordinateReferenceSystem
  minimumX: number
  minimumY: number
  maximumX: number
  maximumY: number
  minimumHeightMeters?: number
  maximumHeightMeters?: number
}

export type SpatialBounds = GeographicBounds | ProjectedBounds

export type SpatialPosition =
  | readonly [firstCoordinate: number, secondCoordinate: number]
  | readonly [firstCoordinate: number, secondCoordinate: number, height: number]

export interface ThreeDTilesMetadata {
  format: '3d-tiles'
  specificationVersion: '1.0' | '1.1'
  tilesetUri: string
  geometricErrorMeters: number
  coordinateReferenceSystem: CoordinateReferenceSystem
  upAxis: 'X' | 'Y' | 'Z'
}

export interface CityModelDataset {
  kind: 'city-model'
  cityId: string
  displayName: string
  bounds: SpatialBounds
  tiles: ThreeDTilesMetadata
  source: DataSourceMetadata
}

export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | JsonObject | readonly JsonValue[]

export interface JsonObject {
  readonly [propertyName: string]: JsonValue
}

export type GeoJsonPosition = SpatialPosition

export interface GeoJsonPoint {
  type: 'Point'
  coordinates: GeoJsonPosition
}

export interface GeoJsonMultiPoint {
  type: 'MultiPoint'
  coordinates: readonly GeoJsonPosition[]
}

export interface GeoJsonLineString {
  type: 'LineString'
  coordinates: readonly GeoJsonPosition[]
}

export interface GeoJsonMultiLineString {
  type: 'MultiLineString'
  coordinates: readonly (readonly GeoJsonPosition[])[]
}

export interface GeoJsonPolygon {
  type: 'Polygon'
  coordinates: readonly (readonly GeoJsonPosition[])[]
}

export interface GeoJsonMultiPolygon {
  type: 'MultiPolygon'
  coordinates: readonly (readonly (readonly GeoJsonPosition[])[])[]
}

export interface GeoJsonGeometryCollection {
  type: 'GeometryCollection'
  geometries: readonly GeoJsonGeometry[]
}

export type GeoJsonGeometry =
  | GeoJsonPoint
  | GeoJsonMultiPoint
  | GeoJsonLineString
  | GeoJsonMultiLineString
  | GeoJsonPolygon
  | GeoJsonMultiPolygon
  | GeoJsonGeometryCollection

export interface GeoJsonFeature {
  type: 'Feature'
  id?: string | number
  geometry: GeoJsonGeometry | null
  properties: JsonObject | null
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection'
  features: readonly GeoJsonFeature[]
}

export interface GeoJsonMetadata {
  format: 'geojson'
  specification: 'RFC7946'
  featureCollection: GeoJsonFeatureCollection
}

export interface GisLayerDataset {
  kind: 'gis-layer'
  layerId: string
  displayName: string
  bounds: GeographicBounds
  coordinateReferenceSystem: CoordinateReferenceSystem
  geoJson: GeoJsonMetadata
  source: DataSourceMetadata
}

export type TelemetryFieldDataType = 'number' | 'string' | 'boolean'

export interface TelemetryFieldMetadata {
  fieldName: string
  displayName: string
  dataType: TelemetryFieldDataType
  unit?: string
  description: string
}

export type TelemetryValue = number | string | boolean | null

export interface TelemetrySample {
  sampleId: string
  sensorId: string
  observedAt: string
  position?: SpatialPosition
  values: Readonly<Record<string, TelemetryValue>>
}

export interface TelemetryMetadata {
  format: 'telemetry'
  schemaVersion: string
  fields: readonly TelemetryFieldMetadata[]
  samples: readonly TelemetrySample[]
}

export interface TelemetryDataset {
  kind: 'telemetry'
  streamId: string
  bounds: SpatialBounds
  coordinateReferenceSystem: CoordinateReferenceSystem
  telemetry: TelemetryMetadata
  source: DataSourceMetadata
}

export interface WeatherVariableMetadata {
  fieldName: string
  displayName: string
  unit: string
  uncertainty: number
}

export type WeatherGridFieldSemantics =
  | 'grid-cell-average'
  | 'interpolated-estimate'

export interface WeatherGridMetadata {
  format: 'weather-grid'
  rows: number
  columns: number
  origin: SpatialPosition
  columnStep: number
  rowStep: number
  horizontalResolutionMeters: number
  temporalResolutionSeconds: number
  fieldSemantics: WeatherGridFieldSemantics
  supportsMicroScaleRealtime: false
  variables: readonly WeatherVariableMetadata[]
}

export interface WeatherFieldDataset {
  kind: 'weather-field'
  fieldId: string
  validAt: string
  bounds: SpatialBounds
  coordinateReferenceSystem: CoordinateReferenceSystem
  grid: WeatherGridMetadata
  values: Readonly<Record<string, readonly (number | null)[]>>
  source: DataSourceMetadata
}

export interface SpatialProviderRequest {
  bounds: SpatialBounds
  targetCoordinateReferenceSystem: CoordinateReferenceSystem
  requestedAt: string
}

export interface TelemetryProviderRequest extends SpatialProviderRequest {
  intervalStart: string
  intervalEnd: string
  sensorIds?: readonly string[]
}

export interface WeatherFieldProviderRequest extends SpatialProviderRequest {
  validAt: string
  variableNames: readonly string[]
}

// Provider payloads remain unknown until the matching normalizer accepts them.
export interface CityModelProvider {
  readonly providerId: string
  loadCityModel(request: SpatialProviderRequest, signal?: AbortSignal): Promise<unknown>
}

export interface GisLayerProvider {
  readonly providerId: string
  loadGisLayer(request: SpatialProviderRequest, signal?: AbortSignal): Promise<unknown>
}

export interface TelemetryProvider {
  readonly providerId: string
  loadTelemetry(request: TelemetryProviderRequest, signal?: AbortSignal): Promise<unknown>
}

export interface WeatherFieldProvider {
  readonly providerId: string
  loadWeatherField(request: WeatherFieldProviderRequest, signal?: AbortSignal): Promise<unknown>
}

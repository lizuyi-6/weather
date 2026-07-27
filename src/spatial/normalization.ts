import type {
  AccuracyMetadata,
  CityModelDataset,
  CoordinateReferenceSystem,
  DataLicenseMetadata,
  DataSourceMetadata,
  GeoJsonFeature,
  GeoJsonFeatureCollection,
  GeoJsonGeometry,
  GeoJsonPosition,
  GeographicBounds,
  GisLayerDataset,
  JsonObject,
  JsonValue,
  ProjectedBounds,
  SourceMode,
  SpatialBounds,
  SpatialPosition,
  TelemetryDataset,
  TelemetryFieldDataType,
  TelemetryFieldMetadata,
  TelemetrySample,
  TelemetryValue,
  WeatherFieldDataset,
  WeatherGridFieldSemantics,
  WeatherVariableMetadata,
} from './contracts'

export type SpatialValidationErrorCode =
  | 'MISSING_REQUIRED'
  | 'INVALID_TYPE'
  | 'INVALID_VALUE'
  | 'INVALID_TIMESTAMP'
  | 'SOURCE_NOT_FRESH'
  | 'UNSUPPORTED_CRS'
  | 'COORDINATE_OUT_OF_RANGE'
  | 'POSITION_OUTSIDE_BOUNDS'
  | 'UNSUPPORTED_WEATHER_CLAIM'

export class SpatialValidationError extends Error {
  readonly code: SpatialValidationErrorCode
  readonly path: string

  constructor(code: SpatialValidationErrorCode, path: string, message: string) {
    super(message)
    this.name = 'SpatialValidationError'
    this.code = code
    this.path = path
  }
}

export interface NormalizationOptions {
  now?: string | Date
}

type UnknownRecord = Record<string, unknown>

const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/
const MAXIMUM_JSON_DEPTH = 64

function fail(
  code: SpatialValidationErrorCode,
  path: string,
  message: string,
): never {
  throw new SpatialValidationError(code, path, message)
}

function expectRecord(value: unknown, path: string): UnknownRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail('INVALID_TYPE', path, `${path} must be an object.`)
  }

  return value as UnknownRecord
}

function expectArray(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    fail('INVALID_TYPE', path, `${path} must be an array.`)
  }

  return value
}

function readRequiredProperty(record: UnknownRecord, propertyName: string, path: string): unknown {
  if (!Object.hasOwn(record, propertyName)) {
    fail('MISSING_REQUIRED', `${path}.${propertyName}`, `${path}.${propertyName} is required.`)
  }

  return record[propertyName]
}

function readRequiredString(record: UnknownRecord, propertyName: string, path: string): string {
  const propertyPath = `${path}.${propertyName}`
  const value = readRequiredProperty(record, propertyName, path)

  if (typeof value !== 'string' || value.trim().length === 0) {
    fail('INVALID_TYPE', propertyPath, `${propertyPath} must be a non-empty string.`)
  }

  return value.trim()
}

function readOptionalString(record: UnknownRecord, propertyName: string, path: string): string | undefined {
  if (!Object.hasOwn(record, propertyName)) {
    return undefined
  }

  return readRequiredString(record, propertyName, path)
}

function expectFiniteNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail('INVALID_TYPE', path, `${path} must be a finite number.`)
  }

  return value
}

function readRequiredNumber(record: UnknownRecord, propertyName: string, path: string): number {
  return expectFiniteNumber(
    readRequiredProperty(record, propertyName, path),
    `${path}.${propertyName}`,
  )
}

function readOptionalNumber(record: UnknownRecord, propertyName: string, path: string): number | undefined {
  if (!Object.hasOwn(record, propertyName)) {
    return undefined
  }

  return readRequiredNumber(record, propertyName, path)
}

function readRequiredBoolean(record: UnknownRecord, propertyName: string, path: string): boolean {
  const propertyPath = `${path}.${propertyName}`
  const value = readRequiredProperty(record, propertyName, path)

  if (typeof value !== 'boolean') {
    fail('INVALID_TYPE', propertyPath, `${propertyPath} must be a boolean.`)
  }

  return value
}

function expectLiteral<LiteralValue extends string>(
  value: unknown,
  allowedValues: readonly LiteralValue[],
  path: string,
): LiteralValue {
  if (typeof value !== 'string' || !allowedValues.includes(value as LiteralValue)) {
    fail(
      'INVALID_VALUE',
      path,
      `${path} must be one of: ${allowedValues.join(', ')}.`,
    )
  }

  return value as LiteralValue
}

function readRequiredLiteral<LiteralValue extends string>(
  record: UnknownRecord,
  propertyName: string,
  allowedValues: readonly LiteralValue[],
  path: string,
): LiteralValue {
  return expectLiteral(
    readRequiredProperty(record, propertyName, path),
    allowedValues,
    `${path}.${propertyName}`,
  )
}

function normalizeIsoTimestamp(value: unknown, path: string): string {
  if (
    typeof value !== 'string'
    || !ISO_TIMESTAMP_PATTERN.test(value)
    || !Number.isFinite(Date.parse(value))
  ) {
    fail('INVALID_TIMESTAMP', path, `${path} must be a valid ISO 8601 timestamp with a timezone.`)
  }

  return value
}

function readRequiredTimestamp(record: UnknownRecord, propertyName: string, path: string): string {
  return normalizeIsoTimestamp(
    readRequiredProperty(record, propertyName, path),
    `${path}.${propertyName}`,
  )
}

function resolveCurrentTime(options: NormalizationOptions): number {
  if (options.now === undefined) {
    return Date.now()
  }

  const currentTime = options.now instanceof Date
    ? options.now.getTime()
    : Date.parse(normalizeIsoTimestamp(options.now, 'options.now'))

  if (!Number.isFinite(currentTime)) {
    fail('INVALID_TIMESTAMP', 'options.now', 'options.now must be a valid date.')
  }

  return currentTime
}

function normalizeAbsoluteHttpUrl(value: string, path: string): string {
  let parsedUrl: URL

  try {
    parsedUrl = new URL(value)
  } catch {
    fail('INVALID_VALUE', path, `${path} must be an absolute HTTP or HTTPS URL.`)
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    fail('INVALID_VALUE', path, `${path} must use HTTP or HTTPS.`)
  }

  return parsedUrl.toString()
}

function normalizeLicense(value: unknown, path: string): DataLicenseMetadata {
  const licenseRecord = expectRecord(value, path)
  const url = readOptionalString(licenseRecord, 'url', path)

  return {
    identifier: readRequiredString(licenseRecord, 'identifier', path),
    name: readRequiredString(licenseRecord, 'name', path),
    attribution: readRequiredString(licenseRecord, 'attribution', path),
    redistribution: readRequiredLiteral(
      licenseRecord,
      'redistribution',
      ['permitted', 'restricted'] as const,
      path,
    ),
    ...(url === undefined ? {} : { url: normalizeAbsoluteHttpUrl(url, `${path}.url`) }),
  }
}

function normalizeAccuracy(value: unknown, path: string): AccuracyMetadata {
  const accuracyRecord = expectRecord(value, path)
  const horizontalMeters = readRequiredNumber(accuracyRecord, 'horizontalMeters', path)
  const verticalMeters = readOptionalNumber(accuracyRecord, 'verticalMeters', path)

  if (horizontalMeters <= 0) {
    fail('INVALID_VALUE', `${path}.horizontalMeters`, `${path}.horizontalMeters must be greater than zero.`)
  }

  if (verticalMeters !== undefined && verticalMeters <= 0) {
    fail('INVALID_VALUE', `${path}.verticalMeters`, `${path}.verticalMeters must be greater than zero.`)
  }

  return {
    horizontalMeters,
    ...(verticalMeters === undefined ? {} : { verticalMeters }),
    assessment: readRequiredLiteral(
      accuracyRecord,
      'assessment',
      ['provider-documented', 'independently-verified', 'estimated'] as const,
      path,
    ),
    description: readRequiredString(accuracyRecord, 'description', path),
  }
}

function normalizeSourceMode(value: unknown, path: string): SourceMode {
  return expectLiteral(value, ['live', 'snapshot', 'synthetic'] as const, path)
}

function normalizeDataSource(
  value: unknown,
  path: string,
  currentTime: number,
): DataSourceMetadata {
  const sourceRecord = expectRecord(value, path)
  const freshnessPath = `${path}.freshness`
  const freshnessRecord = expectRecord(
    readRequiredProperty(sourceRecord, 'freshness', path),
    freshnessPath,
  )
  const freshnessStatus = readRequiredLiteral(
    freshnessRecord,
    'status',
    ['fresh', 'stale', 'unknown'] as const,
    freshnessPath,
  )
  const observedAt = readRequiredTimestamp(freshnessRecord, 'observedAt', freshnessPath)
  const retrievedAt = readRequiredTimestamp(freshnessRecord, 'retrievedAt', freshnessPath)
  const expiresAt = readRequiredTimestamp(freshnessRecord, 'expiresAt', freshnessPath)
  const observedTime = Date.parse(observedAt)
  const retrievedTime = Date.parse(retrievedAt)
  const expirationTime = Date.parse(expiresAt)

  if (freshnessStatus !== 'fresh') {
    fail('SOURCE_NOT_FRESH', `${freshnessPath}.status`, 'Only explicitly fresh source data is accepted.')
  }

  if (observedTime > retrievedTime) {
    fail('INVALID_TIMESTAMP', freshnessPath, 'Source observation time cannot be after retrieval time.')
  }

  if (retrievedTime > currentTime) {
    fail('INVALID_TIMESTAMP', `${freshnessPath}.retrievedAt`, 'Source retrieval time cannot be in the future.')
  }

  if (expirationTime <= currentTime || expirationTime <= observedTime) {
    fail('SOURCE_NOT_FRESH', `${freshnessPath}.expiresAt`, 'Expired source data is rejected.')
  }

  return {
    sourceId: readRequiredString(sourceRecord, 'sourceId', path),
    providerName: readRequiredString(sourceRecord, 'providerName', path),
    mode: normalizeSourceMode(
      readRequiredProperty(sourceRecord, 'mode', path),
      `${path}.mode`,
    ),
    freshness: {
      status: 'fresh',
      observedAt,
      retrievedAt,
      expiresAt,
    },
    license: normalizeLicense(
      readRequiredProperty(sourceRecord, 'license', path),
      `${path}.license`,
    ),
    accuracy: normalizeAccuracy(
      readRequiredProperty(sourceRecord, 'accuracy', path),
      `${path}.accuracy`,
    ),
  }
}

export function normalizeCoordinateReferenceSystem(
  value: unknown,
  path = 'coordinateReferenceSystem',
): CoordinateReferenceSystem {
  const coordinateSystemRecord = expectRecord(value, path)
  const authority = readRequiredLiteral(
    coordinateSystemRecord,
    'authority',
    ['EPSG'] as const,
    path,
  )
  const code = readRequiredNumber(coordinateSystemRecord, 'code', path)
  const axisOrder = readRequiredLiteral(
    coordinateSystemRecord,
    'axisOrder',
    ['longitude-latitude', 'easting-northing', 'x-y-z'] as const,
    path,
  )
  const unit = readRequiredLiteral(
    coordinateSystemRecord,
    'unit',
    ['degrees', 'meters'] as const,
    path,
  )

  if (!Number.isSafeInteger(code) || code <= 0) {
    fail('UNSUPPORTED_CRS', `${path}.code`, 'EPSG code must be a positive safe integer.')
  }

  const degreeAxisIsInvalid = unit === 'degrees' && axisOrder !== 'longitude-latitude'
  const meterAxisIsInvalid = unit === 'meters' && axisOrder === 'longitude-latitude'
  if (degreeAxisIsInvalid || meterAxisIsInvalid) {
    fail('UNSUPPORTED_CRS', path, 'Coordinate units and axis order are inconsistent.')
  }

  return { authority, code, axisOrder, unit }
}

function normalizeHeightRange(
  boundsRecord: UnknownRecord,
  path: string,
): Pick<GeographicBounds, 'minimumHeightMeters' | 'maximumHeightMeters'> {
  const minimumHeightMeters = readOptionalNumber(boundsRecord, 'minimumHeightMeters', path)
  const maximumHeightMeters = readOptionalNumber(boundsRecord, 'maximumHeightMeters', path)
  const onlyOneHeightIsPresent = (minimumHeightMeters === undefined) !== (maximumHeightMeters === undefined)

  if (onlyOneHeightIsPresent) {
    fail('MISSING_REQUIRED', path, 'Both minimum and maximum height must be provided together.')
  }

  if (
    minimumHeightMeters !== undefined
    && maximumHeightMeters !== undefined
    && minimumHeightMeters > maximumHeightMeters
  ) {
    fail('INVALID_VALUE', path, 'Minimum height cannot exceed maximum height.')
  }

  return {
    ...(minimumHeightMeters === undefined ? {} : { minimumHeightMeters }),
    ...(maximumHeightMeters === undefined ? {} : { maximumHeightMeters }),
  }
}

function validateLongitude(longitude: number, path: string): void {
  if (longitude < -180 || longitude > 180) {
    fail('COORDINATE_OUT_OF_RANGE', path, `${path} must be between -180 and 180 degrees.`)
  }
}

function validateLatitude(latitude: number, path: string): void {
  if (latitude < -90 || latitude > 90) {
    fail('COORDINATE_OUT_OF_RANGE', path, `${path} must be between -90 and 90 degrees.`)
  }
}

function normalizeGeographicBounds(
  boundsRecord: UnknownRecord,
  coordinateReferenceSystem: CoordinateReferenceSystem,
  path: string,
): GeographicBounds {
  if (
    coordinateReferenceSystem.unit !== 'degrees'
    || coordinateReferenceSystem.axisOrder !== 'longitude-latitude'
  ) {
    fail('UNSUPPORTED_CRS', `${path}.coordinateReferenceSystem`, 'Geographic bounds require longitude-latitude degrees.')
  }

  const west = readRequiredNumber(boundsRecord, 'west', path)
  const south = readRequiredNumber(boundsRecord, 'south', path)
  const east = readRequiredNumber(boundsRecord, 'east', path)
  const north = readRequiredNumber(boundsRecord, 'north', path)
  const crossesAntimeridian = readRequiredBoolean(boundsRecord, 'crossesAntimeridian', path)

  validateLongitude(west, `${path}.west`)
  validateLongitude(east, `${path}.east`)
  validateLatitude(south, `${path}.south`)
  validateLatitude(north, `${path}.north`)

  if (south >= north) {
    fail('INVALID_VALUE', path, 'Geographic bounds must have south below north.')
  }

  if (!crossesAntimeridian && west >= east) {
    fail('INVALID_VALUE', path, 'Non-crossing geographic bounds must have west before east.')
  }

  if (crossesAntimeridian && west <= east) {
    fail('INVALID_VALUE', path, 'Antimeridian-crossing bounds must have west after east.')
  }

  return {
    kind: 'geographic',
    coordinateReferenceSystem,
    west,
    south,
    east,
    north,
    crossesAntimeridian,
    ...normalizeHeightRange(boundsRecord, path),
  }
}

function normalizeProjectedBounds(
  boundsRecord: UnknownRecord,
  coordinateReferenceSystem: CoordinateReferenceSystem,
  path: string,
): ProjectedBounds {
  if (
    coordinateReferenceSystem.unit !== 'meters'
    || coordinateReferenceSystem.axisOrder !== 'easting-northing'
  ) {
    fail('UNSUPPORTED_CRS', `${path}.coordinateReferenceSystem`, 'Projected bounds require easting-northing meters.')
  }

  const minimumX = readRequiredNumber(boundsRecord, 'minimumX', path)
  const minimumY = readRequiredNumber(boundsRecord, 'minimumY', path)
  const maximumX = readRequiredNumber(boundsRecord, 'maximumX', path)
  const maximumY = readRequiredNumber(boundsRecord, 'maximumY', path)

  if (minimumX >= maximumX || minimumY >= maximumY) {
    fail('INVALID_VALUE', path, 'Projected bounds minimums must be below maximums.')
  }

  return {
    kind: 'projected',
    coordinateReferenceSystem,
    minimumX,
    minimumY,
    maximumX,
    maximumY,
    ...normalizeHeightRange(boundsRecord, path),
  }
}

export function normalizeSpatialBounds(value: unknown, path = 'bounds'): SpatialBounds {
  const boundsRecord = expectRecord(value, path)
  const kind = readRequiredLiteral(
    boundsRecord,
    'kind',
    ['geographic', 'projected'] as const,
    path,
  )
  const coordinateReferenceSystem = normalizeCoordinateReferenceSystem(
    readRequiredProperty(boundsRecord, 'coordinateReferenceSystem', path),
    `${path}.coordinateReferenceSystem`,
  )

  if (kind === 'geographic') {
    return normalizeGeographicBounds(boundsRecord, coordinateReferenceSystem, path)
  }

  return normalizeProjectedBounds(boundsRecord, coordinateReferenceSystem, path)
}

export function normalizeSpatialPosition(
  value: unknown,
  coordinateReferenceSystem: CoordinateReferenceSystem,
  path = 'position',
): SpatialPosition {
  const positionValues = expectArray(value, path)

  if (positionValues.length !== 2 && positionValues.length !== 3) {
    fail('INVALID_VALUE', path, `${path} must contain two or three coordinates.`)
  }

  const firstCoordinate = expectFiniteNumber(positionValues[0], `${path}[0]`)
  const secondCoordinate = expectFiniteNumber(positionValues[1], `${path}[1]`)

  if (coordinateReferenceSystem.unit === 'degrees') {
    validateLongitude(firstCoordinate, `${path}[0]`)
    validateLatitude(secondCoordinate, `${path}[1]`)
  }

  if (positionValues.length === 3) {
    const height = expectFiniteNumber(positionValues[2], `${path}[2]`)
    return [firstCoordinate, secondCoordinate, height]
  }

  return [firstCoordinate, secondCoordinate]
}

function coordinateSystemsMatch(
  firstCoordinateSystem: CoordinateReferenceSystem,
  secondCoordinateSystem: CoordinateReferenceSystem,
): boolean {
  return firstCoordinateSystem.authority === secondCoordinateSystem.authority
    && firstCoordinateSystem.code === secondCoordinateSystem.code
    && firstCoordinateSystem.axisOrder === secondCoordinateSystem.axisOrder
    && firstCoordinateSystem.unit === secondCoordinateSystem.unit
}

function assertMatchingCoordinateSystems(
  firstCoordinateSystem: CoordinateReferenceSystem,
  secondCoordinateSystem: CoordinateReferenceSystem,
  path: string,
): void {
  if (!coordinateSystemsMatch(firstCoordinateSystem, secondCoordinateSystem)) {
    fail('UNSUPPORTED_CRS', path, 'Coordinate reference systems must match exactly.')
  }
}

function longitudeIsInsideBounds(longitude: number, bounds: GeographicBounds): boolean {
  if (bounds.crossesAntimeridian) {
    return longitude >= bounds.west || longitude <= bounds.east
  }

  return longitude >= bounds.west && longitude <= bounds.east
}

function positionIsInsideBounds(position: SpatialPosition, bounds: SpatialBounds): boolean {
  const firstCoordinate = position[0]
  const secondCoordinate = position[1]

  if (bounds.kind === 'geographic') {
    return longitudeIsInsideBounds(firstCoordinate, bounds)
      && secondCoordinate >= bounds.south
      && secondCoordinate <= bounds.north
  }

  return firstCoordinate >= bounds.minimumX
    && firstCoordinate <= bounds.maximumX
    && secondCoordinate >= bounds.minimumY
    && secondCoordinate <= bounds.maximumY
}

function assertPositionInsideBounds(
  position: SpatialPosition,
  bounds: SpatialBounds,
  path: string,
): void {
  if (!positionIsInsideBounds(position, bounds)) {
    fail('POSITION_OUTSIDE_BOUNDS', path, `${path} falls outside the declared spatial bounds.`)
  }
}

export function normalizeCityModelDataset(
  value: unknown,
  options: NormalizationOptions = {},
): CityModelDataset {
  const datasetRecord = expectRecord(value, 'cityModel')
  const bounds = normalizeSpatialBounds(
    readRequiredProperty(datasetRecord, 'bounds', 'cityModel'),
    'cityModel.bounds',
  )
  const tilesPath = 'cityModel.tiles'
  const tilesRecord = expectRecord(
    readRequiredProperty(datasetRecord, 'tiles', 'cityModel'),
    tilesPath,
  )
  const tileCoordinateReferenceSystem = normalizeCoordinateReferenceSystem(
    readRequiredProperty(tilesRecord, 'coordinateReferenceSystem', tilesPath),
    `${tilesPath}.coordinateReferenceSystem`,
  )
  const tilesetUri = normalizeAbsoluteHttpUrl(
    readRequiredString(tilesRecord, 'tilesetUri', tilesPath),
    `${tilesPath}.tilesetUri`,
  )
  const geometricErrorMeters = readRequiredNumber(tilesRecord, 'geometricErrorMeters', tilesPath)

  if (geometricErrorMeters < 0) {
    fail('INVALID_VALUE', `${tilesPath}.geometricErrorMeters`, 'Geometric error cannot be negative.')
  }

  return {
    kind: readRequiredLiteral(datasetRecord, 'kind', ['city-model'] as const, 'cityModel'),
    cityId: readRequiredString(datasetRecord, 'cityId', 'cityModel'),
    displayName: readRequiredString(datasetRecord, 'displayName', 'cityModel'),
    bounds,
    tiles: {
      format: readRequiredLiteral(tilesRecord, 'format', ['3d-tiles'] as const, tilesPath),
      specificationVersion: readRequiredLiteral(
        tilesRecord,
        'specificationVersion',
        ['1.0', '1.1'] as const,
        tilesPath,
      ),
      tilesetUri,
      geometricErrorMeters,
      coordinateReferenceSystem: tileCoordinateReferenceSystem,
      upAxis: readRequiredLiteral(tilesRecord, 'upAxis', ['X', 'Y', 'Z'] as const, tilesPath),
    },
    source: normalizeDataSource(
      readRequiredProperty(datasetRecord, 'source', 'cityModel'),
      'cityModel.source',
      resolveCurrentTime(options),
    ),
  }
}

function normalizeJsonValue(value: unknown, path: string, depth: number): JsonValue {
  if (depth > MAXIMUM_JSON_DEPTH) {
    fail('INVALID_VALUE', path, `JSON nesting cannot exceed ${MAXIMUM_JSON_DEPTH} levels.`)
  }

  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value
  }

  if (typeof value === 'number') {
    return expectFiniteNumber(value, path)
  }

  if (Array.isArray(value)) {
    return value.map((entry, entryIndex) => (
      normalizeJsonValue(entry, `${path}[${entryIndex}]`, depth + 1)
    ))
  }

  if (typeof value === 'object') {
    return normalizeJsonObject(value, path, depth + 1)
  }

  fail('INVALID_TYPE', path, `${path} contains a non-JSON value.`)
}

function normalizeJsonObject(value: unknown, path: string, depth = 0): JsonObject {
  const objectRecord = expectRecord(value, path)
  const normalizedObject: Record<string, JsonValue> = {}

  for (const [propertyName, propertyValue] of Object.entries(objectRecord)) {
    normalizedObject[propertyName] = normalizeJsonValue(
      propertyValue,
      `${path}.${propertyName}`,
      depth + 1,
    )
  }

  return normalizedObject
}

function normalizeGeoJsonPosition(value: unknown, path: string): GeoJsonPosition {
  const geoJsonCoordinateSystem: CoordinateReferenceSystem = {
    authority: 'EPSG',
    code: 4326,
    axisOrder: 'longitude-latitude',
    unit: 'degrees',
  }

  return normalizeSpatialPosition(value, geoJsonCoordinateSystem, path)
}

function normalizeGeoJsonPositionArray(
  value: unknown,
  path: string,
  minimumLength: number,
): readonly GeoJsonPosition[] {
  const positionValues = expectArray(value, path)

  if (positionValues.length < minimumLength) {
    fail('INVALID_VALUE', path, `${path} must contain at least ${minimumLength} positions.`)
  }

  return positionValues.map((positionValue, positionIndex) => (
    normalizeGeoJsonPosition(positionValue, `${path}[${positionIndex}]`)
  ))
}

function positionsAreEqual(firstPosition: GeoJsonPosition, secondPosition: GeoJsonPosition): boolean {
  return firstPosition.length === secondPosition.length
    && firstPosition.every((coordinate, coordinateIndex) => coordinate === secondPosition[coordinateIndex])
}

function normalizeLinearRing(value: unknown, path: string): readonly GeoJsonPosition[] {
  const positions = normalizeGeoJsonPositionArray(value, path, 4)

  if (!positionsAreEqual(positions[0], positions[positions.length - 1])) {
    fail('INVALID_VALUE', path, 'GeoJSON linear rings must be closed.')
  }

  return positions
}

function normalizePolygonCoordinates(
  value: unknown,
  path: string,
): readonly (readonly GeoJsonPosition[])[] {
  const rings = expectArray(value, path)

  if (rings.length === 0) {
    fail('INVALID_VALUE', path, 'GeoJSON polygons must contain at least one linear ring.')
  }

  return rings.map((ring, ringIndex) => normalizeLinearRing(ring, `${path}[${ringIndex}]`))
}

function normalizeGeoJsonGeometry(value: unknown, path: string): GeoJsonGeometry {
  const geometryRecord = expectRecord(value, path)
  const geometryType = readRequiredLiteral(
    geometryRecord,
    'type',
    [
      'Point',
      'MultiPoint',
      'LineString',
      'MultiLineString',
      'Polygon',
      'MultiPolygon',
      'GeometryCollection',
    ] as const,
    path,
  )

  if (geometryType === 'Point') {
    return {
      type: geometryType,
      coordinates: normalizeGeoJsonPosition(
        readRequiredProperty(geometryRecord, 'coordinates', path),
        `${path}.coordinates`,
      ),
    }
  }

  if (geometryType === 'MultiPoint') {
    return {
      type: geometryType,
      coordinates: normalizeGeoJsonPositionArray(
        readRequiredProperty(geometryRecord, 'coordinates', path),
        `${path}.coordinates`,
        1,
      ),
    }
  }

  if (geometryType === 'LineString') {
    return {
      type: geometryType,
      coordinates: normalizeGeoJsonPositionArray(
        readRequiredProperty(geometryRecord, 'coordinates', path),
        `${path}.coordinates`,
        2,
      ),
    }
  }

  if (geometryType === 'MultiLineString') {
    const lineStrings = expectArray(
      readRequiredProperty(geometryRecord, 'coordinates', path),
      `${path}.coordinates`,
    )

    if (lineStrings.length === 0) {
      fail('INVALID_VALUE', `${path}.coordinates`, 'GeoJSON multi-line strings cannot be empty.')
    }

    return {
      type: geometryType,
      coordinates: lineStrings.map((lineString, lineStringIndex) => (
        normalizeGeoJsonPositionArray(
          lineString,
          `${path}.coordinates[${lineStringIndex}]`,
          2,
        )
      )),
    }
  }

  if (geometryType === 'Polygon') {
    return {
      type: geometryType,
      coordinates: normalizePolygonCoordinates(
        readRequiredProperty(geometryRecord, 'coordinates', path),
        `${path}.coordinates`,
      ),
    }
  }

  if (geometryType === 'MultiPolygon') {
    const polygons = expectArray(
      readRequiredProperty(geometryRecord, 'coordinates', path),
      `${path}.coordinates`,
    )

    if (polygons.length === 0) {
      fail('INVALID_VALUE', `${path}.coordinates`, 'GeoJSON multi-polygons cannot be empty.')
    }

    return {
      type: geometryType,
      coordinates: polygons.map((polygon, polygonIndex) => (
        normalizePolygonCoordinates(polygon, `${path}.coordinates[${polygonIndex}]`)
      )),
    }
  }

  const geometries = expectArray(
    readRequiredProperty(geometryRecord, 'geometries', path),
    `${path}.geometries`,
  )

  return {
    type: geometryType,
    geometries: geometries.map((geometry, geometryIndex) => (
      normalizeGeoJsonGeometry(geometry, `${path}.geometries[${geometryIndex}]`)
    )),
  }
}

function normalizeGeoJsonFeature(value: unknown, path: string): GeoJsonFeature {
  const featureRecord = expectRecord(value, path)
  const rawGeometry = readRequiredProperty(featureRecord, 'geometry', path)
  const rawProperties = readRequiredProperty(featureRecord, 'properties', path)
  const rawId = featureRecord.id
  let id: string | number | undefined

  if (rawId !== undefined) {
    if (typeof rawId !== 'string' && typeof rawId !== 'number') {
      fail('INVALID_TYPE', `${path}.id`, 'GeoJSON feature IDs must be strings or numbers.')
    }

    id = typeof rawId === 'number' ? expectFiniteNumber(rawId, `${path}.id`) : rawId
  }

  return {
    type: readRequiredLiteral(featureRecord, 'type', ['Feature'] as const, path),
    ...(id === undefined ? {} : { id }),
    geometry: rawGeometry === null ? null : normalizeGeoJsonGeometry(rawGeometry, `${path}.geometry`),
    properties: rawProperties === null
      ? null
      : normalizeJsonObject(rawProperties, `${path}.properties`),
  }
}

function normalizeGeoJsonFeatureCollection(
  value: unknown,
  path: string,
): GeoJsonFeatureCollection {
  const collectionRecord = expectRecord(value, path)
  const features = expectArray(
    readRequiredProperty(collectionRecord, 'features', path),
    `${path}.features`,
  )

  return {
    type: readRequiredLiteral(collectionRecord, 'type', ['FeatureCollection'] as const, path),
    features: features.map((feature, featureIndex) => (
      normalizeGeoJsonFeature(feature, `${path}.features[${featureIndex}]`)
    )),
  }
}

export function normalizeGisLayerDataset(
  value: unknown,
  options: NormalizationOptions = {},
): GisLayerDataset {
  const datasetRecord = expectRecord(value, 'gisLayer')
  const bounds = normalizeSpatialBounds(
    readRequiredProperty(datasetRecord, 'bounds', 'gisLayer'),
    'gisLayer.bounds',
  )

  if (bounds.kind !== 'geographic') {
    fail('UNSUPPORTED_CRS', 'gisLayer.bounds', 'RFC 7946 GeoJSON requires geographic bounds.')
  }

  const coordinateReferenceSystem = normalizeCoordinateReferenceSystem(
    readRequiredProperty(datasetRecord, 'coordinateReferenceSystem', 'gisLayer'),
    'gisLayer.coordinateReferenceSystem',
  )
  const usesRfc7946Coordinates = coordinateReferenceSystem.code === 4326
    && coordinateReferenceSystem.axisOrder === 'longitude-latitude'
    && coordinateReferenceSystem.unit === 'degrees'

  if (!usesRfc7946Coordinates) {
    fail('UNSUPPORTED_CRS', 'gisLayer.coordinateReferenceSystem', 'RFC 7946 GeoJSON requires EPSG:4326 longitude-latitude coordinates.')
  }

  assertMatchingCoordinateSystems(
    coordinateReferenceSystem,
    bounds.coordinateReferenceSystem,
    'gisLayer.bounds.coordinateReferenceSystem',
  )

  const geoJsonPath = 'gisLayer.geoJson'
  const geoJsonRecord = expectRecord(
    readRequiredProperty(datasetRecord, 'geoJson', 'gisLayer'),
    geoJsonPath,
  )

  return {
    kind: readRequiredLiteral(datasetRecord, 'kind', ['gis-layer'] as const, 'gisLayer'),
    layerId: readRequiredString(datasetRecord, 'layerId', 'gisLayer'),
    displayName: readRequiredString(datasetRecord, 'displayName', 'gisLayer'),
    bounds,
    coordinateReferenceSystem,
    geoJson: {
      format: readRequiredLiteral(geoJsonRecord, 'format', ['geojson'] as const, geoJsonPath),
      specification: readRequiredLiteral(
        geoJsonRecord,
        'specification',
        ['RFC7946'] as const,
        geoJsonPath,
      ),
      featureCollection: normalizeGeoJsonFeatureCollection(
        readRequiredProperty(geoJsonRecord, 'featureCollection', geoJsonPath),
        `${geoJsonPath}.featureCollection`,
      ),
    },
    source: normalizeDataSource(
      readRequiredProperty(datasetRecord, 'source', 'gisLayer'),
      'gisLayer.source',
      resolveCurrentTime(options),
    ),
  }
}

function normalizeTelemetryField(value: unknown, path: string): TelemetryFieldMetadata {
  const fieldRecord = expectRecord(value, path)
  const unit = readOptionalString(fieldRecord, 'unit', path)

  return {
    fieldName: readRequiredString(fieldRecord, 'fieldName', path),
    displayName: readRequiredString(fieldRecord, 'displayName', path),
    dataType: readRequiredLiteral(
      fieldRecord,
      'dataType',
      ['number', 'string', 'boolean'] as const,
      path,
    ),
    ...(unit === undefined ? {} : { unit }),
    description: readRequiredString(fieldRecord, 'description', path),
  }
}

function normalizeTelemetryValue(
  value: unknown,
  dataType: TelemetryFieldDataType,
  path: string,
): TelemetryValue {
  if (value === null) {
    return null
  }

  if (dataType === 'number') {
    return expectFiniteNumber(value, path)
  }

  if (typeof value !== dataType) {
    fail('INVALID_TYPE', path, `${path} must be ${dataType} or null.`)
  }

  return value as string | boolean
}

function normalizeTelemetrySample(
  value: unknown,
  path: string,
  fieldsByName: ReadonlyMap<string, TelemetryFieldMetadata>,
  coordinateReferenceSystem: CoordinateReferenceSystem,
  bounds: SpatialBounds,
  latestObservationTime: number,
): TelemetrySample {
  const sampleRecord = expectRecord(value, path)
  const observedAt = readRequiredTimestamp(sampleRecord, 'observedAt', path)
  const observedTime = Date.parse(observedAt)

  if (observedTime > latestObservationTime) {
    fail('INVALID_TIMESTAMP', `${path}.observedAt`, 'Telemetry samples cannot be newer than source freshness metadata.')
  }

  const valuesPath = `${path}.values`
  const valuesRecord = expectRecord(
    readRequiredProperty(sampleRecord, 'values', path),
    valuesPath,
  )
  const normalizedValues: Record<string, TelemetryValue> = {}

  for (const fieldName of Object.keys(valuesRecord)) {
    if (!fieldsByName.has(fieldName)) {
      fail('INVALID_VALUE', `${valuesPath}.${fieldName}`, 'Telemetry values must use declared fields only.')
    }
  }

  for (const [fieldName, field] of fieldsByName) {
    if (!Object.hasOwn(valuesRecord, fieldName)) {
      fail('MISSING_REQUIRED', `${valuesPath}.${fieldName}`, 'Every declared telemetry field requires a value or null.')
    }

    normalizedValues[fieldName] = normalizeTelemetryValue(
      valuesRecord[fieldName],
      field.dataType,
      `${valuesPath}.${fieldName}`,
    )
  }

  let position: SpatialPosition | undefined
  if (Object.hasOwn(sampleRecord, 'position')) {
    position = normalizeSpatialPosition(
      sampleRecord.position,
      coordinateReferenceSystem,
      `${path}.position`,
    )
    assertPositionInsideBounds(position, bounds, `${path}.position`)
  }

  return {
    sampleId: readRequiredString(sampleRecord, 'sampleId', path),
    sensorId: readRequiredString(sampleRecord, 'sensorId', path),
    observedAt,
    ...(position === undefined ? {} : { position }),
    values: normalizedValues,
  }
}

export function normalizeTelemetryDataset(
  value: unknown,
  options: NormalizationOptions = {},
): TelemetryDataset {
  const datasetRecord = expectRecord(value, 'telemetryDataset')
  const bounds = normalizeSpatialBounds(
    readRequiredProperty(datasetRecord, 'bounds', 'telemetryDataset'),
    'telemetryDataset.bounds',
  )
  const coordinateReferenceSystem = normalizeCoordinateReferenceSystem(
    readRequiredProperty(datasetRecord, 'coordinateReferenceSystem', 'telemetryDataset'),
    'telemetryDataset.coordinateReferenceSystem',
  )
  assertMatchingCoordinateSystems(
    coordinateReferenceSystem,
    bounds.coordinateReferenceSystem,
    'telemetryDataset.bounds.coordinateReferenceSystem',
  )

  const currentTime = resolveCurrentTime(options)
  const source = normalizeDataSource(
    readRequiredProperty(datasetRecord, 'source', 'telemetryDataset'),
    'telemetryDataset.source',
    currentTime,
  )
  const telemetryPath = 'telemetryDataset.telemetry'
  const telemetryRecord = expectRecord(
    readRequiredProperty(datasetRecord, 'telemetry', 'telemetryDataset'),
    telemetryPath,
  )
  const rawFields = expectArray(
    readRequiredProperty(telemetryRecord, 'fields', telemetryPath),
    `${telemetryPath}.fields`,
  )

  if (rawFields.length === 0) {
    fail('INVALID_VALUE', `${telemetryPath}.fields`, 'Telemetry metadata requires at least one field.')
  }

  const fields = rawFields.map((field, fieldIndex) => (
    normalizeTelemetryField(field, `${telemetryPath}.fields[${fieldIndex}]`)
  ))
  const fieldsByName = new Map<string, TelemetryFieldMetadata>()

  for (const field of fields) {
    if (fieldsByName.has(field.fieldName)) {
      fail('INVALID_VALUE', `${telemetryPath}.fields`, `Duplicate telemetry field: ${field.fieldName}.`)
    }

    fieldsByName.set(field.fieldName, field)
  }

  const rawSamples = expectArray(
    readRequiredProperty(telemetryRecord, 'samples', telemetryPath),
    `${telemetryPath}.samples`,
  )
  const samples = rawSamples.map((sample, sampleIndex) => (
    normalizeTelemetrySample(
      sample,
      `${telemetryPath}.samples[${sampleIndex}]`,
      fieldsByName,
      coordinateReferenceSystem,
      bounds,
      Date.parse(source.freshness.observedAt),
    )
  ))
  const sampleIds = new Set<string>()

  for (const sample of samples) {
    if (sampleIds.has(sample.sampleId)) {
      fail('INVALID_VALUE', `${telemetryPath}.samples`, `Duplicate telemetry sample: ${sample.sampleId}.`)
    }

    sampleIds.add(sample.sampleId)
  }

  return {
    kind: readRequiredLiteral(datasetRecord, 'kind', ['telemetry'] as const, 'telemetryDataset'),
    streamId: readRequiredString(datasetRecord, 'streamId', 'telemetryDataset'),
    bounds,
    coordinateReferenceSystem,
    telemetry: {
      format: readRequiredLiteral(telemetryRecord, 'format', ['telemetry'] as const, telemetryPath),
      schemaVersion: readRequiredString(telemetryRecord, 'schemaVersion', telemetryPath),
      fields,
      samples,
    },
    source,
  }
}

function normalizeWeatherVariable(value: unknown, path: string): WeatherVariableMetadata {
  const variableRecord = expectRecord(value, path)
  const uncertainty = readRequiredNumber(variableRecord, 'uncertainty', path)

  if (uncertainty < 0) {
    fail('INVALID_VALUE', `${path}.uncertainty`, 'Weather variable uncertainty cannot be negative.')
  }

  return {
    fieldName: readRequiredString(variableRecord, 'fieldName', path),
    displayName: readRequiredString(variableRecord, 'displayName', path),
    unit: readRequiredString(variableRecord, 'unit', path),
    uncertainty,
  }
}

function normalizeWeatherFieldSemantics(
  value: unknown,
  path: string,
): WeatherGridFieldSemantics {
  if (value !== 'grid-cell-average' && value !== 'interpolated-estimate') {
    fail(
      'UNSUPPORTED_WEATHER_CLAIM',
      path,
      'Weather grids must be identified as cell averages or interpolated estimates.',
    )
  }

  return value
}

function normalizeWeatherValues(
  value: unknown,
  path: string,
  variables: readonly WeatherVariableMetadata[],
  expectedCellCount: number,
): Readonly<Record<string, readonly (number | null)[]>> {
  const valuesRecord = expectRecord(value, path)
  const variablesByName = new Map(variables.map((variable) => [variable.fieldName, variable]))
  const normalizedValues: Record<string, readonly (number | null)[]> = {}

  for (const fieldName of Object.keys(valuesRecord)) {
    if (!variablesByName.has(fieldName)) {
      fail('INVALID_VALUE', `${path}.${fieldName}`, 'Weather values must use declared variables only.')
    }
  }

  for (const variable of variables) {
    const variablePath = `${path}.${variable.fieldName}`
    if (!Object.hasOwn(valuesRecord, variable.fieldName)) {
      fail('MISSING_REQUIRED', variablePath, 'Every weather variable requires a grid value array.')
    }

    const rawGridValues = expectArray(valuesRecord[variable.fieldName], variablePath)
    if (rawGridValues.length !== expectedCellCount) {
      fail('INVALID_VALUE', variablePath, `${variablePath} must contain exactly ${expectedCellCount} cells.`)
    }

    normalizedValues[variable.fieldName] = rawGridValues.map((gridValue, gridValueIndex) => {
      if (gridValue === null) {
        return null
      }

      return expectFiniteNumber(gridValue, `${variablePath}[${gridValueIndex}]`)
    })
  }

  return normalizedValues
}

export function normalizeWeatherFieldDataset(
  value: unknown,
  options: NormalizationOptions = {},
): WeatherFieldDataset {
  const datasetRecord = expectRecord(value, 'weatherField')
  const bounds = normalizeSpatialBounds(
    readRequiredProperty(datasetRecord, 'bounds', 'weatherField'),
    'weatherField.bounds',
  )
  const coordinateReferenceSystem = normalizeCoordinateReferenceSystem(
    readRequiredProperty(datasetRecord, 'coordinateReferenceSystem', 'weatherField'),
    'weatherField.coordinateReferenceSystem',
  )
  assertMatchingCoordinateSystems(
    coordinateReferenceSystem,
    bounds.coordinateReferenceSystem,
    'weatherField.bounds.coordinateReferenceSystem',
  )

  const source = normalizeDataSource(
    readRequiredProperty(datasetRecord, 'source', 'weatherField'),
    'weatherField.source',
    resolveCurrentTime(options),
  )
  const gridPath = 'weatherField.grid'
  const gridRecord = expectRecord(
    readRequiredProperty(datasetRecord, 'grid', 'weatherField'),
    gridPath,
  )
  const rows = readRequiredNumber(gridRecord, 'rows', gridPath)
  const columns = readRequiredNumber(gridRecord, 'columns', gridPath)

  if (!Number.isSafeInteger(rows) || rows <= 0 || !Number.isSafeInteger(columns) || columns <= 0) {
    fail('INVALID_VALUE', gridPath, 'Weather grid rows and columns must be positive safe integers.')
  }

  const expectedCellCount = rows * columns
  if (!Number.isSafeInteger(expectedCellCount)) {
    fail('INVALID_VALUE', gridPath, 'Weather grid cell count exceeds the safe integer range.')
  }

  const origin = normalizeSpatialPosition(
    readRequiredProperty(gridRecord, 'origin', gridPath),
    coordinateReferenceSystem,
    `${gridPath}.origin`,
  )
  const columnStep = readRequiredNumber(gridRecord, 'columnStep', gridPath)
  const rowStep = readRequiredNumber(gridRecord, 'rowStep', gridPath)

  if (columnStep === 0 || rowStep === 0) {
    fail('INVALID_VALUE', gridPath, 'Weather grid row and column steps cannot be zero.')
  }

  const oppositeCorner = normalizeSpatialPosition(
    [
      origin[0] + columnStep * (columns - 1),
      origin[1] + rowStep * (rows - 1),
    ],
    coordinateReferenceSystem,
    `${gridPath}.oppositeCorner`,
  )
  assertPositionInsideBounds(origin, bounds, `${gridPath}.origin`)
  assertPositionInsideBounds(oppositeCorner, bounds, `${gridPath}.oppositeCorner`)

  const horizontalResolutionMeters = readRequiredNumber(
    gridRecord,
    'horizontalResolutionMeters',
    gridPath,
  )
  const temporalResolutionSeconds = readRequiredNumber(
    gridRecord,
    'temporalResolutionSeconds',
    gridPath,
  )
  if (horizontalResolutionMeters <= 0 || temporalResolutionSeconds <= 0) {
    fail('INVALID_VALUE', gridPath, 'Weather grid spatial and temporal resolution must be greater than zero.')
  }

  const fieldSemantics = normalizeWeatherFieldSemantics(
    readRequiredProperty(gridRecord, 'fieldSemantics', gridPath),
    `${gridPath}.fieldSemantics`,
  )
  const supportsMicroScaleRealtime = readRequiredBoolean(
    gridRecord,
    'supportsMicroScaleRealtime',
    gridPath,
  )
  if (supportsMicroScaleRealtime) {
    fail(
      'UNSUPPORTED_WEATHER_CLAIM',
      `${gridPath}.supportsMicroScaleRealtime`,
      'A weather grid cannot claim micro-scale real-time capability.',
    )
  }

  const rawVariables = expectArray(
    readRequiredProperty(gridRecord, 'variables', gridPath),
    `${gridPath}.variables`,
  )
  if (rawVariables.length === 0) {
    fail('INVALID_VALUE', `${gridPath}.variables`, 'Weather grids require at least one variable.')
  }

  const variables = rawVariables.map((variable, variableIndex) => (
    normalizeWeatherVariable(variable, `${gridPath}.variables[${variableIndex}]`)
  ))
  const variableNames = new Set<string>()

  for (const variable of variables) {
    if (variableNames.has(variable.fieldName)) {
      fail('INVALID_VALUE', `${gridPath}.variables`, `Duplicate weather variable: ${variable.fieldName}.`)
    }

    variableNames.add(variable.fieldName)
  }

  return {
    kind: readRequiredLiteral(datasetRecord, 'kind', ['weather-field'] as const, 'weatherField'),
    fieldId: readRequiredString(datasetRecord, 'fieldId', 'weatherField'),
    validAt: readRequiredTimestamp(datasetRecord, 'validAt', 'weatherField'),
    bounds,
    coordinateReferenceSystem,
    grid: {
      format: readRequiredLiteral(gridRecord, 'format', ['weather-grid'] as const, gridPath),
      rows,
      columns,
      origin,
      columnStep,
      rowStep,
      horizontalResolutionMeters,
      temporalResolutionSeconds,
      fieldSemantics,
      supportsMicroScaleRealtime: false,
      variables,
    },
    values: normalizeWeatherValues(
      readRequiredProperty(datasetRecord, 'values', 'weatherField'),
      'weatherField.values',
      variables,
      expectedCellCount,
    ),
    source,
  }
}

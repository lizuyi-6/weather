export type WeatherStatus =
  | "clear"
  | "partly-cloudy"
  | "cloudy"
  | "rain"
  | "heavy-rain"
  | "fog"
  | "thunderstorm"
  | "unknown";

export interface WeatherPoint {
  timestamp: string;
  temperature: number | null;
  windSpeed: number | null;
  windDirection?: number | null;
  windGust: number | null;
  precipitation: number | null;
  humidity: number | null;
  visibility: number | null;
  status: WeatherStatus | null;
  windProfile?: readonly WindLayerPoint[];
  diagnostics?: WeatherDiagnostics;
}

export interface WindLayerPoint {
  heightMeters: number;
  speed: number | null;
  direction: number | null;
}

export interface WeatherDiagnostics {
  surfacePressurePascals: number | null;
  qnhHectopascals: number | null;
  lowCloudFraction: number | null;
  middleCloudFraction: number | null;
  highCloudFraction: number | null;
  totalCloudFraction: number | null;
  baseReflectivityDbz: number | null;
  maximumReflectivityDbz: number | null;
  convectiveAvailablePotentialEnergy: number | null;
  dustConcentrationMicrogramsPerCubicMeter: number | null;
}

export interface DeviceProfile {
  id: string;
  name: string;
  maxWind: number;
  maxGust: number;
  precipitationLimit: number;
  temperatureMin: number;
  temperatureMax: number;
  visibilityMin: number;
  thresholdMargin: number;
}

export interface Mission {
  location: string;
  desiredStart: string;
  operationDurationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  taskType: string;
  deviceProfile: DeviceProfile;
}

export type RiskState = "safe" | "caution" | "blocked" | "unknown";

export interface RiskEvidence {
  metric: string;
  label: string;
  actual: number | string | null;
  unit: string;
  threshold: number | string | null;
  outcome: RiskState;
  message: string;
}

export interface RiskPoint {
  timestamp: string;
  validTo: string;
  state: RiskState;
  score: number | null;
  hardBlocks: string[];
  warnings: string[];
  evidence: RiskEvidence[];
}

export interface OperationWindow {
  id: string;
  operationStart: string;
  operationEnd: string;
  protectedStart: string;
  protectedEnd: string;
  state: "safe" | "caution";
  maximumScore: number;
  averageScore: number;
  cautionHours: number;
  trendDelta: number;
  reasons: string[];
  evidence: RiskEvidence[];
}

export type MissionValidationErrorCode =
  | "invalid-mission"
  | "invalid-desired-start"
  | "invalid-operation-duration"
  | "invalid-buffer-before"
  | "invalid-buffer-after"
  | "invalid-device-profile"
  | "invalid-max-wind"
  | "invalid-max-gust"
  | "invalid-precipitation-limit"
  | "invalid-temperature-minimum"
  | "invalid-temperature-maximum"
  | "invalid-temperature-range"
  | "invalid-visibility-minimum"
  | "invalid-threshold-margin";

export interface MissionValidationError {
  scope: "mission";
  code: MissionValidationErrorCode;
  field: string;
  message: string;
}

export type WeatherPointValidationErrorCode =
  | "invalid-weather-timestamp"
  | "duplicate-weather-timestamp";

export interface WeatherPointValidationError {
  scope: "weather";
  code: WeatherPointValidationErrorCode;
  field: "timestamp";
  message: string;
  pointIndexes: number[];
  timestamp: string | null;
}

export type DomainValidationError =
  | MissionValidationError
  | WeatherPointValidationError;

export interface WeatherPointNormalizationResult {
  weatherPoints: WeatherPoint[];
  validationErrors: WeatherPointValidationError[];
}

export interface WindowSelection {
  primary: OperationWindow | null;
  alternatives: OperationWindow[];
  blockedSummary: string[];
  nextSearchSuggestion: string | null;
  validationErrors?: DomainValidationError[];
}

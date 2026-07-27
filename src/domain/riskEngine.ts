import type {
  DeviceProfile,
  RiskEvidence,
  RiskPoint,
  RiskState,
  WeatherPoint,
  WeatherPointNormalizationResult,
  WeatherStatus,
} from "./model";

const ONE_HOUR_MILLISECONDS = 60 * 60 * 1_000;
const MAX_NON_BLOCKED_SCORE = 99;
const ZONED_ISO_TIMESTAMP_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|([+-])(\d{2}):(\d{2}))$/;
const SUPPORTED_WEATHER_STATUSES = new Set<string>([
  "clear",
  "partly-cloudy",
  "cloudy",
  "rain",
  "heavy-rain",
  "fog",
  "thunderstorm",
  "unknown",
]);

type UpperLimitBlockingComparison = "greater-than" | "greater-than-or-equal";

interface MetricAssessment {
  evidence: RiskEvidence;
  score: number;
}

interface UpperLimitMetricConfiguration {
  metric: string;
  label: string;
  unit: string;
  hardLimit: number;
  cautionThreshold: number;
  blockingComparison: UpperLimitBlockingComparison;
  hardLimitMayBeZero: boolean;
}

interface IndexedWeatherPoint {
  weatherPoint: WeatherPoint;
  pointIndex: number;
  timestampMilliseconds: number;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function getDaysInMonth(year: number, month: number): number {
  const daysByMonth = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return daysByMonth[month - 1] ?? 0;
}

export function parseZonedIsoTimestamp(timestamp: unknown): number | null {
  if (typeof timestamp !== "string") {
    return null;
  }

  const timestampMatch = ZONED_ISO_TIMESTAMP_PATTERN.exec(timestamp);

  if (!timestampMatch) {
    return null;
  }

  const year = Number(timestampMatch[1]);
  const month = Number(timestampMatch[2]);
  const day = Number(timestampMatch[3]);
  const hour = Number(timestampMatch[4]);
  const minute = Number(timestampMatch[5]);
  const second = Number(timestampMatch[6] ?? "0");
  const offsetHour = Number(timestampMatch[10] ?? "0");
  const offsetMinute = Number(timestampMatch[11] ?? "0");
  const calendarValuesAreValid = month >= 1
    && month <= 12
    && day >= 1
    && day <= getDaysInMonth(year, month)
    && hour >= 0
    && hour <= 23
    && minute >= 0
    && minute <= 59
    && second >= 0
    && second <= 59;
  const offsetIsValid = offsetHour <= 14
    && offsetMinute <= 59
    && (offsetHour < 14 || offsetMinute === 0);

  if (!calendarValuesAreValid || !offsetIsValid) {
    return null;
  }

  const timestampMilliseconds = Date.parse(timestamp);
  return Number.isFinite(timestampMilliseconds) ? timestampMilliseconds : null;
}

export function normalizeWeatherPoints(
  weatherPoints: readonly WeatherPoint[],
): WeatherPointNormalizationResult {
  const indexedPointsByTimestamp = new Map<number, IndexedWeatherPoint[]>();
  const validationErrors: WeatherPointNormalizationResult["validationErrors"] = [];

  weatherPoints.forEach((weatherPoint, pointIndex) => {
    const runtimeWeatherPoint = weatherPoint as Partial<WeatherPoint> | null | undefined;
    const runtimeTimestamp = runtimeWeatherPoint?.timestamp;
    const timestampMilliseconds = parseZonedIsoTimestamp(runtimeTimestamp);

    if (timestampMilliseconds === null || !runtimeWeatherPoint) {
      validationErrors.push({
        scope: "weather",
        code: "invalid-weather-timestamp",
        field: "timestamp",
        message: `第 ${pointIndex + 1} 个天气点的时间戳必须是带 Z 或时区偏移的有效 ISO 时间。`,
        pointIndexes: [pointIndex],
        timestamp: typeof runtimeTimestamp === "string" ? runtimeTimestamp : null,
      });
      return;
    }

    const indexedWeatherPoint: IndexedWeatherPoint = {
      weatherPoint: runtimeWeatherPoint as WeatherPoint,
      pointIndex,
      timestampMilliseconds,
    };
    const pointsAtTimestamp = indexedPointsByTimestamp.get(timestampMilliseconds) ?? [];
    pointsAtTimestamp.push(indexedWeatherPoint);
    indexedPointsByTimestamp.set(timestampMilliseconds, pointsAtTimestamp);
  });

  const normalizedWeatherPoints: IndexedWeatherPoint[] = [];

  for (const [timestampMilliseconds, pointsAtTimestamp] of indexedPointsByTimestamp) {
    if (pointsAtTimestamp.length > 1) {
      const duplicateTimestamp = new Date(timestampMilliseconds).toISOString();
      validationErrors.push({
        scope: "weather",
        code: "duplicate-weather-timestamp",
        field: "timestamp",
        message: `天气数据在 ${duplicateTimestamp} 存在重复时间戳，相关点已全部排除。`,
        pointIndexes: pointsAtTimestamp.map(({ pointIndex }) => pointIndex),
        timestamp: duplicateTimestamp,
      });
      continue;
    }

    const normalizedWeatherPoint = pointsAtTimestamp[0];
    if (normalizedWeatherPoint) {
      normalizedWeatherPoints.push(normalizedWeatherPoint);
    }
  }

  normalizedWeatherPoints.sort((leftPoint, rightPoint) =>
    leftPoint.timestampMilliseconds - rightPoint.timestampMilliseconds
    || leftPoint.pointIndex - rightPoint.pointIndex,
  );

  return {
    weatherPoints: normalizedWeatherPoints.map(({ weatherPoint }) => weatherPoint),
    validationErrors,
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeMargin(thresholdMargin: number): number {
  if (!Number.isFinite(thresholdMargin)) {
    return 0;
  }

  return clamp(thresholdMargin, 0, 0.95);
}

function createMissingEvidence(
  metric: string,
  label: string,
  unit: string,
  threshold: number | string | null,
): MetricAssessment {
  return {
    evidence: {
      metric,
      label,
      actual: null,
      unit,
      threshold,
      outcome: "unknown",
      message: `${label}数据缺失，无法完成安全判断。`,
    },
    score: 0,
  };
}

function createInvalidEvidence(
  metric: string,
  label: string,
  actual: number | string | null,
  unit: string,
  threshold: number | string | null,
  message: string,
): MetricAssessment {
  return {
    evidence: {
      metric,
      label,
      actual,
      unit,
      threshold,
      outcome: "unknown",
      message,
    },
    score: 0,
  };
}

function calculateUpperLimitScore(actual: number, hardLimit: number): number {
  if (hardLimit <= 0) {
    return actual > hardLimit ? 100 : 0;
  }

  return clamp(Math.round((actual / hardLimit) * 80), 0, MAX_NON_BLOCKED_SCORE);
}

function exceedsConfiguredUpperLimit(
  actual: number,
  hardLimit: number,
  blockingComparison: UpperLimitBlockingComparison,
): boolean {
  return blockingComparison === "greater-than-or-equal"
    ? actual >= hardLimit
    : actual > hardLimit;
}

function assessUpperLimitMetric(
  actual: number | null | undefined,
  configuration: UpperLimitMetricConfiguration,
): MetricAssessment {
  const {
    metric,
    label,
    unit,
    hardLimit,
    cautionThreshold,
    blockingComparison,
    hardLimitMayBeZero,
  } = configuration;
  const hardLimitIsValid = Number.isFinite(hardLimit)
    && (hardLimitMayBeZero ? hardLimit >= 0 : hardLimit > 0);

  if (!hardLimitIsValid) {
    return createInvalidEvidence(
      metric,
      label,
      typeof actual === "number" && Number.isFinite(actual) ? actual : null,
      unit,
      Number.isFinite(hardLimit) ? hardLimit : null,
      `${label}设备阈值无效，无法完成安全判断。`,
    );
  }

  if (actual === null || actual === undefined) {
    return createMissingEvidence(metric, label, unit, hardLimit);
  }

  if (!Number.isFinite(actual)) {
    return createInvalidEvidence(
      metric,
      label,
      null,
      unit,
      hardLimit,
      `${label}数据不是有限数值，无法完成安全判断。`,
    );
  }

  if (actual < 0) {
    return createInvalidEvidence(
      metric,
      label,
      actual,
      unit,
      hardLimit,
      `${label}不能为负值，当前数据无法用于安全判断。`,
    );
  }

  if (exceedsConfiguredUpperLimit(actual, hardLimit, blockingComparison)) {
    const limitRelationship = blockingComparison === "greater-than-or-equal"
      ? "达到或超过"
      : "超过";
    return {
      evidence: {
        metric,
        label,
        actual,
        unit,
        threshold: hardLimit,
        outcome: "blocked",
        message: `${label} ${actual} ${unit} ${limitRelationship}设备上限 ${hardLimit} ${unit}。`,
      },
      score: 100,
    };
  }

  const hasCautionRange = hardLimit > 0 && cautionThreshold < hardLimit;
  const isNearLimit = hasCautionRange && actual >= cautionThreshold;

  return {
    evidence: {
      metric,
      label,
      actual,
      unit,
      threshold: isNearLimit ? cautionThreshold : hardLimit,
      outcome: isNearLimit ? "caution" : "safe",
      message: isNearLimit
        ? `${label} ${actual} ${unit} 接近设备上限 ${hardLimit} ${unit}。`
        : `${label}处于设备限制范围内。`,
    },
    score: calculateUpperLimitScore(actual, hardLimit),
  };
}

function assessTemperature(
  temperature: number | null | undefined,
  profile: DeviceProfile,
  normalizedMargin: number,
): MetricAssessment {
  const acceptableRange = `${profile.temperatureMin} to ${profile.temperatureMax}`;
  const temperatureRangeIsValid = Number.isFinite(profile.temperatureMin)
    && Number.isFinite(profile.temperatureMax)
    && profile.temperatureMin < profile.temperatureMax;

  if (!temperatureRangeIsValid) {
    return createInvalidEvidence(
      "temperature",
      "气温",
      typeof temperature === "number" && Number.isFinite(temperature) ? temperature : null,
      "°C",
      acceptableRange,
      "气温设备范围无效，无法完成安全判断。",
    );
  }

  if (temperature === null || temperature === undefined) {
    return createMissingEvidence("temperature", "气温", "°C", acceptableRange);
  }

  if (!Number.isFinite(temperature)) {
    return createInvalidEvidence(
      "temperature",
      "气温",
      null,
      "°C",
      acceptableRange,
      "气温数据不是有限数值，无法完成安全判断。",
    );
  }

  if (temperature < profile.temperatureMin || temperature > profile.temperatureMax) {
    return {
      evidence: {
        metric: "temperature",
        label: "气温",
        actual: temperature,
        unit: "°C",
        threshold: acceptableRange,
        outcome: "blocked",
        message: `气温 ${temperature} °C 超出设备工作范围 ${acceptableRange} °C。`,
      },
      score: 100,
    };
  }

  const temperatureRange = Math.max(0, profile.temperatureMax - profile.temperatureMin);
  const cautionDistance = temperatureRange * normalizedMargin;
  const distanceToNearestLimit = Math.min(
    temperature - profile.temperatureMin,
    profile.temperatureMax - temperature,
  );
  const isNearLimit = cautionDistance > 0
    ? distanceToNearestLimit <= cautionDistance
    : distanceToNearestLimit === 0;
  const normalizedDistance = temperatureRange > 0
    ? distanceToNearestLimit / (temperatureRange / 2)
    : 0;

  return {
    evidence: {
      metric: "temperature",
      label: "气温",
      actual: temperature,
      unit: "°C",
      threshold: acceptableRange,
      outcome: isNearLimit ? "caution" : "safe",
      message: isNearLimit
        ? `气温 ${temperature} °C 接近设备工作边界 ${acceptableRange} °C。`
        : "气温处于设备工作范围内。",
    },
    score: clamp(Math.round((1 - normalizedDistance) * 80), 0, MAX_NON_BLOCKED_SCORE),
  };
}

function assessVisibility(
  visibility: number | null | undefined,
  profile: DeviceProfile,
  normalizedMargin: number,
): MetricAssessment {
  if (!Number.isFinite(profile.visibilityMin) || profile.visibilityMin <= 0) {
    return createInvalidEvidence(
      "visibility",
      "能见度",
      typeof visibility === "number" && Number.isFinite(visibility) ? visibility : null,
      "m",
      Number.isFinite(profile.visibilityMin) ? profile.visibilityMin : null,
      "能见度设备下限无效，无法完成安全判断。",
    );
  }

  if (visibility === null || visibility === undefined) {
    return createMissingEvidence("visibility", "能见度", "m", profile.visibilityMin);
  }

  if (!Number.isFinite(visibility)) {
    return createInvalidEvidence(
      "visibility",
      "能见度",
      null,
      "m",
      profile.visibilityMin,
      "能见度数据不是有限数值，无法完成安全判断。",
    );
  }

  if (visibility < 0) {
    return createInvalidEvidence(
      "visibility",
      "能见度",
      visibility,
      "m",
      profile.visibilityMin,
      "能见度不能为负值，当前数据无法用于安全判断。",
    );
  }

  if (visibility < profile.visibilityMin) {
    return {
      evidence: {
        metric: "visibility",
        label: "能见度",
        actual: visibility,
        unit: "m",
        threshold: profile.visibilityMin,
        outcome: "blocked",
        message: `能见度 ${visibility} m 低于设备下限 ${profile.visibilityMin} m。`,
      },
      score: 100,
    };
  }

  const cautionThreshold = profile.visibilityMin * (1 + normalizedMargin);
  const isNearMinimum = visibility <= cautionThreshold;
  const score = visibility <= 0
    ? MAX_NON_BLOCKED_SCORE
    : clamp(Math.round((profile.visibilityMin / visibility) * 80), 0, MAX_NON_BLOCKED_SCORE);

  return {
    evidence: {
      metric: "visibility",
      label: "能见度",
      actual: visibility,
      unit: "m",
      threshold: profile.visibilityMin,
      outcome: isNearMinimum ? "caution" : "safe",
      message: isNearMinimum
        ? `能见度 ${visibility} m 接近设备下限 ${profile.visibilityMin} m。`
        : "能见度满足设备限制。",
    },
    score,
  };
}

function assessWeatherStatus(
  weatherStatus: WeatherStatus | null | undefined,
): MetricAssessment {
  if (
    weatherStatus === null
    || weatherStatus === undefined
    || weatherStatus === "unknown"
    || !SUPPORTED_WEATHER_STATUSES.has(weatherStatus)
  ) {
    const statusDescription = weatherStatus === null || weatherStatus === undefined
      ? "天气现象数据缺失，无法完成安全判断。"
      : `天气现象状态“${weatherStatus}”未知，无法完成安全判断。`;
    return createInvalidEvidence(
      "status",
      "天气现象",
      typeof weatherStatus === "string" ? weatherStatus : null,
      "",
      "非雷暴且状态可用",
      statusDescription,
    );
  }

  if (weatherStatus === "thunderstorm") {
    return {
      evidence: {
        metric: "status",
        label: "天气现象",
        actual: weatherStatus,
        unit: "",
        threshold: "禁止雷暴",
        outcome: "blocked",
        message: "雷暴天气触发硬限制，禁止执行任务。",
      },
      score: 100,
    };
  }

  const cautionScoreByStatus: Partial<Record<WeatherStatus, number>> = {
    fog: 75,
    "heavy-rain": 85,
  };
  const cautionScore = cautionScoreByStatus[weatherStatus];

  if (cautionScore !== undefined) {
    return {
      evidence: {
        metric: "status",
        label: "天气现象",
        actual: weatherStatus,
        unit: "",
        threshold: "雾或大雨需谨慎",
        outcome: "caution",
        message: `${weatherStatus === "fog" ? "雾" : "大雨"}天气需要谨慎评估。`,
      },
      score: cautionScore,
    };
  }

  return {
    evidence: {
      metric: "status",
      label: "天气现象",
      actual: weatherStatus,
      unit: "",
      threshold: "禁止雷暴",
      outcome: "safe",
      message: "天气现象未触发限制。",
    },
    score: weatherStatus === "rain" ? 30 : 0,
  };
}

function determineValidTo(
  timestamp: string,
  nextTimestamp: string | undefined,
  previousTimestamp: string | undefined,
): string {
  const timestampMilliseconds = Date.parse(timestamp);
  if (!Number.isFinite(timestampMilliseconds)) return timestamp;

  const nextTimestampMilliseconds = nextTimestamp ? Date.parse(nextTimestamp) : Number.NaN;
  if (
    Number.isFinite(nextTimestampMilliseconds)
    && nextTimestampMilliseconds > timestampMilliseconds
  ) {
    return new Date(nextTimestampMilliseconds).toISOString();
  }

  const previousTimestampMilliseconds = previousTimestamp
    ? Date.parse(previousTimestamp)
    : Number.NaN;
  const previousIntervalMilliseconds = timestampMilliseconds - previousTimestampMilliseconds;
  const inferredIntervalMilliseconds = Number.isFinite(previousIntervalMilliseconds)
    && previousIntervalMilliseconds > 0
    ? previousIntervalMilliseconds
    : ONE_HOUR_MILLISECONDS;

  return new Date(timestampMilliseconds + inferredIntervalMilliseconds).toISOString();
}

function evaluateRiskPoint(
  weatherPoint: WeatherPoint,
  profile: DeviceProfile,
  nextTimestamp: string | undefined,
  previousTimestamp: string | undefined,
): RiskPoint {
  const normalizedMargin = normalizeMargin(profile.thresholdMargin);
  const windCautionRatio = Math.min(0.8, 1 - normalizedMargin);
  const standardCautionRatio = 1 - normalizedMargin;
  const assessments: MetricAssessment[] = [
    assessUpperLimitMetric(
      weatherPoint.windSpeed,
      {
        metric: "windSpeed",
        label: "持续风速",
        unit: "m/s",
        hardLimit: profile.maxWind,
        cautionThreshold: profile.maxWind * windCautionRatio,
        blockingComparison: "greater-than-or-equal",
        hardLimitMayBeZero: false,
      },
    ),
    assessUpperLimitMetric(
      weatherPoint.windGust,
      {
        metric: "windGust",
        label: "阵风",
        unit: "m/s",
        hardLimit: profile.maxGust,
        cautionThreshold: profile.maxGust * standardCautionRatio,
        blockingComparison: "greater-than-or-equal",
        hardLimitMayBeZero: false,
      },
    ),
    assessUpperLimitMetric(
      weatherPoint.precipitation,
      {
        metric: "precipitation",
        label: "小时降水",
        unit: "mm/h",
        hardLimit: profile.precipitationLimit,
        cautionThreshold: profile.precipitationLimit * standardCautionRatio,
        blockingComparison: "greater-than",
        hardLimitMayBeZero: true,
      },
    ),
    assessTemperature(weatherPoint.temperature, profile, normalizedMargin),
    assessVisibility(weatherPoint.visibility, profile, normalizedMargin),
    assessWeatherStatus(weatherPoint.status),
  ];
  const hardBlocks = assessments
    .filter(({ evidence }) => evidence.outcome === "blocked")
    .map(({ evidence }) => evidence.message);
  const cautionWarnings = assessments
    .filter(({ evidence }) => evidence.outcome === "caution")
    .map(({ evidence }) => evidence.message);
  const missingWarnings = assessments
    .filter(({ evidence }) => evidence.outcome === "unknown")
    .map(({ evidence }) => evidence.message);
  const state: RiskState = hardBlocks.length > 0
    ? "blocked"
    : missingWarnings.length > 0
      ? "unknown"
      : cautionWarnings.length > 0
        ? "caution"
        : "safe";
  const score = state === "blocked"
    ? 100
    : state === "unknown"
      ? null
      : Math.max(...assessments.map((assessment) => assessment.score), 0);

  return {
    timestamp: weatherPoint.timestamp,
    validTo: determineValidTo(
      weatherPoint.timestamp,
      nextTimestamp,
      previousTimestamp,
    ),
    state,
    score,
    hardBlocks,
    warnings: [...cautionWarnings, ...missingWarnings],
    evidence: assessments.map(({ evidence }) => evidence),
  };
}

export function evaluateRiskPoints(
  weatherPoints: readonly WeatherPoint[],
  profile: DeviceProfile,
): RiskPoint[] {
  const normalizationResult = normalizeWeatherPoints(weatherPoints);
  return normalizationResult.weatherPoints.map((weatherPoint, weatherPointIndex, normalizedPoints) =>
    evaluateRiskPoint(
      weatherPoint,
      profile,
      normalizedPoints[weatherPointIndex + 1]?.timestamp,
      normalizedPoints[weatherPointIndex - 1]?.timestamp,
    ),
  );
}

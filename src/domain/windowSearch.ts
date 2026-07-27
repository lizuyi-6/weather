import type {
  DeviceProfile,
  Mission,
  MissionValidationError,
  OperationWindow,
  RiskEvidence,
  RiskPoint,
  WeatherPoint,
  WindowSelection,
} from "./model";
import {
  evaluateRiskPoints,
  normalizeWeatherPoints,
  parseZonedIsoTimestamp,
} from "./riskEngine";

const ONE_MINUTE_MILLISECONDS = 60 * 1_000;
const ONE_HOUR_MILLISECONDS = 60 * ONE_MINUTE_MILLISECONDS;
const DEFAULT_SEARCH_HORIZON_MILLISECONDS = 24 * ONE_HOUR_MILLISECONDS;
const MAXIMUM_ALTERNATIVES = 2;
const MAXIMUM_BLOCKED_SUMMARY_ITEMS = 3;

interface TimedRiskPoint {
  riskPoint: RiskPoint;
  startMilliseconds: number;
  endMilliseconds: number;
}

interface CoverageResult {
  coveredRiskPoints: TimedRiskPoint[];
  rejectionReasons: string[];
}

function roundForOutput(value: number): number {
  return Math.round(value * 100) / 100;
}

function createMissionValidationError(
  code: MissionValidationError["code"],
  field: string,
  message: string,
): MissionValidationError {
  return {
    scope: "mission",
    code,
    field,
    message,
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function validateMission(mission: Mission): MissionValidationError[] {
  const validationErrors: MissionValidationError[] = [];
  const runtimeMission = typeof mission === "object" && mission !== null
    ? mission as Partial<Mission>
    : null;

  if (!runtimeMission) {
    return [createMissionValidationError(
      "invalid-mission",
      "mission",
      "任务必须是有效对象。",
    )];
  }

  if (parseZonedIsoTimestamp(runtimeMission.desiredStart) === null) {
    validationErrors.push(createMissionValidationError(
      "invalid-desired-start",
      "desiredStart",
      "期望开始时间必须是带 Z 或时区偏移的有效 ISO 时间。",
    ));
  }

  if (
    !isFiniteNumber(runtimeMission.operationDurationMinutes)
    || runtimeMission.operationDurationMinutes <= 0
  ) {
    validationErrors.push(createMissionValidationError(
      "invalid-operation-duration",
      "operationDurationMinutes",
      "任务时长必须是有限正数。",
    ));
  }

  if (!isFiniteNumber(runtimeMission.bufferBeforeMinutes) || runtimeMission.bufferBeforeMinutes < 0) {
    validationErrors.push(createMissionValidationError(
      "invalid-buffer-before",
      "bufferBeforeMinutes",
      "任务前缓冲必须是有限非负数。",
    ));
  }

  if (!isFiniteNumber(runtimeMission.bufferAfterMinutes) || runtimeMission.bufferAfterMinutes < 0) {
    validationErrors.push(createMissionValidationError(
      "invalid-buffer-after",
      "bufferAfterMinutes",
      "任务后缓冲必须是有限非负数。",
    ));
  }

  const runtimeDeviceProfile = typeof runtimeMission.deviceProfile === "object"
    && runtimeMission.deviceProfile !== null
    ? runtimeMission.deviceProfile as Partial<DeviceProfile>
    : null;

  if (!runtimeDeviceProfile) {
    validationErrors.push(createMissionValidationError(
      "invalid-device-profile",
      "deviceProfile",
      "任务必须包含有效的设备限制配置。",
    ));
    return validationErrors;
  }

  if (!isFiniteNumber(runtimeDeviceProfile.maxWind) || runtimeDeviceProfile.maxWind <= 0) {
    validationErrors.push(createMissionValidationError(
      "invalid-max-wind",
      "deviceProfile.maxWind",
      "持续风速上限必须是有限正数。",
    ));
  }

  if (!isFiniteNumber(runtimeDeviceProfile.maxGust) || runtimeDeviceProfile.maxGust <= 0) {
    validationErrors.push(createMissionValidationError(
      "invalid-max-gust",
      "deviceProfile.maxGust",
      "阵风上限必须是有限正数。",
    ));
  }

  if (
    !isFiniteNumber(runtimeDeviceProfile.precipitationLimit)
    || runtimeDeviceProfile.precipitationLimit < 0
  ) {
    validationErrors.push(createMissionValidationError(
      "invalid-precipitation-limit",
      "deviceProfile.precipitationLimit",
      "降水上限必须是有限非负数。",
    ));
  }

  const temperatureMinimum = runtimeDeviceProfile.temperatureMin;
  const temperatureMaximum = runtimeDeviceProfile.temperatureMax;
  const temperatureMinimumIsFinite = isFiniteNumber(temperatureMinimum);
  const temperatureMaximumIsFinite = isFiniteNumber(temperatureMaximum);

  if (!temperatureMinimumIsFinite) {
    validationErrors.push(createMissionValidationError(
      "invalid-temperature-minimum",
      "deviceProfile.temperatureMin",
      "最低工作温度必须是有限数值。",
    ));
  }

  if (!temperatureMaximumIsFinite) {
    validationErrors.push(createMissionValidationError(
      "invalid-temperature-maximum",
      "deviceProfile.temperatureMax",
      "最高工作温度必须是有限数值。",
    ));
  }

  if (
    temperatureMinimumIsFinite
    && temperatureMaximumIsFinite
    && temperatureMinimum >= temperatureMaximum
  ) {
    validationErrors.push(createMissionValidationError(
      "invalid-temperature-range",
      "deviceProfile.temperatureRange",
      "最低工作温度必须小于最高工作温度。",
    ));
  }

  if (
    !isFiniteNumber(runtimeDeviceProfile.visibilityMin)
    || runtimeDeviceProfile.visibilityMin <= 0
  ) {
    validationErrors.push(createMissionValidationError(
      "invalid-visibility-minimum",
      "deviceProfile.visibilityMin",
      "能见度下限必须是有限正数。",
    ));
  }

  if (
    !isFiniteNumber(runtimeDeviceProfile.thresholdMargin)
    || runtimeDeviceProfile.thresholdMargin <= 0
    || runtimeDeviceProfile.thresholdMargin > 0.5
  ) {
    validationErrors.push(createMissionValidationError(
      "invalid-threshold-margin",
      "deviceProfile.thresholdMargin",
      "阈值裕度必须大于 0 且不超过 0.5。",
    ));
  }

  return validationErrors;
}

function createTimedRiskPoints(riskPoints: RiskPoint[]): TimedRiskPoint[] {
  return riskPoints.map((riskPoint) => {
    const startMilliseconds = parseZonedIsoTimestamp(riskPoint.timestamp);

    if (startMilliseconds === null) {
      throw new Error("Normalized risk points must have valid zoned ISO timestamps.");
    }

    return {
      riskPoint,
      startMilliseconds,
      endMilliseconds: startMilliseconds + ONE_HOUR_MILLISECONDS,
    };
  }).sort(
    (leftPoint, rightPoint) => leftPoint.startMilliseconds - rightPoint.startMilliseconds,
  );
}

function collectCoverage(
  timedRiskPoints: TimedRiskPoint[],
  protectedStartMilliseconds: number,
  protectedEndMilliseconds: number,
): CoverageResult {
  const overlappingRiskPoints = timedRiskPoints.filter(
    (timedRiskPoint) =>
      timedRiskPoint.startMilliseconds < protectedEndMilliseconds
      && timedRiskPoint.endMilliseconds > protectedStartMilliseconds,
  );

  if (overlappingRiskPoints.length === 0) {
    return {
      coveredRiskPoints: [],
      rejectionReasons: ["气象数据未覆盖完整保护区间。"],
    };
  }

  const rejectionReasons: string[] = [];
  let coveredUntilMilliseconds = protectedStartMilliseconds;

  if (overlappingRiskPoints[0].startMilliseconds > protectedStartMilliseconds) {
    rejectionReasons.push("气象数据未覆盖保护区间起点。");
  }

  for (const timedRiskPoint of overlappingRiskPoints) {
    if (timedRiskPoint.startMilliseconds > coveredUntilMilliseconds) {
      rejectionReasons.push("保护区间内存在气象数据缺口。");
      break;
    }

    coveredUntilMilliseconds = Math.max(
      coveredUntilMilliseconds,
      timedRiskPoint.endMilliseconds,
    );
  }

  if (coveredUntilMilliseconds < protectedEndMilliseconds) {
    rejectionReasons.push("气象数据未覆盖保护区间终点。");
  }

  for (const timedRiskPoint of overlappingRiskPoints) {
    if (timedRiskPoint.riskPoint.state === "blocked") {
      rejectionReasons.push(...timedRiskPoint.riskPoint.hardBlocks);
    } else if (timedRiskPoint.riskPoint.state === "unknown") {
      rejectionReasons.push(...timedRiskPoint.riskPoint.evidence
        .filter((evidence) => evidence.outcome === "unknown")
        .map((evidence) => evidence.message));
    }
  }

  return {
    coveredRiskPoints: overlappingRiskPoints,
    rejectionReasons: [...new Set(rejectionReasons)],
  };
}

function calculateOverlapHours(
  timedRiskPoint: TimedRiskPoint,
  protectedStartMilliseconds: number,
  protectedEndMilliseconds: number,
): number {
  const overlapStartMilliseconds = Math.max(
    timedRiskPoint.startMilliseconds,
    protectedStartMilliseconds,
  );
  const overlapEndMilliseconds = Math.min(
    timedRiskPoint.endMilliseconds,
    protectedEndMilliseconds,
  );

  return Math.max(0, overlapEndMilliseconds - overlapStartMilliseconds) / ONE_HOUR_MILLISECONDS;
}

function collectWindowEvidence(coveredRiskPoints: TimedRiskPoint[]): RiskEvidence[] {
  const worstRiskPoint = coveredRiskPoints.reduce((currentWorst, candidatePoint) => {
    return (candidatePoint.riskPoint.score ?? 100) > (currentWorst.riskPoint.score ?? 100)
      ? candidatePoint
      : currentWorst;
  });

  return [...worstRiskPoint.riskPoint.evidence];
}

function createOperationWindow(
  operationStartMilliseconds: number,
  operationEndMilliseconds: number,
  protectedStartMilliseconds: number,
  protectedEndMilliseconds: number,
  coveredRiskPoints: TimedRiskPoint[],
): OperationWindow {
  const weightedScoreTotal = coveredRiskPoints.reduce((total, timedRiskPoint) => {
    const overlapHours = calculateOverlapHours(
      timedRiskPoint,
      protectedStartMilliseconds,
      protectedEndMilliseconds,
    );
    return total + (timedRiskPoint.riskPoint.score ?? 0) * overlapHours;
  }, 0);
  const protectedDurationHours =
    (protectedEndMilliseconds - protectedStartMilliseconds) / ONE_HOUR_MILLISECONDS;
  const scores = coveredRiskPoints.map(({ riskPoint }) => riskPoint.score ?? 0);
  const cautionHours = coveredRiskPoints.reduce((total, timedRiskPoint) => {
    return timedRiskPoint.riskPoint.state === "caution"
      ? total + calculateOverlapHours(
        timedRiskPoint,
        protectedStartMilliseconds,
        protectedEndMilliseconds,
      )
      : total;
  }, 0);
  const warningReasons = coveredRiskPoints.flatMap(({ riskPoint }) => riskPoint.warnings);
  const firstScore = scores[0] ?? 0;
  const finalScore = scores.at(-1) ?? 0;
  const operationStart = new Date(operationStartMilliseconds).toISOString();

  return {
    id: `window-${operationStart}`,
    operationStart,
    operationEnd: new Date(operationEndMilliseconds).toISOString(),
    protectedStart: new Date(protectedStartMilliseconds).toISOString(),
    protectedEnd: new Date(protectedEndMilliseconds).toISOString(),
    state: cautionHours > 0 ? "caution" : "safe",
    maximumScore: Math.max(...scores, 0),
    averageScore: roundForOutput(weightedScoreTotal / protectedDurationHours),
    cautionHours: roundForOutput(cautionHours),
    trendDelta: finalScore - firstScore,
    reasons: [...new Set(warningReasons)],
    evidence: collectWindowEvidence(coveredRiskPoints),
  };
}

function compareWindows(
  leftWindow: OperationWindow,
  rightWindow: OperationWindow,
  desiredStartMilliseconds: number,
): number {
  const leftStartMilliseconds = Date.parse(leftWindow.operationStart);
  const rightStartMilliseconds = Date.parse(rightWindow.operationStart);
  const comparisons = [
    leftWindow.maximumScore - rightWindow.maximumScore,
    leftWindow.averageScore - rightWindow.averageScore,
    leftWindow.cautionHours - rightWindow.cautionHours,
    leftWindow.trendDelta - rightWindow.trendDelta,
    Math.abs(leftStartMilliseconds - desiredStartMilliseconds)
      - Math.abs(rightStartMilliseconds - desiredStartMilliseconds),
    leftStartMilliseconds - rightStartMilliseconds,
  ];

  return comparisons.find((comparison) => comparison !== 0) ?? 0;
}

function createCandidateStartTimes(
  timedRiskPoints: TimedRiskPoint[],
  desiredStartMilliseconds: number,
  operationDurationMilliseconds: number,
  bufferBeforeMilliseconds: number,
  bufferAfterMilliseconds: number,
): number[] {
  const searchEndMilliseconds = desiredStartMilliseconds + DEFAULT_SEARCH_HORIZON_MILLISECONDS;
  const hourlyBoundaries = new Set<number>();
  const candidateStartTimes = new Set<number>([desiredStartMilliseconds]);

  for (const timedRiskPoint of timedRiskPoints) {
    hourlyBoundaries.add(timedRiskPoint.startMilliseconds);
    hourlyBoundaries.add(timedRiskPoint.endMilliseconds);
    candidateStartTimes.add(timedRiskPoint.startMilliseconds);
  }

  for (const hourlyBoundary of hourlyBoundaries) {
    candidateStartTimes.add(hourlyBoundary + bufferBeforeMilliseconds);
    candidateStartTimes.add(
      hourlyBoundary - operationDurationMilliseconds - bufferAfterMilliseconds,
    );
  }

  return [...candidateStartTimes]
    .filter((candidateStartMilliseconds) =>
      candidateStartMilliseconds >= desiredStartMilliseconds
      && candidateStartMilliseconds <= searchEndMilliseconds,
    )
    .sort((leftStart, rightStart) => leftStart - rightStart);
}

function summarizeRejections(
  rejectionCounts: Map<string, number>,
  hasWeatherData: boolean,
): string[] {
  if (rejectionCounts.size === 0) {
    return [hasWeatherData
      ? "没有逐小时数据能够覆盖完整保护区间。"
      : "没有可用的逐小时气象数据。"];
  }

  return [...rejectionCounts.entries()]
    .sort(([leftReason, leftCount], [rightReason, rightCount]) =>
      rightCount - leftCount || leftReason.localeCompare(rightReason),
    )
    .slice(0, MAXIMUM_BLOCKED_SUMMARY_ITEMS)
    .map(([reason, count]) => `${reason}（影响 ${count} 个候选窗口）`);
}

export function searchOperationWindows(
  weatherPoints: readonly WeatherPoint[],
  mission: Mission,
): WindowSelection {
  const missionValidationErrors = validateMission(mission);

  if (missionValidationErrors.length > 0) {
    return {
      primary: null,
      alternatives: [],
      blockedSummary: missionValidationErrors
        .slice(0, MAXIMUM_BLOCKED_SUMMARY_ITEMS)
        .map(({ message }) => message),
      nextSearchSuggestion: null,
      validationErrors: missionValidationErrors,
    };
  }

  const normalizationResult = normalizeWeatherPoints(weatherPoints);
  const riskPoints = evaluateRiskPoints(
    normalizationResult.weatherPoints,
    mission.deviceProfile,
  );
  const timedRiskPoints = createTimedRiskPoints(riskPoints);
  const desiredStartMilliseconds = parseZonedIsoTimestamp(mission.desiredStart);

  if (desiredStartMilliseconds === null) {
    const desiredStartError = createMissionValidationError(
      "invalid-desired-start",
      "desiredStart",
      "期望开始时间必须是带 Z 或时区偏移的有效 ISO 时间。",
    );
    return {
      primary: null,
      alternatives: [],
      blockedSummary: [desiredStartError.message],
      nextSearchSuggestion: null,
      validationErrors: [desiredStartError],
    };
  }

  const operationDurationMilliseconds = mission.operationDurationMinutes
    * ONE_MINUTE_MILLISECONDS;
  const bufferBeforeMilliseconds = mission.bufferBeforeMinutes
    * ONE_MINUTE_MILLISECONDS;
  const bufferAfterMilliseconds = mission.bufferAfterMinutes
    * ONE_MINUTE_MILLISECONDS;
  const candidateStartTimes = createCandidateStartTimes(
    timedRiskPoints,
    desiredStartMilliseconds,
    operationDurationMilliseconds,
    bufferBeforeMilliseconds,
    bufferAfterMilliseconds,
  );
  const candidates: OperationWindow[] = [];
  const rejectionCounts = new Map<string, number>();

  for (const validationError of normalizationResult.validationErrors) {
    rejectionCounts.set(validationError.message, 1);
  }

  for (const operationStartMilliseconds of candidateStartTimes) {
    const operationEndMilliseconds = operationStartMilliseconds + operationDurationMilliseconds;
    const protectedStartMilliseconds = operationStartMilliseconds - bufferBeforeMilliseconds;
    const protectedEndMilliseconds = operationEndMilliseconds + bufferAfterMilliseconds;
    const coverage = collectCoverage(
      timedRiskPoints,
      protectedStartMilliseconds,
      protectedEndMilliseconds,
    );

    if (coverage.rejectionReasons.length > 0) {
      for (const rejectionReason of coverage.rejectionReasons) {
        rejectionCounts.set(rejectionReason, (rejectionCounts.get(rejectionReason) ?? 0) + 1);
      }
      continue;
    }

    candidates.push(createOperationWindow(
      operationStartMilliseconds,
      operationEndMilliseconds,
      protectedStartMilliseconds,
      protectedEndMilliseconds,
      coverage.coveredRiskPoints,
    ));
  }

  candidates.sort((leftWindow, rightWindow) =>
    compareWindows(leftWindow, rightWindow, desiredStartMilliseconds),
  );

  if (candidates.length === 0) {
    return {
      primary: null,
      alternatives: [],
      blockedSummary: summarizeRejections(rejectionCounts, timedRiskPoints.length > 0),
      nextSearchSuggestion: "建议向后扩展 24 小时预报范围并重新搜索，执行前再次获取最新数据。",
      validationErrors: normalizationResult.validationErrors,
    };
  }

  return {
    primary: candidates[0],
    alternatives: candidates.slice(1, MAXIMUM_ALTERNATIVES + 1),
    blockedSummary: [],
    nextSearchSuggestion: null,
    validationErrors: normalizationResult.validationErrors,
  };
}

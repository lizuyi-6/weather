import { describe, expect, it } from "vitest";
import type { DeviceProfile, WeatherPoint } from "./model";
import { evaluateRiskPoints, normalizeWeatherPoints } from "./riskEngine";

const deviceProfile: DeviceProfile = {
  id: "survey-drone",
  name: "Survey drone",
  maxWind: 10,
  maxGust: 15,
  precipitationLimit: 4,
  temperatureMin: -5,
  temperatureMax: 35,
  visibilityMin: 2,
  thresholdMargin: 0.1,
};

function createWeatherPoint(overrides: Partial<WeatherPoint> = {}): WeatherPoint {
  return {
    timestamp: "2026-07-25T08:00:00.000Z",
    temperature: 20,
    windSpeed: 3,
    windGust: 5,
    precipitation: 0,
    humidity: 60,
    visibility: 10,
    status: "clear",
    ...overrides,
  };
}

describe("evaluateRiskPoints", () => {
  it("uses adjacent 15-minute timestamps as each risk point validity interval", () => {
    const riskPoints = evaluateRiskPoints(
      [
        createWeatherPoint({ timestamp: "2026-07-25T08:00:00.000Z" }),
        createWeatherPoint({ timestamp: "2026-07-25T08:15:00.000Z" }),
        createWeatherPoint({ timestamp: "2026-07-25T08:30:00.000Z" }),
      ],
      deviceProfile,
    );

    expect(riskPoints.map(({ validTo }) => validTo)).toEqual([
      "2026-07-25T08:15:00.000Z",
      "2026-07-25T08:30:00.000Z",
      "2026-07-25T08:45:00.000Z",
    ]);
  });

  it("marks sustained wind at 80 percent of the limit as caution", () => {
    const [riskPoint] = evaluateRiskPoints(
      [createWeatherPoint({ windSpeed: deviceProfile.maxWind * 0.8 })],
      deviceProfile,
    );

    expect(riskPoint.state).toBe("caution");
    expect(riskPoint.score).not.toBeNull();
    expect(riskPoint.evidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "windSpeed", outcome: "caution" }),
    ]));
  });

  it("blocks sustained wind and gusts exactly at their hard limits", () => {
    const [windRiskPoint, gustRiskPoint] = evaluateRiskPoints(
      [
        createWeatherPoint({ windSpeed: deviceProfile.maxWind }),
        createWeatherPoint({
          timestamp: "2026-07-25T09:00:00.000Z",
          windGust: deviceProfile.maxGust,
        }),
      ],
      deviceProfile,
    );

    expect(windRiskPoint.evidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "windSpeed", outcome: "blocked" }),
    ]));
    expect(gustRiskPoint.evidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "windGust", outcome: "blocked" }),
    ]));
  });

  it("keeps precipitation exactly at its limit as caution rather than blocked", () => {
    const [riskPoint] = evaluateRiskPoints(
      [createWeatherPoint({ precipitation: deviceProfile.precipitationLimit })],
      deviceProfile,
    );

    expect(riskPoint.state).toBe("caution");
    expect(riskPoint.evidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "precipitation", outcome: "caution" }),
    ]));
  });

  it("keeps a hard limit violation blocked when another critical value is missing", () => {
    const [riskPoint] = evaluateRiskPoints(
      [createWeatherPoint({ windSpeed: 11, visibility: null })],
      deviceProfile,
    );

    expect(riskPoint.state).toBe("blocked");
    expect(riskPoint.score).toBe(100);
    expect(riskPoint.hardBlocks.join(" ")).toContain("持续风速");
    expect(riskPoint.warnings.join(" ")).toContain("能见度");
  });

  it("marks a point unknown when a critical value is missing", () => {
    const [riskPoint] = evaluateRiskPoints(
      [createWeatherPoint({ precipitation: null })],
      deviceProfile,
    );

    expect(riskPoint.state).toBe("unknown");
    expect(riskPoint.score).toBeNull();
    expect(riskPoint.evidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "precipitation", outcome: "unknown" }),
    ]));
  });

  it("does not mark a point unknown only because humidity is missing", () => {
    const [riskPoint] = evaluateRiskPoints(
      [createWeatherPoint({ humidity: null })],
      deviceProfile,
    );

    expect(riskPoint.state).toBe("safe");
    expect(riskPoint.score).not.toBeNull();
  });

  it("fails closed for unsupported and undefined weather statuses", () => {
    const [unsupportedStatusPoint, undefinedStatusPoint] = evaluateRiskPoints(
      [
        createWeatherPoint({ status: "hail" as WeatherPoint["status"] }),
        createWeatherPoint({
          timestamp: "2026-07-25T09:00:00.000Z",
          status: undefined as unknown as WeatherPoint["status"],
        }),
      ],
      deviceProfile,
    );

    expect(unsupportedStatusPoint.state).toBe("unknown");
    expect(undefinedStatusPoint.state).toBe("unknown");
    expect(unsupportedStatusPoint.evidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "status", outcome: "unknown", actual: "hail" }),
    ]));
  });

  it("treats negative safety metrics as unknown rather than safe or blocked", () => {
    const [riskPoint] = evaluateRiskPoints(
      [createWeatherPoint({
        windSpeed: -1,
        windGust: -1,
        precipitation: -1,
        visibility: -1,
      })],
      deviceProfile,
    );

    expect(riskPoint.state).toBe("unknown");
    expect(riskPoint.evidence
      .filter(({ metric }) => [
        "windSpeed",
        "windGust",
        "precipitation",
        "visibility",
      ].includes(metric))
      .map(({ outcome }) => outcome)).toEqual([
      "unknown",
      "unknown",
      "unknown",
      "unknown",
    ]);
  });

  it("sorts valid timestamps and excludes invalid or duplicate instants", () => {
    const normalizationResult = normalizeWeatherPoints([
      createWeatherPoint({ timestamp: "2026-07-25T10:00:00.000Z" }),
      createWeatherPoint({ timestamp: "2026-07-25T09:00:00" }),
      createWeatherPoint({ timestamp: "2026-07-25T09:00:00.000Z" }),
      createWeatherPoint({ timestamp: "2026-07-25T17:00:00.000+08:00" }),
      createWeatherPoint({ timestamp: "2026-07-25T08:00:00.000Z" }),
    ]);

    expect(normalizationResult.weatherPoints.map(({ timestamp }) => timestamp)).toEqual([
      "2026-07-25T08:00:00.000Z",
      "2026-07-25T10:00:00.000Z",
    ]);
    expect(normalizationResult.validationErrors.map(({ code }) => code)).toEqual([
      "invalid-weather-timestamp",
      "duplicate-weather-timestamp",
    ]);
  });
});

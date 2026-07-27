import { describe, expect, it } from "vitest";
import type { DeviceProfile, Mission, WeatherPoint } from "./model";
import { searchOperationWindows, validateMission } from "./windowSearch";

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

function createWeatherPoint(
  hour: number,
  overrides: Partial<WeatherPoint> = {},
): WeatherPoint {
  return {
    timestamp: new Date(Date.UTC(2026, 6, 25, hour)).toISOString(),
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

function createMission(overrides: Partial<Mission> = {}): Mission {
  return {
    location: "North field",
    desiredStart: "2026-07-25T09:00:00.000Z",
    operationDurationMinutes: 60,
    bufferBeforeMinutes: 60,
    bufferAfterMinutes: 60,
    taskType: "survey",
    deviceProfile,
    ...overrides,
  };
}

describe("searchOperationWindows", () => {
  it("rejects an operation whose protected interval contains a blocked hour", () => {
    const weatherPoints = [
      createWeatherPoint(7),
      createWeatherPoint(8, { status: "thunderstorm" }),
      createWeatherPoint(9),
      createWeatherPoint(10),
      createWeatherPoint(11),
    ];
    const selection = searchOperationWindows(weatherPoints, createMission());

    expect(selection.primary?.operationStart).toBe("2026-07-25T10:00:00.000Z");
    expect(selection.primary?.protectedStart).toBe("2026-07-25T09:00:00.000Z");
  });

  it("orders valid windows by risk before desired-start proximity", () => {
    const weatherPoints = [
      createWeatherPoint(8, { windSpeed: 8 }),
      createWeatherPoint(9, { windSpeed: 8 }),
      createWeatherPoint(10, { windSpeed: 4 }),
      createWeatherPoint(11, { windSpeed: 4 }),
      createWeatherPoint(12, { windSpeed: 4 }),
    ];
    const mission = createMission({
      desiredStart: "2026-07-25T09:00:00.000Z",
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
    });
    const selection = searchOperationWindows(weatherPoints, mission);

    expect(selection.primary?.operationStart).toBe("2026-07-25T10:00:00.000Z");
    expect(selection.primary?.state).toBe("safe");
    expect(selection.alternatives).toHaveLength(2);
    expect(selection.alternatives[0]?.operationStart).toBe("2026-07-25T11:00:00.000Z");
    expect(selection.alternatives[1]?.operationStart).toBe("2026-07-25T12:00:00.000Z");
  });

  it("returns frequent blockers and a 24-hour re-search suggestion when no window exists", () => {
    const weatherPoints = [
      createWeatherPoint(8, { status: "thunderstorm" }),
      createWeatherPoint(9, { status: "thunderstorm" }),
      createWeatherPoint(10, { status: "thunderstorm" }),
    ];
    const mission = createMission({
      operationDurationMinutes: 60,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
    });
    const selection = searchOperationWindows(weatherPoints, mission);

    expect(selection.primary).toBeNull();
    expect(selection.alternatives).toEqual([]);
    expect(selection.blockedSummary.join(" ")).toContain("雷暴天气触发硬限制");
    expect(selection.nextSearchSuggestion).toContain("24 小时");
  });

  it("returns structured validation errors and never searches an invalid mission", () => {
    const invalidMission = createMission({
      desiredStart: "2026-07-25T09:00:00",
      operationDurationMinutes: 0,
      bufferBeforeMinutes: -1,
      bufferAfterMinutes: Number.NaN,
      deviceProfile: {
        ...deviceProfile,
        maxWind: 0,
        maxGust: Number.POSITIVE_INFINITY,
        precipitationLimit: -1,
        temperatureMin: 35,
        temperatureMax: 35,
        visibilityMin: 0,
        thresholdMargin: 0.51,
      },
    });
    const validationErrors = validateMission(invalidMission);
    const selection = searchOperationWindows([createWeatherPoint(9)], invalidMission);

    expect(validationErrors.map(({ field }) => field)).toEqual(expect.arrayContaining([
      "desiredStart",
      "operationDurationMinutes",
      "bufferBeforeMinutes",
      "bufferAfterMinutes",
      "deviceProfile.maxWind",
      "deviceProfile.maxGust",
      "deviceProfile.precipitationLimit",
      "deviceProfile.temperatureRange",
      "deviceProfile.visibilityMin",
      "deviceProfile.thresholdMargin",
    ]));
    expect(selection.primary).toBeNull();
    expect(selection.alternatives).toEqual([]);
    expect(selection.validationErrors).toEqual(validationErrors);
    expect(selection.nextSearchSuggestion).toBeNull();
  });

  it("finds a minute-level 09:10 window aligned to weather coverage", () => {
    const weatherPoints = [createWeatherPoint(9)];
    const mission = createMission({
      desiredStart: "2026-07-25T09:00:00.000Z",
      operationDurationMinutes: 40,
      bufferBeforeMinutes: 10,
      bufferAfterMinutes: 10,
    });
    const selection = searchOperationWindows(weatherPoints, mission);

    expect(selection.primary?.operationStart).toBe("2026-07-25T09:10:00.000Z");
    expect(selection.primary?.protectedStart).toBe("2026-07-25T09:00:00.000Z");
    expect(selection.primary?.protectedEnd).toBe("2026-07-25T10:00:00.000Z");
  });

  it("never recommends a window earlier than desiredStart", () => {
    const weatherPoints = [
      createWeatherPoint(8),
      createWeatherPoint(9, { windSpeed: 8 }),
      createWeatherPoint(10),
      createWeatherPoint(11),
    ];
    const mission = createMission({
      desiredStart: "2026-07-25T09:30:00.000Z",
      operationDurationMinutes: 30,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
    });
    const selection = searchOperationWindows(weatherPoints, mission);
    const recommendedWindows = [selection.primary, ...selection.alternatives]
      .filter((window): window is NonNullable<typeof window> => window !== null);

    expect(recommendedWindows.length).toBeGreaterThan(0);
    expect(recommendedWindows.every((window) =>
      Date.parse(window.operationStart) >= Date.parse(mission.desiredStart),
    )).toBe(true);
  });

  it("produces stable recommendations for unordered weather input", () => {
    const orderedWeatherPoints = [
      createWeatherPoint(9),
      createWeatherPoint(10),
      createWeatherPoint(11),
    ];
    const unorderedWeatherPoints = [
      orderedWeatherPoints[2],
      orderedWeatherPoints[0],
      orderedWeatherPoints[1],
    ];
    const mission = createMission({
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
    });

    expect(searchOperationWindows(unorderedWeatherPoints, mission))
      .toEqual(searchOperationWindows(orderedWeatherPoints, mission));
  });

  it("excludes every point at a duplicate timestamp from safe recommendations", () => {
    const weatherPoints = [
      createWeatherPoint(9),
      createWeatherPoint(9, { timestamp: "2026-07-25T17:00:00.000+08:00" }),
    ];
    const mission = createMission({
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
    });
    const selection = searchOperationWindows(weatherPoints, mission);

    expect(selection.primary).toBeNull();
    expect(selection.validationErrors).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "duplicate-weather-timestamp" }),
    ]));
  });

  it("summarizes only unknown evidence when an unknown point also has caution evidence", () => {
    const weatherPoints = [
      createWeatherPoint(9, { windSpeed: 8, precipitation: null }),
    ];
    const mission = createMission({
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
    });
    const selection = searchOperationWindows(weatherPoints, mission);
    const blockedSummary = selection.blockedSummary.join(" ");

    expect(selection.primary).toBeNull();
    expect(blockedSummary).toContain("小时降水数据缺失");
    expect(blockedSummary).not.toContain("持续风速");
  });
});

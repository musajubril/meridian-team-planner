export type WeatherSeverity = "clear" | "advisory" | "warning" | "critical";

export interface WeatherCodeInfo {
  code: number;
  label: string;
  shortLabel: string;
  severity: WeatherSeverity;
  iconKey:
    | "sun"
    | "partly-cloudy"
    | "cloud"
    | "fog"
    | "drizzle"
    | "rain"
    | "heavy-rain"
    | "freezing-rain"
    | "snow"
    | "blizzard"
    | "thunderstorm";
}

/**
 * WMO Weather interpretation codes (WW) returned by Open-Meteo.
 * https://open-meteo.com/en/docs
 */
const WMO_MAP: Record<number, WeatherCodeInfo> = {
  0: { code: 0, label: "Clear sky", shortLabel: "Clear", severity: "clear", iconKey: "sun" },
  1: { code: 1, label: "Mainly clear", shortLabel: "Mostly clear", severity: "clear", iconKey: "partly-cloudy" },
  2: { code: 2, label: "Partly cloudy", shortLabel: "Partly cloudy", severity: "clear", iconKey: "partly-cloudy" },
  3: { code: 3, label: "Overcast", shortLabel: "Overcast", severity: "clear", iconKey: "cloud" },
  45: { code: 45, label: "Fog", shortLabel: "Fog", severity: "advisory", iconKey: "fog" },
  48: { code: 48, label: "Depositing rime fog", shortLabel: "Freezing fog", severity: "warning", iconKey: "fog" },
  51: { code: 51, label: "Light drizzle", shortLabel: "Light drizzle", severity: "clear", iconKey: "drizzle" },
  53: { code: 53, label: "Moderate drizzle", shortLabel: "Drizzle", severity: "clear", iconKey: "drizzle" },
  55: { code: 55, label: "Dense drizzle", shortLabel: "Dense drizzle", severity: "advisory", iconKey: "drizzle" },
  56: { code: 56, label: "Light freezing drizzle", shortLabel: "Freezing drizzle", severity: "warning", iconKey: "freezing-rain" },
  57: { code: 57, label: "Dense freezing drizzle", shortLabel: "Freezing drizzle", severity: "critical", iconKey: "freezing-rain" },
  61: { code: 61, label: "Slight rain", shortLabel: "Light rain", severity: "clear", iconKey: "rain" },
  63: { code: 63, label: "Moderate rain", shortLabel: "Rain", severity: "advisory", iconKey: "rain" },
  65: { code: 65, label: "Heavy rain", shortLabel: "Heavy rain", severity: "warning", iconKey: "heavy-rain" },
  66: { code: 66, label: "Light freezing rain", shortLabel: "Freezing rain", severity: "warning", iconKey: "freezing-rain" },
  67: { code: 67, label: "Heavy freezing rain", shortLabel: "Heavy freezing rain", severity: "critical", iconKey: "freezing-rain" },
  71: { code: 71, label: "Slight snow fall", shortLabel: "Light snow", severity: "advisory", iconKey: "snow" },
  73: { code: 73, label: "Moderate snow fall", shortLabel: "Snow", severity: "warning", iconKey: "snow" },
  75: { code: 75, label: "Heavy snow fall", shortLabel: "Heavy snow", severity: "critical", iconKey: "blizzard" },
  77: { code: 77, label: "Snow grains", shortLabel: "Snow grains", severity: "advisory", iconKey: "snow" },
  80: { code: 80, label: "Slight rain showers", shortLabel: "Showers", severity: "clear", iconKey: "rain" },
  81: { code: 81, label: "Moderate rain showers", shortLabel: "Rain showers", severity: "advisory", iconKey: "rain" },
  82: { code: 82, label: "Violent rain showers", shortLabel: "Violent rain", severity: "critical", iconKey: "heavy-rain" },
  85: { code: 85, label: "Slight snow showers", shortLabel: "Snow showers", severity: "warning", iconKey: "snow" },
  86: { code: 86, label: "Heavy snow showers", shortLabel: "Heavy snow", severity: "critical", iconKey: "blizzard" },
  95: { code: 95, label: "Thunderstorm", shortLabel: "Thunderstorm", severity: "critical", iconKey: "thunderstorm" },
  96: { code: 96, label: "Thunderstorm with slight hail", shortLabel: "Storm + hail", severity: "critical", iconKey: "thunderstorm" },
  99: { code: 99, label: "Thunderstorm with heavy hail", shortLabel: "Severe storm", severity: "critical", iconKey: "thunderstorm" },
};

export function describeWeatherCode(code: number): WeatherCodeInfo {
  return (
    WMO_MAP[code] ?? {
      code,
      label: `Weather condition (WMO ${code})`,
      shortLabel: "Variable",
      severity: "clear",
      iconKey: "cloud",
    }
  );
}

const SEVERITY_RANK: Record<WeatherSeverity, number> = {
  clear: 0,
  advisory: 1,
  warning: 2,
  critical: 3,
};

export function maxSeverity(a: WeatherSeverity, b: WeatherSeverity): WeatherSeverity {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

export interface SevereWeatherEvaluation {
  severity: WeatherSeverity;
  headline: string;
  reasons: string[];
  codeInfo: WeatherCodeInfo;
}

/**
 * Evaluates whether local weather conditions represent a severe disruption risk
 * (e.g. storm/power outage risk, extreme wind gusts, blizzard, extreme heat/cold).
 */
export function evaluateWeatherRisk(metrics: {
  weatherCode: number;
  temperatureC: number;
  windGustsKmh: number;
  precipitationMm: number;
}): SevereWeatherEvaluation {
  const codeInfo = describeWeatherCode(metrics.weatherCode);
  let severity: WeatherSeverity = codeInfo.severity;
  const reasons: string[] = [];

  if (codeInfo.severity === "critical" || codeInfo.severity === "warning") {
    reasons.push(codeInfo.label);
  }

  if (metrics.windGustsKmh >= 75) {
    severity = maxSeverity(severity, "critical");
    reasons.push(`Damaging wind gusts (${Math.round(metrics.windGustsKmh)} km/h)`);
  } else if (metrics.windGustsKmh >= 55) {
    severity = maxSeverity(severity, "warning");
    reasons.push(`High wind gusts (${Math.round(metrics.windGustsKmh)} km/h)`);
  }

  if (metrics.precipitationMm >= 15) {
    severity = maxSeverity(severity, "critical");
    reasons.push(`Extreme rainfall/precipitation (${metrics.precipitationMm.toFixed(1)} mm)`);
  } else if (metrics.precipitationMm >= 7.5) {
    severity = maxSeverity(severity, "warning");
    reasons.push(`Heavy precipitation (${metrics.precipitationMm.toFixed(1)} mm)`);
  }

  if (metrics.temperatureC >= 40) {
    severity = maxSeverity(severity, "critical");
    reasons.push(`Extreme heat (${Math.round(metrics.temperatureC)}°C)`);
  } else if (metrics.temperatureC >= 37) {
    severity = maxSeverity(severity, "warning");
    reasons.push(`Heat advisory (${Math.round(metrics.temperatureC)}°C)`);
  } else if (metrics.temperatureC <= -20) {
    severity = maxSeverity(severity, "critical");
    reasons.push(`Extreme cold (${Math.round(metrics.temperatureC)}°C)`);
  } else if (metrics.temperatureC <= -12) {
    severity = maxSeverity(severity, "warning");
    reasons.push(`Severe cold (${Math.round(metrics.temperatureC)}°C)`);
  }

  const headline =
    reasons.length > 0
      ? reasons[0]
      : codeInfo.label;

  return {
    severity,
    headline,
    reasons,
    codeInfo,
  };
}

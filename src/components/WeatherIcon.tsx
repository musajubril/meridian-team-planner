"use client";

import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Snowflake,
  Sun,
} from "lucide-react";

interface WeatherIconProps {
  iconKey: string;
  className?: string;
}

export function WeatherIcon({ iconKey, className = "w-4 h-4" }: WeatherIconProps) {
  switch (iconKey) {
    case "sun":
      return <Sun className={className} aria-hidden="true" />;
    case "partly-cloudy":
      return <CloudSun className={className} aria-hidden="true" />;
    case "fog":
      return <CloudFog className={className} aria-hidden="true" />;
    case "drizzle":
      return <CloudDrizzle className={className} aria-hidden="true" />;
    case "rain":
      return <CloudRain className={className} aria-hidden="true" />;
    case "heavy-rain":
      return <CloudRainWind className={className} aria-hidden="true" />;
    case "freezing-rain":
      return <CloudSnow className={className} aria-hidden="true" />;
    case "snow":
      return <Snowflake className={className} aria-hidden="true" />;
    case "blizzard":
      return <Snowflake className={className} aria-hidden="true" />;
    case "thunderstorm":
      return <CloudLightning className={className} aria-hidden="true" />;
    default:
      return <Cloud className={className} aria-hidden="true" />;
  }
}

export function severityBadgeClass(
  severity: "clear" | "advisory" | "warning" | "critical"
): string {
  switch (severity) {
    case "critical":
      return "badge-critical";
    case "warning":
      return "badge-warning";
    case "advisory":
      return "badge-advisory";
    default:
      return "badge-clear";
  }
}

export function severityLabel(
  severity: "clear" | "advisory" | "warning" | "critical"
): string {
  switch (severity) {
    case "critical":
      return "Critical clash";
    case "warning":
      return "Warning";
    case "advisory":
      return "Advisory";
    default:
      return "Clear";
  }
}

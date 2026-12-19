import type { Temporal as TemporalNamespace } from "temporal-polyfill";

export type TemporalApi = typeof TemporalNamespace;

let cachedTemporal: TemporalApi | null = null;
let loadingPromise: Promise<TemporalApi> | null = null;

/**
 * Loads the standard Temporal API, preferring native `globalThis.Temporal`
 * when available and falling back cleanly to `temporal-polyfill` via dynamic import.
 */
export async function getTemporal(): Promise<TemporalApi> {
  if (cachedTemporal) return cachedTemporal;

  const nativeTemporal = (globalThis as { Temporal?: TemporalApi }).Temporal;
  if (typeof nativeTemporal !== "undefined") {
    cachedTemporal = nativeTemporal;
    return cachedTemporal;
  }

  if (!loadingPromise) {
    loadingPromise = import("temporal-polyfill").then((mod) => {
      const api = mod.Temporal;
      if (typeof (globalThis as { Temporal?: TemporalApi }).Temporal === "undefined") {
        (globalThis as { Temporal?: TemporalApi }).Temporal = api;
      }
      cachedTemporal = api;
      return api;
    });
  }

  return loadingPromise;
}

export interface ZonedResolutionResult {
  zoned: TemporalNamespace.ZonedDateTime;
  utcIso: string;
  epochMilliseconds: number;
  hasDstTransitionWarning: boolean;
  dstWarningMessage?: string;
}

/**
 * Resolves a geographical date + wall-clock time + IANA time zone using
 * `Temporal.ZonedDateTime.from()`, detecting DST skipped/repeated hours via
 * `disambiguation: 'reject'` before safely resolving with `disambiguation: 'compatible'`.
 */
export async function resolveMeetingZonedTime(
  date: string,
  time: string,
  timeZone: string
): Promise<ZonedResolutionResult> {
  const Temporal = await getTemporal();
  const normalizedTime = time.length === 5 ? `${time}:00` : time;
  const isoString = `${date}T${normalizedTime}[${timeZone}]`;

  let hasDstTransitionWarning = false;
  let dstWarningMessage: string | undefined;

  try {
    Temporal.ZonedDateTime.from(isoString, { disambiguation: "reject" });
  } catch (err) {
    if (err instanceof RangeError) {
      hasDstTransitionWarning = true;
      dstWarningMessage = `${date} ${time} falls inside a Daylight Saving Time transition (skipped or repeated clock hour) in ${timeZone}. Adjusted safely using compatible disambiguation.`;
    } else {
      throw err;
    }
  }

  const zoned = Temporal.ZonedDateTime.from(isoString, {
    disambiguation: "compatible",
  });

  return {
    zoned,
    utcIso: zoned.toInstant().toString(),
    epochMilliseconds: zoned.epochMilliseconds,
    hasDstTransitionWarning,
    dstWarningMessage,
  };
}

/**
 * Converts an instant or ZonedDateTime into another IANA time zone and returns
 * structured local wall-clock metadata without mutating the source object.
 */
export async function toMemberLocalTime(
  instantIsoOrZoned: string | TemporalNamespace.ZonedDateTime,
  targetTimeZone: string
) {
  const Temporal = await getTemporal();
  const zoned =
    typeof instantIsoOrZoned === "string"
      ? Temporal.Instant.from(instantIsoOrZoned).toZonedDateTimeISO(targetTimeZone)
      : instantIsoOrZoned.withTimeZone(targetTimeZone);

  const localDate = zoned.toPlainDate().toString(); // YYYY-MM-DD
  const hour = zoned.hour;
  const minute = zoned.minute;
  const dayOfWeek = zoned.dayOfWeek; // 1 = Monday .. 7 = Sunday
  const isWeekend = dayOfWeek === 6 || dayOfWeek === 7;
  const offset = zoned.offset; // e.g. '+01:00', '-08:00'

  const formattedTime = zoned.toLocaleString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

  const formattedDateTime = zoned.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const formattedDayShort = zoned.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return {
    zoned,
    localDate,
    year: zoned.year,
    hour,
    minute,
    decimalHour: hour + minute / 60,
    dayOfWeek,
    isWeekend,
    offset,
    formattedTime,
    formattedDateTime,
    formattedDayShort,
  };
}

export async function isValidIanaTimeZone(timeZone: string): Promise<boolean> {
  try {
    const Temporal = await getTemporal();
    Temporal.Now.zonedDateTimeISO(timeZone);
    return true;
  } catch {
    return false;
  }
}

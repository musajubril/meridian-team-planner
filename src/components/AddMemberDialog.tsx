"use client";

import { useEffect, useId, useState } from "react";
import { Check, Loader2, MapPin, Search, AlertOctagon } from "lucide-react";
import type { DataFreshness, GeocodedCity } from "@/lib/types";
import { AccessibleDialog } from "./AccessibleDialog";

interface AddMemberDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

const AVATAR_SWATCHES = [
  "#4f46e5",
  "#0f766e",
  "#be123c",
  "#c2410c",
  "#1d4ed8",
  "#6d28d9",
  "#0369a1",
  "#15803d",
];

export function AddMemberDialog({ open, onClose, onCreated }: AddMemberDialogProps) {
  const nameId = useId();
  const nameErrId = useId();
  const roleId = useId();
  const roleErrId = useId();
  const cityId = useId();
  const cityErrId = useId();
  const startId = useId();
  const endId = useId();

  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [cityQuery, setCityQuery] = useState("");
  const [selectedCity, setSelectedCity] = useState<GeocodedCity | null>(null);
  const [results, setResults] = useState<GeocodedCity[]>([]);
  const [freshness, setFreshness] = useState<DataFreshness | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [workStartHour, setWorkStartHour] = useState(9);
  const [workEndHour, setWorkEndHour] = useState(17);
  const [avatarColor, setAvatarColor] = useState(AVATAR_SWATCHES[0]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Debounced server-proxied Nominatim search (450ms debounce protects rate limits)
  useEffect(() => {
    const trimmed = cityQuery.trim();
    if (!open || trimmed.length < 2) {
      return;
    }

    if (selectedCity && selectedCity.displayLocation === trimmed) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await fetch(
          `/api/geocode?q=${encodeURIComponent(trimmed)}&limit=5`,
          { signal: controller.signal }
        );
        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload.error || "Geocoding service returned an error");
        }
        setResults((payload.results ?? []) as GeocodedCity[]);
        setFreshness((payload.freshness ?? null) as DataFreshness | null);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setResults([]);
        setSearchError(
          err instanceof Error
            ? err.message
            : "Could not reach geocoding proxy. Please retry."
        );
      } finally {
        setSearching(false);
      }
    }, 450);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [cityQuery, open, selectedCity]);

  const resetForm = () => {
    setName("");
    setRole("");
    setCityQuery("");
    setSelectedCity(null);
    setResults([]);
    setFreshness(null);
    setSearchError(null);
    setWorkStartHour(9);
    setWorkEndHour(17);
    setSubmitError(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (workEndHour <= workStartHour) {
      setSubmitError("Working end hour must be later than start hour.");
      return;
    }

    if (!selectedCity && cityQuery.trim().length < 2) {
      setSubmitError("Search and select a city from the geocoded list.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          selectedCity
            ? {
                name: name.trim(),
                role: role.trim() || "Engineer",
                city: selectedCity.city,
                displayLocation: selectedCity.displayLocation,
                country: selectedCity.country,
                countryCode: selectedCity.countryCode,
                regionCode: selectedCity.regionCode,
                latitude: selectedCity.latitude,
                longitude: selectedCity.longitude,
                workStartHour,
                workEndHour,
                avatarColor,
              }
            : {
                name: name.trim(),
                role: role.trim() || "Engineer",
                city: cityQuery.trim(),
                workStartHour,
                workEndHour,
                avatarColor,
              }
        ),
      });

      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || "Failed to add team member");
      }

      await onCreated();
      handleClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not save member");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AccessibleDialog
      open={open}
      onClose={handleClose}
      title="Add Team Member"
      subtitle="City geocoding runs server-side via Nominatim (1 req/sec queue + 30d TTL cache) and resolves timezone automatically."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor={nameId} className="block text-xs font-semibold mb-1">
              Full Name
            </label>
            <span className="meridian-field-hint">Teammate&apos;s display name.</span>
            <input
              id={nameId}
              type="text"
              required
              minLength={2}
              maxLength={120}
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              data-error={nameErrId}
              className="meridian-input"
              placeholder="Amina Diallo"
            />
            <div id={nameErrId} className="meridian-error-msg">
              <span role="img" aria-label="Error">
                !
              </span>{" "}
              Enter a full name with at least 2 characters.
            </div>
          </div>

          <div>
            <label htmlFor={roleId} className="block text-xs font-semibold mb-1">
              Role
            </label>
            <span className="meridian-field-hint">Title or squad function.</span>
            <input
              id={roleId}
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={role}
              onChange={(e) => setRole(e.target.value)}
              data-error={roleErrId}
              className="meridian-input"
              placeholder="Senior Platform Engineer"
            />
            <div id={roleErrId} className="meridian-error-msg">
              <span role="img" aria-label="Error">
                !
              </span>{" "}
              Enter a role (at least 2 characters).
            </div>
          </div>
        </div>

        {/* Geocoded City Search */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label htmlFor={cityId} className="text-xs font-semibold">
              City (Nominatim Proxy Search)
            </label>
            {freshness ? (
              <span className="badge-advisory rounded-full px-2 py-0.5 text-[10px] font-mono-tabular font-semibold uppercase">
                {freshness === "cache"
                  ? "Cache HIT · 30d TTL"
                  : freshness === "stale"
                    ? "Stale fallback"
                    : "Live OSM"}
              </span>
            ) : null}
          </div>
          <span className="meridian-field-hint">
            Type at least 2 characters (e.g. Toronto, Lisbon, Nairobi, Seoul) and choose a
            match.
          </span>
          <div className="relative">
            <input
              id={cityId}
              type="text"
              required
              minLength={2}
              value={cityQuery}
              onChange={(e) => {
                const nextVal = e.target.value;
                setCityQuery(nextVal);
                setSelectedCity(null);
                if (nextVal.trim().length < 2) {
                  setResults([]);
                  setFreshness(null);
                  setSearchError(null);
                }
              }}
              data-error={cityErrId}
              className="meridian-input pr-9"
              placeholder="Search city..."
              autoComplete="off"
            />
            <span
              className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--text-muted)" }}
            >
              {searching ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="w-4 h-4" aria-hidden="true" />
              )}
            </span>
          </div>
          <div id={cityErrId} className="meridian-error-msg">
            <span role="img" aria-label="Error">
              !
            </span>{" "}
            Enter a city name with at least 2 characters.
          </div>

          {searchError ? (
            <p className="text-xs mt-2" style={{ color: "var(--critical-text)" }}>
              {searchError}
            </p>
          ) : null}

          {selectedCity ? (
            <div className="badge-clear rounded-xl p-3 mt-2.5 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-semibold truncate">
                    {selectedCity.displayLocation}
                  </div>
                  <div className="font-mono-tabular text-[11px] opacity-85">
                    {selectedCity.latitude.toFixed(4)}, {selectedCity.longitude.toFixed(4)} ·
                    ISO {selectedCity.countryCode}
                    {selectedCity.regionCode ? ` (${selectedCity.regionCode})` : ""}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCity(null);
                  setCityQuery("");
                }}
                className="text-xs underline cursor-pointer shrink-0"
              >
                Change
              </button>
            </div>
          ) : results.length > 0 ? (
            <ul
              className="mt-2 rounded-xl overflow-hidden divide-y"
              style={{
                border: "1px solid var(--border-strong)",
                backgroundColor: "var(--bg-subtle)",
              }}
            >
              {results.map((city) => (
                <li key={city.placeId}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCity(city);
                      setCityQuery(city.displayLocation);
                      setResults([]);
                    }}
                    className="w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 text-xs hover:brightness-95 transition cursor-pointer"
                    style={{ backgroundColor: "var(--bg-surface)" }}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <MapPin
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: "var(--accent)" }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium">
                        {city.displayLocation}
                      </span>
                    </span>
                    <span
                      className="font-mono-tabular text-[11px] shrink-0"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {city.regionCode ?? city.countryCode}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {/* Working Hours & Swatch */}
        <div className="grid grid-cols-2 gap-3.5">
          <div>
            <label htmlFor={startId} className="block text-xs font-semibold mb-1">
              Workday Start (Local)
            </label>
            <select
              id={startId}
              value={workStartHour}
              onChange={(e) => setWorkStartHour(Number(e.target.value))}
              className="meridian-select font-mono-tabular text-xs"
            >
              {Array.from({ length: 18 }, (_, i) => i + 5).map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={endId} className="block text-xs font-semibold mb-1">
              Workday End (Local)
            </label>
            <select
              id={endId}
              value={workEndHour}
              onChange={(e) => setWorkEndHour(Number(e.target.value))}
              className="meridian-select font-mono-tabular text-xs"
            >
              {Array.from({ length: 17 }, (_, i) => i + 7).map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <span className="block text-xs font-semibold mb-1.5">Avatar Accent</span>
          <div className="flex items-center gap-2">
            {AVATAR_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setAvatarColor(swatch)}
                aria-label={`Select accent color ${swatch}`}
                aria-pressed={avatarColor === swatch}
                className="w-7 h-7 rounded-full cursor-pointer transition-transform"
                style={{
                  backgroundColor: swatch,
                  outline:
                    avatarColor === swatch ? "2px solid var(--text-primary)" : "none",
                  outlineOffset: "2px",
                }}
              />
            ))}
          </div>
        </div>

        {submitError ? (
          <div
            role="alert"
            className="badge-critical rounded-xl px-3 py-2 text-xs font-medium flex items-center gap-2"
          >
            <AlertOctagon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        ) : null}

        <div
          className="flex items-center justify-end gap-2.5 pt-3"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <button
            type="button"
            onClick={handleClose}
            className="btn-secondary px-4 py-2 text-xs cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary px-4 py-2 text-xs inline-flex items-center gap-2 cursor-pointer"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            <span>Add Teammate</span>
          </button>
        </div>
      </form>
    </AccessibleDialog>
  );
}

import { z } from "zod";

export const GeocodeQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(2, "City query must be at least 2 characters")
    .max(100, "City query must be under 100 characters"),
  limit: z.coerce.number().int().min(1).max(8).default(5),
});

export const HolidaysQuerySchema = z.object({
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "countryCode must be a 2-letter ISO code (e.g. GB, US, JP)"),
  year: z.coerce
    .number()
    .int()
    .min(2020, "Year must be 2020 or later")
    .max(2035, "Year must be 2035 or earlier"),
});

export const WeatherQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});

export const CreateMemberSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120),
    role: z.string().trim().min(1, "Role is required").max(120).default("Engineer"),
    city: z.string().trim().min(1, "City is required").max(160),
    displayLocation: z.string().trim().min(1).max(240).optional(),
    country: z.string().trim().min(1).max(120).optional(),
    countryCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    regionCode: z.string().trim().max(20).nullable().optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
    workStartHour: z.coerce.number().int().min(0).max(22).default(9),
    workEndHour: z.coerce.number().int().min(1).max(24).default(17),
    avatarColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, "Avatar color must be a 6-digit hex color")
      .default("#4f46e5"),
  })
  .refine((data) => data.workEndHour > data.workStartHour, {
    message: "Work end hour must be later than work start hour",
    path: ["workEndHour"],
  });

export const UpdateMemberSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    role: z.string().trim().min(1).max(120).optional(),
    workStartHour: z.coerce.number().int().min(0).max(22).optional(),
    workEndHour: z.coerce.number().int().min(1).max(24).optional(),
    avatarColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
  })
  .refine(
    (data) =>
      data.workStartHour === undefined ||
      data.workEndHour === undefined ||
      data.workEndHour > data.workStartHour,
    {
      message: "Work end hour must be later than work start hour",
      path: ["workEndHour"],
    }
  );

export const AnalyzeMeetingSchema = z.object({
  title: z.string().trim().min(1, "Meeting title is required").max(180).default("Team Sync"),
  scheduledDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format"),
  scheduledTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must use 24-hour HH:MM format"),
  hostTimezone: z.string().trim().min(1, "Host timezone is required").max(80),
  durationMinutes: z.coerce.number().int().min(15).max(480).default(60),
  attendeeIds: z.array(z.string().min(1)).optional(),
  includeAlternatives: z.boolean().optional().default(true),
});

export const CreateMeetingSchema = AnalyzeMeetingSchema.extend({
  notes: z.string().trim().max(1000).optional().default(""),
});

export function formatZodError(error: z.ZodError) {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "root",
    message: issue.message,
  }));
}

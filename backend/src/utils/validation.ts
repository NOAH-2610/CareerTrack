export const PG_INT4_MIN = -2_147_483_648;
export const PG_INT4_MAX = 2_147_483_647;

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const STRICT_DECIMAL_INTEGER_PATTERN = /^(0|[1-9]\d*)$/;
const STRICT_POSITIVE_DECIMAL_INTEGER_PATTERN = /^[1-9]\d*$/;
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATE_TIME_WITH_TIMEZONE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d{1,3})?)?(Z|([+-])(\d{2}):(\d{2}))$/;
const ISO_DATE_TIME_WITH_TIMEZONE_CAPTURE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/;

export interface BoundedIntegerParseOptions {
  min: number;
  max: number;
  defaultValue?: number;
  fieldName?: string;
}

export interface StringValidationOptions {
  fieldName: string;
  required?: boolean;
  allowNull?: boolean;
  trim?: boolean;
  /** How to handle an empty string after trim/normalization step. Default: "preserve". */
  emptyAs?: "preserve" | "null" | "error";
  minLength?: number;
  maxLength?: number;
}

export interface UrlValidationOptions {
  fieldName: string;
  required?: boolean;
  allowNull?: boolean;
  trim?: boolean;
  /** How to handle an empty string after trimming. Default: "error" when required, otherwise "null" when allowNull, else "preserve". */
  emptyAs?: "preserve" | "null" | "error";
  maxLength?: number;
}

export interface IsoDateTimeValidationResult {
  value: string;
  date: Date;
}

function fail<T>(error: string): ValidationResult<T> {
  return { ok: false, error };
}

function ok<T>(value: T): ValidationResult<T> {
  return { ok: true, value };
}

function fieldLabel(fieldName?: string): string {
  return fieldName && fieldName.trim().length > 0 ? fieldName : "Value";
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFiniteIntegerNumber(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    !Object.is(value, -0)
  );
}

export function validateInt4Integer(
  value: unknown,
  fieldName?: string,
): ValidationResult<number> {
  const label = fieldLabel(fieldName);

  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || Object.is(value, -0)) {
    return fail(`${label} must be an integer.`);
  }

  if (value < PG_INT4_MIN || value > PG_INT4_MAX) {
    return fail(`${label} must be within the PostgreSQL INT4 range.`);
  }

  return ok(value);
}

export function validatePositiveInt4(
  value: unknown,
  fieldName?: string,
): ValidationResult<number> {
  const label = fieldLabel(fieldName);
  const integerResult = validateInt4Integer(value, fieldName);
  if (!integerResult.ok) return integerResult;
  if (integerResult.value <= 0) return fail(`${label} must be a positive integer.`);
  return integerResult;
}

export function validateNonNegativeInt4(
  value: unknown,
  fieldName?: string,
): ValidationResult<number> {
  const label = fieldLabel(fieldName);
  const integerResult = validateInt4Integer(value, fieldName);
  if (!integerResult.ok) return integerResult;
  if (integerResult.value < 0) return fail(`${label} must be a non-negative integer.`);
  return integerResult;
}

export function parseStrictDecimalIntegerString(
  value: string,
  fieldName?: string,
): ValidationResult<number> {
  const label = fieldLabel(fieldName);
  if (typeof value !== "string") return fail(`${label} must be a decimal integer string.`);
  if (value.length === 0 || !STRICT_DECIMAL_INTEGER_PATTERN.test(value)) {
    return fail(`${label} must be a valid decimal integer string.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    return fail(`${label} must be within the supported integer range.`);
  }
  return ok(parsed);
}

export function parseStrictPositiveInt4String(
  value: string,
  fieldName?: string,
): ValidationResult<number> {
  const label = fieldLabel(fieldName);
  if (typeof value !== "string") return fail(`${label} must be a positive decimal integer string.`);
  if (value.length === 0 || !STRICT_POSITIVE_DECIMAL_INTEGER_PATTERN.test(value)) {
    return fail(`${label} must be a positive decimal integer string.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > PG_INT4_MAX) {
    return fail(`${label} must be a positive integer within the PostgreSQL INT4 range.`);
  }
  return ok(parsed);
}

export function parseBoundedInteger(
  value: unknown,
  options: BoundedIntegerParseOptions,
): ValidationResult<number> {
  const label = fieldLabel(options.fieldName);

  if (!Number.isInteger(options.min) || !Number.isInteger(options.max) || options.min > options.max) {
    return fail(`${label} has an invalid integer bound configuration.`);
  }

  if (options.defaultValue !== undefined) {
    if (!Number.isInteger(options.defaultValue) || options.defaultValue < options.min || options.defaultValue > options.max) {
      return fail(`${label} has an invalid default value configuration.`);
    }
  }

  if (value === undefined || value === null || value === "") {
    if (options.defaultValue !== undefined) return ok(options.defaultValue);
    return fail(`${label} is required.`);
  }

  if (typeof value !== "string") {
    return fail(`${label} must be a decimal integer string.`);
  }

  const parsedResult = parseStrictDecimalIntegerString(value, options.fieldName);
  if (!parsedResult.ok) {
    return fail(`${label} must be a valid decimal integer.`);
  }

  const parsed = parsedResult.value;
  if (parsed < options.min || parsed > options.max) {
    return fail(`${label} must be between ${options.min} and ${options.max}.`);
  }

  return ok(parsed);
}

export function validateStringField(
  value: unknown,
  options: StringValidationOptions,
): ValidationResult<string | null | undefined> {
  const label = options.fieldName;
  const required = options.required === true;
  const allowNull = options.allowNull === true;
  const trim = options.trim !== false;
  const emptyAs = options.emptyAs ?? "preserve";

  if (options.minLength !== undefined && (!Number.isInteger(options.minLength) || options.minLength < 0)) {
    return fail(`${label} has an invalid minimum length configuration.`);
  }
  if (options.maxLength !== undefined && (!Number.isInteger(options.maxLength) || options.maxLength < 0)) {
    return fail(`${label} has an invalid maximum length configuration.`);
  }
  if (
    options.minLength !== undefined &&
    options.maxLength !== undefined &&
    options.minLength > options.maxLength
  ) {
    return fail(`${label} has an invalid length bound configuration.`);
  }

  if (value === undefined) {
    if (required) return fail(`${label} is required.`);
    return ok(undefined);
  }

  if (value === null) {
    if (allowNull) return ok(null);
    return fail(`${label} must not be null.`);
  }

  if (typeof value !== "string") {
    return fail(`${label} must be a string.`);
  }

  const normalized = trim ? value.trim() : value;

  if (normalized.length === 0) {
    if (emptyAs === "null") {
      if (!allowNull) return fail(`${label} must not be null.`);
      return ok(null);
    }
    if (emptyAs === "error") {
      return fail(required ? `${label} is required.` : `${label} must not be empty.`);
    }
    // preserve
    if (required) {
      // Required + preserve means empty string is invalid for required text fields.
      return fail(`${label} is required.`);
    }
  }

  if (options.minLength !== undefined && normalized.length < options.minLength) {
    return fail(`${label} must be at least ${options.minLength} characters long.`);
  }

  if (options.maxLength !== undefined && normalized.length > options.maxLength) {
    return fail(`${label} must be at most ${options.maxLength} characters long.`);
  }

  return ok(normalized);
}

export function validateHttpHttpsUrl(
  value: unknown,
  options: UrlValidationOptions,
): ValidationResult<string | null | undefined> {
  const label = options.fieldName;
  const required = options.required === true;
  const allowNull = options.allowNull === true;
  const trim = options.trim !== false;
  const emptyAs = options.emptyAs ?? (required ? "error" : allowNull ? "null" : "error");

  if (options.maxLength !== undefined && (!Number.isInteger(options.maxLength) || options.maxLength < 0)) {
    return fail(`${label} has an invalid maximum length configuration.`);
  }

  if (value === undefined) {
    if (required) return fail(`${label} is required.`);
    return ok(undefined);
  }

  if (value === null) {
    if (allowNull) return ok(null);
    return fail(`${label} must not be null.`);
  }

  if (typeof value !== "string") {
    return fail(`${label} must be a string.`);
  }

  const normalized = trim ? value.trim() : value;

  if (normalized.length === 0) {
    if (emptyAs === "null") {
      if (!allowNull) return fail(`${label} must not be null.`);
      return ok(null);
    }
    if (emptyAs === "preserve") return ok(normalized);
    return fail(`${label} is required.`);
  }

  if (options.maxLength !== undefined && normalized.length > options.maxLength) {
    return fail(`${label} must be at most ${options.maxLength} characters long.`);
  }

  if (!trim && normalized !== normalized.trim()) {
    return fail(`${label} must not contain surrounding whitespace.`);
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return fail(`${label} must be a valid HTTP or HTTPS URL.`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return fail(`${label} must use HTTP or HTTPS.`);
  }

  return ok(normalized);
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  // Use UTC setters (not Date.UTC year arg) so years 0000-0099 are not mapped to 1900-1999.
  const utc = new Date(Date.UTC(2000, month - 1, day));
  utc.setUTCFullYear(year, month - 1, day);
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

function isValidTime(hour: number, minute: number, second: number, millisecond: number): boolean {
  return (
    Number.isInteger(hour) && hour >= 0 && hour <= 23 &&
    Number.isInteger(minute) && minute >= 0 && minute <= 59 &&
    Number.isInteger(second) && second >= 0 && second <= 59 &&
    Number.isInteger(millisecond) && millisecond >= 0 && millisecond <= 999
  );
}

export function validateDateOnlyString(
  value: unknown,
  fieldName = "Date",
): ValidationResult<string> {
  const label = fieldLabel(fieldName);
  if (typeof value !== "string") return fail(`${label} must be a string in YYYY-MM-DD format.`);
  if (!DATE_ONLY_PATTERN.test(value)) return fail(`${label} must be in YYYY-MM-DD format.`);

  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) return fail(`${label} must be in YYYY-MM-DD format.`);

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (!isValidCalendarDate(year, month, day)) {
    return fail(`${label} must be a valid calendar date.`);
  }

  return ok(value);
}

export function validateIsoDateTimeWithTimezone(
  value: unknown,
  fieldName = "Date-time",
): ValidationResult<IsoDateTimeValidationResult> {
  const label = fieldLabel(fieldName);
  if (typeof value !== "string") {
    return fail(`${label} must be a string in ISO date-time format with a timezone.`);
  }

  const trimmed = value.trim();
  const match = ISO_DATE_TIME_WITH_TIMEZONE_CAPTURE_PATTERN.exec(trimmed);
  if (!ISO_DATE_TIME_WITH_TIMEZONE_PATTERN.test(trimmed) || !match) {
    return fail(`${label} must be a valid ISO date-time with a timezone.`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  const millisecond = match[7] === undefined ? 0 : Number(match[7].padEnd(3, "0"));

  if (!isValidCalendarDate(year, month, day)) {
    return fail(`${label} must be a valid ISO date-time with a timezone.`);
  }
  if (!isValidTime(hour, minute, second, millisecond)) {
    return fail(`${label} must be a valid ISO date-time with a timezone.`);
  }

  let offsetMinutes = 0;
  if (match[8] !== "Z") {
    const sign = match[9] === "-" ? -1 : 1;
    const offsetHours = Number(match[10]);
    const offsetMinutePart = Number(match[11]);
    if (offsetHours > 23 || offsetMinutePart > 59) {
      return fail(`${label} must be a valid ISO date-time with a timezone.`);
    }
    offsetMinutes = sign * (offsetHours * 60 + offsetMinutePart);
  }

  // Use UTC setters (not Date.UTC year arg) so years 0000-0099 are not mapped to 1900-1999.
  const utcBase = new Date(Date.UTC(2000, month - 1, day, hour, minute, second, millisecond));
  utcBase.setUTCFullYear(year, month - 1, day);
  utcBase.setUTCHours(hour, minute, second, millisecond);
  const utcMillis = utcBase.getTime() - offsetMinutes * 60_000;
  const date = new Date(utcMillis);
  if (!Number.isFinite(date.getTime())) {
    return fail(`${label} must be a valid ISO date-time with a timezone.`);
  }

  // Reject rollover/normalized dates by round-tripping the UTC instant back to the supplied local components.
  const roundTrip = new Date(utcMillis + offsetMinutes * 60_000);
  if (
    roundTrip.getUTCFullYear() !== year ||
    roundTrip.getUTCMonth() !== month - 1 ||
    roundTrip.getUTCDate() !== day ||
    roundTrip.getUTCHours() !== hour ||
    roundTrip.getUTCMinutes() !== minute ||
    roundTrip.getUTCSeconds() !== second ||
    roundTrip.getUTCMilliseconds() !== millisecond
  ) {
    return fail(`${label} must be a valid ISO date-time with a timezone.`);
  }

  return ok({ value: trimmed, date });
}

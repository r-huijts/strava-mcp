import { z } from "zod";

/**
 * Helpers for Strava identifiers.
 *
 * Strava is moving Activity and Athlete IDs to 64-bit integers (effective
 * June 1, 2027). JavaScript numbers are exact only up to
 * Number.MAX_SAFE_INTEGER (2^53 - 1), so a larger ID read from the numeric
 * `id` field is silently rounded by JSON.parse. Strava returns the same value
 * as a string in `id_str`, so IDs are carried as decimal strings here.
 *
 * Segment efforts do not include `id_str`. `parseSegmentEffortJson` quotes the
 * effort's own `id` before parsing so that ID stays an exact decimal string.
 * Nested activity, athlete and segment IDs are left as numbers; activity and
 * athlete still prefer `id_str` when it is present.
 */

const UNSAFE_NUMBER_MESSAGE =
    "ID is too large to be passed as a number without losing precision. " +
    "Pass it as a string, exactly as shown in tool output.";

/**
 * Zod schema for an ID supplied to a tool. Accepts a digit string (preferred)
 * or a number, and always yields a string. A number beyond the safe integer
 * range has already been rounded by the time it arrives, so it is rejected
 * rather than used to query the wrong object.
 */
export function stravaIdSchema(description: string) {
    return z
        .union([
            z.string().trim().regex(/^[1-9]\d*$/, "ID must be a positive integer."),
            z.number().int().positive().refine(Number.isSafeInteger, { message: UNSAFE_NUMBER_MESSAGE }),
        ])
        .transform(String)
        .describe(`${description} Pass as a string to preserve precision for 64-bit IDs.`);
}

interface HasStravaId {
    id?: number | string | null;
    id_str?: string | null;
}

/**
 * Resolves the ID of a Strava object, preferring `id_str`.
 * `exact` is false when only a numeric `id` beyond the safe integer range is
 * available, meaning the value has been rounded and must not be used for lookups.
 */
export function resolveStravaId(obj: HasStravaId | null | undefined): { id: string; exact: boolean } | undefined {
    if (!obj) return undefined;
    if (typeof obj.id_str === "string" && obj.id_str !== "") {
        return { id: obj.id_str, exact: true };
    }
    if (obj.id === null || obj.id === undefined) return undefined;
    const exact = typeof obj.id === "string" || Number.isSafeInteger(obj.id);
    return { id: String(obj.id), exact };
}

/** Formats the ID of a Strava object for display, flagging a rounded value. */
export function formatStravaId(obj: HasStravaId | null | undefined, fallback = "N/A"): string {
    const resolved = resolveStravaId(obj);
    if (!resolved) return fallback;
    return resolved.exact ? resolved.id : `${resolved.id} (approximate: exceeds the safe integer range and no id_str was returned)`;
}

function isJsonWhitespace(char: string | undefined): boolean {
    return char === " " || char === "\n" || char === "\r" || char === "\t";
}

function skipWhitespace(raw: string, index: number): number {
    while (isJsonWhitespace(raw[index])) index++;
    return index;
}

/** Reads a JSON string token, including its quotes, starting at the opening quote. */
function readJsonString(raw: string, start: number): { token: string; end: number } {
    let index = start + 1;
    let escaped = false;
    while (index < raw.length) {
        const char = raw[index];
        if (escaped) {
            escaped = false;
        } else if (char === "\\") {
            escaped = true;
        } else if (char === "\"") {
            return { token: raw.slice(start, index + 1), end: index + 1 };
        }
        index++;
    }
    return { token: raw.slice(start), end: raw.length };
}

/**
 * Quotes a pure integer value so JSON.parse keeps every digit.
 * Returns null for strings, floats, exponents and anything else.
 */
function quoteIntegerValue(raw: string, start: number): { text: string; end: number } | null {
    let end = start;
    while (end < raw.length) {
        const char = raw[end];
        if (char === undefined || char < "0" || char > "9") break;
        end++;
    }
    if (end === start) return null;
    const next = raw[end];
    if (next === "." || next === "e" || next === "E") return null;
    return { text: `"${raw.slice(start, end)}"`, end };
}

/**
 * Quotes the segment effort's own `id` and leaves every nested `id` alone.
 * One effort is an object, so its id sits one level down. A list is an array
 * of those objects, so each id sits two levels down.
 */
function quoteEffortIds(raw: string, effortIdDepth: number): string {
    let result = "";
    let depth = 0;
    let index = 0;

    while (index < raw.length) {
        const char = raw[index];

        if (char === "\"") {
            const { token, end } = readJsonString(raw, index);
            if (depth === effortIdDepth && token === "\"id\"") {
                const colon = skipWhitespace(raw, end);
                if (raw[colon] === ":") {
                    const valueStart = skipWhitespace(raw, colon + 1);
                    const quoted = quoteIntegerValue(raw, valueStart);
                    if (quoted) {
                        result += token + raw.slice(end, valueStart) + quoted.text;
                        index = quoted.end;
                        continue;
                    }
                }
            }
            result += token;
            index = end;
            continue;
        }

        if (char === "{" || char === "[") depth++;
        else if (char === "}" || char === "]") depth--;

        result += char;
        index++;
    }

    return result;
}

/**
 * Parses a segment-effort JSON payload, keeping the effort ID exact.
 * `JSON.parse` rounds integers above Number.MAX_SAFE_INTEGER; this quotes the
 * effort ID first. Nested IDs are not quoted.
 */
export function parseSegmentEffortJson(raw: string): unknown {
    const trimmed = raw.trimStart();
    const effortIdDepth = trimmed.startsWith("[") ? 2 : 1;
    return JSON.parse(quoteEffortIds(raw, effortIdDepth));
}

/**
 * Axios transform for segment-effort responses. A raw JSON string is parsed
 * with effort IDs preserved. Anything else, including an already-parsed body
 * or a non-JSON error page, is returned unchanged.
 */
export function parseSegmentEffortResponse(data: unknown): unknown {
    if (typeof data !== "string" || data.trim() === "") return data;
    try {
        return parseSegmentEffortJson(data);
    } catch {
        return data;
    }
}

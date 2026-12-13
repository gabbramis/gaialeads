import { z } from 'zod';

/*
 * Typed message protocol. Every message crossing a boundary (page realm -> content script ->
 * background, background -> content script, UI -> background) is validated with these schemas.
 */

// ---------- Normalized Instagram data (never raw payloads) ----------

const nullableString = z.string().nullable();
const nullableNumber = z.number().nullable();
const nullableBool = z.boolean().nullable();

export const searchUserSchema = z.object({
  pk: z.string().min(1),
  username: z.string().min(1),
  fullName: z.string(),
  isVerified: nullableBool,
  socialContext: nullableString,
  position: nullableNumber,
});

export const profileSnapshotSchema = z.object({
  pk: z.string().min(1),
  username: z.string().min(1),
  fullName: z.string(),
  biography: z.string(),
  externalUrl: nullableString,
  bioLinks: z.array(z.object({ url: z.string(), title: nullableString })),
  followers: nullableNumber,
  following: nullableNumber,
  mediaCount: nullableNumber,
  isBusiness: nullableBool,
  category: nullableString,
  city: nullableString,
  address: nullableString,
  zip: nullableString,
  isPrivate: nullableBool,
  isVerified: nullableBool,
  latestReelMediaAt: nullableNumber,
});

export const chainingUserSchema = z.object({
  pk: z.string().min(1),
  username: z.string().min(1),
  fullName: z.string(),
  isVerified: nullableBool,
  isPrivate: nullableBool,
});

export const timelineSnapshotSchema = z.object({
  username: nullableString,
  postTimestamps: z.array(z.number()),
});

/** Request hints read by the observer: only these whitelisted variable fields. */
export const captureHintsSchema = z.object({
  friendlyName: z.string().optional(),
  query: z.string().optional(),
  userId: z.string().optional(),
  username: z.string().optional(),
  targetId: z.string().optional(),
});

const captureBase = {
  ok: z.boolean(),
  status: z.number().int(),
  hints: captureHintsSchema,
  missingPaths: z.array(z.string()).optional(),
  graphqlErrors: z.boolean().optional(),
  capturedAt: z.number(),
};

export const captureSchema = z.discriminatedUnion('operation', [
  z.object({
    operation: z.literal('search'),
    ...captureBase,
    data: z.object({ users: z.array(searchUserSchema) }).optional(),
  }),
  z.object({
    operation: z.literal('profile'),
    ...captureBase,
    data: profileSnapshotSchema.optional(),
  }),
  z.object({
    operation: z.literal('chaining'),
    ...captureBase,
    data: z.object({ users: z.array(chainingUserSchema) }).optional(),
  }),
  z.object({
    operation: z.literal('timeline'),
    ...captureBase,
    data: timelineSnapshotSchema.optional(),
  }),
]);
export type Capture = z.infer<typeof captureSchema>;

// ---------- Observer (MAIN world) -> content script (window.postMessage) ----------

export const OBSERVER_TAG = 'gaia-lead-finder/capture';
export const windowCaptureSchema = z.object({
  __gaia: z.literal(OBSERVER_TAG),
  capture: captureSchema,
});
export type WindowCaptureMessage = z.infer<typeof windowCaptureSchema>;

// ---------- Content script -> background ----------

export const pageBlockReasonSchema = z.enum([
  'login_required',
  'challenge',
  'action_blocked_dialog',
]);
export type PageBlockReason = z.infer<typeof pageBlockReasonSchema>;

export const contentMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('capture'), capture: captureSchema }),
  z.object({ type: z.literal('blockSignal'), reason: pageBlockReasonSchema, url: z.string() }),
  z.object({ type: z.literal('contentReady'), url: z.string() }),
]);
export type ContentMessage = z.infer<typeof contentMessageSchema>;

// ---------- Background -> content script (driver) ----------

export const driverCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('probe') }),
  z.object({ kind: z.literal('openSearch') }),
  z.object({ kind: z.literal('clearSearch') }),
  z.object({ kind: z.literal('typeChar'), char: z.string().min(1).max(2) }),
  z.object({ kind: z.literal('clickResult'), username: z.string().min(1) }),
  z.object({ kind: z.literal('back') }),
  z.object({ kind: z.literal('scroll'), dy: z.number() }),
  z.object({ kind: z.literal('expandChaining') }),
]);
export type DriverCommand = z.infer<typeof driverCommandSchema>;

export const driverFailureSchema = z.enum([
  'not_logged_in',
  'challenge',
  'blocked_dialog',
  'search_button_not_found',
  'search_input_not_found',
  'result_not_found',
  'chaining_button_not_found',
  'unexpected_page',
  'timeout',
  'exception',
]);
export type DriverFailure = z.infer<typeof driverFailureSchema>;

export const pageStateSchema = z.object({
  url: z.string(),
  loggedIn: z.boolean().nullable(),
  challenge: z.boolean(),
  blockedDialog: z.boolean(),
  searchInputVisible: z.boolean(),
});
export type PageState = z.infer<typeof pageStateSchema>;

export const driverResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), page: pageStateSchema }),
  z.object({ ok: z.literal(false), failure: driverFailureSchema, detail: z.string().optional() }),
]);
export type DriverResult = z.infer<typeof driverResultSchema>;

export const driverRequestSchema = z.object({
  type: z.literal('driver'),
  command: driverCommandSchema,
});
export type DriverRequest = z.infer<typeof driverRequestSchema>;

// ---------- UI (options/popup) -> background ----------

export const uiCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('runNow') }),
  z.object({ type: z.literal('stopSession') }),
  z.object({ type: z.literal('resetRamp') }),
  z.object({ type: z.literal('clearData') }),
  z.object({ type: z.literal('settingsChanged') }),
]);
export type UiCommand = z.infer<typeof uiCommandSchema>;

export const uiRequestSchema = z.object({ channel: z.literal('ui'), command: uiCommandSchema });
export type UiRequest = z.infer<typeof uiRequestSchema>;

export interface CommandResponse {
  ok: boolean;
  error?: string;
}

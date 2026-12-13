import { browser } from 'wxt/browser';
import { blockReasonForCapture } from '@/adapters/instagram/blockDetection';
import { checkKillSwitch, recordBlockEvent } from '@/core/killSwitch';
import { decideNextAction, type DecisionContext } from '@/core/runnerDecision';
import { buildQueryCombos, countAvailableQueries, queryKey, selectQueries } from '@/core/queries';
import type { Rng } from '@/core/rng';
import {
  dwellMs,
  glanceDelayMs,
  keystrokeDelayMs,
  nextActionDelayMs,
  scrollDelta,
  shouldScroll,
  type PlannedSession,
  type PlannedSessionStatus,
} from '@/core/scheduler';
import { scoreProfile } from '@/core/scoring';
import {
  DRIVER_FAILURE_LIMIT,
  isBlockReason,
  PARSE_FAILURE_MIN_SAMPLES,
  PARSE_FAILURE_RATE_LIMIT,
  ZERO_RESULTS_STREAK_LIMIT,
  type StopReason,
} from '@/core/stopReasons';
import { dateKeyOf, isWithinWindow, type DateKey } from '@/core/time';
import { triageCandidate, type TriageInput } from '@/core/triage';
import type { LeadSource } from '@/core/types';
import { db } from '@/db';
import {
  countPendingCandidates,
  markCandidate,
  pendingCandidates,
  putCandidateIfNew,
  recordCandidateFailure,
} from '@/db/repos/candidates';
import { recordCaptureOutcome } from '@/db/repos/diagnostics';
import { logEvent } from '@/db/repos/events';
import { isKnownLead, upsertLead } from '@/db/repos/leads';
import { getQuota, incrementQuota } from '@/db/repos/quota';
import { getState, updateState } from '@/db/repos/state';
import type { ActiveSessionCheckpoint, SessionOutcome } from '@/db/schema';
import type { Capture, DriverCommand, DriverResult } from '@/messaging/protocol';
import { HARD_CAPS, type Settings } from '@/settings/schema';
import { loadSettings } from '@/settings/store';
import { CaptureBus } from './captureBus';
import { notifyBlock } from './notify';
import { closeManagedTab, ensureManagedTab, sendDriverCommand } from './tab';

export const WATCHDOG_ALARM = 'gaia-watchdog';
const KEEPALIVE_MS = 20_000;
const SEARCH_CAPTURE_TIMEOUT_MS = 12_000;
/** After a search response without a recognizable query, wait this long for a newer one. */
const SEARCH_SETTLE_MS = 2_000;
const PROFILE_CAPTURE_TIMEOUT_MS = 15_000;
const CHAINING_CAPTURE_TIMEOUT_MS = 10_000;
const READY_ATTEMPTS = 5;

/** Stop reasons that end a session normally (not a failure). */
const NORMAL_END: readonly StopReason[] = [
  'actions_done',
  'session_time_up',
  'quota_reached',
  'no_queries_available',
  'outside_window',
];

/** `results`: a search left fresh candidates on screen, so the next click can be quick. */
type StepResult = 'ok' | 'results' | 'driver_failure' | 'nothing_to_do';

interface ActiveRun {
  cp: ActiveSessionCheckpoint;
  tabId: number | null;
  settings: Settings;
  searches: number;
  profiles: number;
  stopReason: StopReason | null;
  wakers: Set<() => void>;
  keepalive: ReturnType<typeof setInterval>;
}

function outcomeFor(reason: StopReason): SessionOutcome {
  if (reason === 'interrupted') return 'interrupted';
  return NORMAL_END.includes(reason) ? 'completed' : 'stopped';
}

function planStatusFor(outcome: SessionOutcome): PlannedSessionStatus {
  return outcome === 'interrupted' ? 'interrupted' : 'done';
}

async function setPlanSessionStatus(
  date: DateKey,
  sessionId: string,
  status: PlannedSessionStatus,
): Promise<void> {
  await db.transaction('rw', db.plan, async () => {
    const plan = await db.plan.get(date);
    if (!plan) return;
    plan.sessions = plan.sessions.map((s) => (s.id === sessionId ? { ...s, status } : s));
    await db.plan.put(plan);
  });
}

/**
 * Session state machine. One session at a time; every stop carries a typed StopReason that is
 * written to the session record and the event log. Block reasons escalate the kill switch.
 */
export class SessionRunner {
  readonly bus = new CaptureBus();
  private active: ActiveRun | null = null;

  /**
   * @param options.timeScale multiplies pacing delays (pauses, dwell, keystrokes). Tests use a small
   * value; real runs use 1. Capture timeouts are not scaled.
   */
  constructor(
    private readonly rng: Rng,
    private readonly onFinished: () => void,
    private readonly options: { timeScale?: number } = {},
  ) {}

  isRunning(): boolean {
    return this.active !== null;
  }

  currentSessionId(): string | null {
    return this.active?.cp.sessionId ?? null;
  }

  /** Requests a stop. The loop notices at its next step; waits are interrupted right away. */
  abort(reason: StopReason): void {
    const run = this.active;
    if (!run || run.stopReason) return;
    run.stopReason = reason;
    for (const wake of [...run.wakers]) wake();
  }

  /** Starts a planned session, or resumes one from its checkpoint after a worker restart. */
  async start(
    session: PlannedSession,
    planDate: DateKey,
    resume: ActiveSessionCheckpoint | null = null,
  ): Promise<boolean> {
    if (this.active) return false;
    const settings = await loadSettings();
    const tz = settings.schedule.timezone;
    const now = Date.now();
    const cp: ActiveSessionCheckpoint = resume ?? {
      sessionId: session.id,
      planDate,
      kind: session.kind,
      startedAt: now,
      deadline: now + session.durationMs,
      plannedActions: session.plannedActions,
      doneActions: 0,
      consecutiveZeroResults: 0,
      consecutiveDriverFailures: 0,
      captures: 0,
      parseFailures: 0,
      lastStepAt: now,
    };
    const record = await db.sessions.get(cp.sessionId);
    const run: ActiveRun = {
      cp,
      tabId: null,
      settings,
      searches: record?.searches ?? 0,
      profiles: record?.profiles ?? 0,
      stopReason: null,
      wakers: new Set(),
      keepalive: setInterval(() => {
        // Any extension API call keeps the MV3 service worker alive during a session.
        try {
          void browser.runtime.getPlatformInfo().catch(() => undefined);
        } catch {
          // Best effort.
        }
      }, KEEPALIVE_MS),
    };
    this.active = run;
    this.bus.reset();

    if (!record) {
      await db.sessions.put({
        id: cp.sessionId,
        kind: cp.kind,
        date: planDate,
        plannedStart: session.start,
        plannedDurationMs: session.durationMs,
        plannedActions: session.plannedActions,
        startedAt: now,
        endedAt: null,
        doneActions: 0,
        searches: 0,
        profiles: 0,
        outcome: 'running',
        stopReason: null,
      });
    }
    await updateState(now, tz, (s) => ({ ...s, activeSession: cp }));
    await setPlanSessionStatus(planDate, cp.sessionId, 'running');
    await browser.alarms.create(WATCHDOG_ALARM, { periodInMinutes: 1 });
    await logEvent(
      'info',
      resume ? 'session_resumed' : 'session_start',
      resume
        ? 'Sesión retomada.'
        : `Sesión iniciada (${cp.kind === 'manual' ? 'manual' : 'programada'}).`,
      { sessionId: cp.sessionId, plannedActions: cp.plannedActions },
    );

    void this.loop(run)
      .catch(async (error: unknown) => {
        await logEvent('error', 'runner_exception', 'Error inesperado en la sesión.', {
          detail: error instanceof Error ? error.message : String(error),
        });
        this.abort('driver_error');
      })
      .finally(() => this.finish(run));
    return true;
  }

  /** Closes a checkpoint left behind by a worker that died, without running it. */
  async closeStale(cp: ActiveSessionCheckpoint, timezone: string): Promise<void> {
    const now = Date.now();
    await db.sessions.update(cp.sessionId, {
      endedAt: now,
      doneActions: cp.doneActions,
      outcome: 'interrupted',
      stopReason: 'interrupted',
    });
    await setPlanSessionStatus(cp.planDate, cp.sessionId, 'interrupted');
    await updateState(now, timezone, (s) => ({ ...s, activeSession: null }));
    await closeManagedTab(timezone).catch(() => undefined);
    await logEvent(
      'warn',
      'session_end',
      'Sesión interrumpida (el navegador o el proceso de fondo se cerró).',
      {
        sessionId: cp.sessionId,
        reason: 'interrupted',
      },
    );
  }

  /** Called for every validated capture coming from the managed tab during a session. */
  async onCapture(capture: Capture): Promise<void> {
    const run = this.active;
    if (!run) return;
    const now = Date.now();
    run.cp.captures++;
    const parseFailure = !capture.ok && capture.status === 200 && !capture.graphqlErrors;
    if (parseFailure) run.cp.parseFailures++;
    // Stop and hand the capture to the runner before any database write.
    const block = blockReasonForCapture(capture);
    if (block) this.abort(block);
    this.bus.push(capture);

    if (capture.ok) {
      await recordCaptureOutcome(
        capture.operation,
        { kind: 'success', missingPaths: capture.missingPaths },
        now,
      );
    } else if (parseFailure) {
      await recordCaptureOutcome(
        capture.operation,
        { kind: 'parseFailure', missingPaths: capture.missingPaths ?? [] },
        now,
      );
    } else {
      await recordCaptureOutcome(capture.operation, { kind: 'httpError' }, now);
    }
    if (block) {
      await logEvent('error', 'block_signal', 'Señal de bloqueo en una respuesta de Instagram.', {
        operation: capture.operation,
        status: capture.status,
        reason: block,
      });
    }
  }

  // ---------- internals ----------

  private sleep(ms: number): Promise<void> {
    return this.wait(ms * (this.options.timeScale ?? 1));
  }

  /** Interruptible wait (resolves early on abort). Not scaled. */
  private wait(ms: number): Promise<void> {
    const run = this.active;
    return new Promise((resolve) => {
      if (!run || run.stopReason) return resolve();
      const done = () => {
        clearTimeout(timer);
        run.wakers.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      run.wakers.add(done);
    });
  }

  private async waitCapture(
    filter: (c: Capture) => boolean,
    timeoutMs: number,
    since: number,
  ): Promise<Capture | null> {
    const result = await Promise.race([
      this.bus.waitFor(filter, timeoutMs, since),
      this.wait(timeoutMs + 50).then(() => null),
    ]);
    return result ?? this.bus.latest(filter, since);
  }

  private async drive(run: ActiveRun, command: DriverCommand): Promise<DriverResult> {
    if (run.stopReason || run.tabId === null) return { ok: false, failure: 'unexpected_page' };
    const result = await sendDriverCommand(run.tabId, command);
    if (!result.ok) {
      if (result.failure === 'not_logged_in') this.abort('login_required');
      else if (result.failure === 'challenge') this.abort('challenge');
      else if (result.failure === 'blocked_dialog') this.abort('action_blocked_dialog');
    }
    return result;
  }

  private async typeText(run: ActiveRun, text: string): Promise<boolean> {
    for (const char of Array.from(text)) {
      if (run.stopReason) return false;
      const r = await this.drive(run, { kind: 'typeChar', char });
      if (!r.ok) return false;
      await this.sleep(keystrokeDelayMs(this.rng));
    }
    return true;
  }

  private async decisionContext(run: ActiveRun): Promise<DecisionContext> {
    const settings = await loadSettings();
    run.settings = settings;
    const tz = settings.schedule.timezone;
    const now = Date.now();
    const today = dateKeyOf(now, tz);
    const plan = await db.plan.get(today);
    const quota = await getQuota(today, plan?.quota);
    const capSearches = Math.min(plan?.quota.searches ?? quota.plannedSearches, HARD_CAPS.searches);
    const capProfiles = Math.min(plan?.quota.profiles ?? quota.plannedProfiles, HARD_CAPS.profiles);
    const state = await getState(now, tz);
    const history = (await db.queries.toArray()).map((q) => ({ text: q.text, ranAt: q.ranAt }));
    const combos = buildQueryCombos(
      settings.businessKeywords,
      settings.locations,
      settings.queryTemplate,
    );
    return {
      now,
      deadline: run.cp.deadline,
      plannedActions: run.cp.plannedActions,
      doneActions: run.cp.doneActions,
      searchesLeft: Math.max(0, capSearches - quota.searches),
      profilesLeft: Math.max(0, capProfiles - quota.profiles),
      pendingCandidates: await countPendingCandidates(),
      queriesAvailable: countAvailableQueries(combos, history, now, settings.queryCooldownDays),
      paused: settings.schedule.paused,
      killSwitch: checkKillSwitch(state.killSwitch, now),
      withinWindow: isWithinWindow(
        now,
        tz,
        settings.schedule.windowStart,
        settings.schedule.windowEnd,
      ),
    };
  }

  private async checkpoint(run: ActiveRun): Promise<void> {
    run.cp.lastStepAt = Date.now();
    const cp = { ...run.cp };
    await updateState(cp.lastStepAt, run.settings.schedule.timezone, (s) => ({
      ...s,
      activeSession: s.activeSession?.sessionId === cp.sessionId ? cp : s.activeSession,
    }));
    await db.sessions.update(cp.sessionId, {
      doneActions: cp.doneActions,
      searches: run.searches,
      profiles: run.profiles,
    });
  }

  private async preflight(run: ActiveRun): Promise<boolean> {
    try {
      run.tabId = await ensureManagedTab(run.settings.tabMode, run.settings.schedule.timezone);
    } catch {
      run.tabId = null;
    }
    if (run.tabId === null) {
      this.abort('tab_unavailable');
      return false;
    }
    for (let i = 0; i < READY_ATTEMPTS && !run.stopReason; i++) {
      const probe = await this.drive(run, { kind: 'probe' });
      if (probe.ok) {
        if (probe.page.challenge) this.abort('challenge');
        else if (probe.page.loggedIn === false) this.abort('login_required');
        else if (probe.page.blockedDialog) this.abort('action_blocked_dialog');
        return !run.stopReason;
      }
      await this.sleep(2_000);
    }
    this.abort('tab_unavailable');
    return false;
  }

  private async loop(run: ActiveRun): Promise<void> {
    if (!(await this.preflight(run))) return;
    while (!run.stopReason) {
      const next = decideNextAction(await this.decisionContext(run));
      if (next.kind === 'stop') {
        this.abort(next.reason);
        break;
      }
      const result =
        next.kind === 'search' ? await this.doSearch(run) : await this.doOpenProfile(run);
      if (run.stopReason) break;

      if (result === 'driver_failure') {
        run.cp.consecutiveDriverFailures++;
        if (run.cp.consecutiveDriverFailures >= DRIVER_FAILURE_LIMIT) this.abort('driver_error');
      } else {
        run.cp.consecutiveDriverFailures = 0;
      }
      run.cp.doneActions++;
      if (
        run.cp.captures >= PARSE_FAILURE_MIN_SAMPLES &&
        run.cp.parseFailures / run.cp.captures > PARSE_FAILURE_RATE_LIMIT
      ) {
        this.abort('parse_failure_rate');
      }
      await this.checkpoint(run);
      if (run.stopReason) break;
      if (result === 'results') {
        // Fresh results are on screen: glance at them and click, like a person would.
        await this.sleep(glanceDelayMs(this.rng));
        continue;
      }
      if (shouldScroll(this.rng))
        await this.drive(run, { kind: 'scroll', dy: scrollDelta(this.rng) });
      await this.sleep(nextActionDelayMs(this.rng));
    }
  }

  private async triageAndStore(
    run: ActiveRun,
    users: (TriageInput & { pk: string })[],
    source: LeadSource,
    queryId: number | null,
  ): Promise<number> {
    const now = Date.now();
    let added = 0;
    for (const u of users) {
      const known = await isKnownLead(u.pk, now, run.settings.refetchAfterDays);
      const d = triageCandidate(u, run.settings, { known });
      const existing = await db.candidates.get(u.pk);
      if (existing) {
        // A lead whose data went stale may be opened again.
        if (!known && d.decision === 'open' && existing.triage === 'opened') {
          await db.candidates.update(u.pk, {
            triage: 'pending',
            attempts: 0,
            priority: d.priority,
            seenAt: now,
          });
          added++;
        }
        continue;
      }
      const isNew = await putCandidateIfNew({
        pk: u.pk,
        username: u.username,
        fullName: u.fullName,
        socialContext: u.socialContext,
        queryId,
        source,
        seenAt: now,
        triage: d.decision === 'open' ? 'pending' : 'skipped',
        skipReason: d.decision === 'skip' ? d.reason : null,
        priority: d.decision === 'open' ? d.priority : 0,
      });
      if (isNew && d.decision === 'open') added++;
    }
    return added;
  }

  private async doSearch(run: ActiveRun): Promise<StepResult> {
    const settings = run.settings;
    const now = Date.now();
    const history = (await db.queries.toArray()).map((q) => ({ text: q.text, ranAt: q.ranAt }));
    const combos = buildQueryCombos(
      settings.businessKeywords,
      settings.locations,
      settings.queryTemplate,
    );
    const [combo] = selectQueries(combos, history, now, settings.queryCooldownDays, this.rng, 1);
    if (!combo) return 'nothing_to_do';

    if (!(await this.drive(run, { kind: 'openSearch' })).ok) return 'driver_failure';
    if (!(await this.drive(run, { kind: 'clearSearch' })).ok) return 'driver_failure';
    const mark = this.bus.mark();
    if (!(await this.typeText(run, combo.text))) return run.stopReason ? 'ok' : 'driver_failure';
    const typedMark = this.bus.mark();

    const today = dateKeyOf(Date.now(), settings.schedule.timezone);
    await incrementQuota(today, 'searches');
    run.searches++;

    const capture = await this.waitSearchResults(combo.text, mark, typedMark);

    const queryId = await db.queries.add({
      text: combo.text,
      keyword: combo.keyword,
      location: combo.location,
      ranAt: Date.now(),
      usersReturned: 0,
      newCandidates: 0,
      sessionId: run.cp.sessionId,
    });

    if (!capture) {
      await logEvent('warn', 'capture_missing', 'No se recibió la respuesta de la búsqueda.', {
        operation: 'search',
      });
      return 'driver_failure';
    }
    if (capture.operation !== 'search' || !capture.ok || !capture.data) return 'ok';

    const users = capture.data.users;
    if (users.length === 0) {
      run.cp.consecutiveZeroResults++;
      if (run.cp.consecutiveZeroResults >= ZERO_RESULTS_STREAK_LIMIT)
        this.abort('zero_results_streak');
    } else {
      run.cp.consecutiveZeroResults = 0;
    }
    const added = await this.triageAndStore(
      run,
      users.map((u) => ({ ...u, isPrivate: null })),
      { type: 'search', query: combo.text, depth: 0 },
      queryId ?? null,
    );
    await db.queries.update(queryId, { usersReturned: users.length, newCandidates: added });
    return added > 0 ? 'results' : 'ok';
  }

  /**
   * Waits for the response to the typed query. An exact match on the query hint ends the wait at
   * once. Responses without a usable hint also count: take the latest one seen since typing began
   * (or the first one after typing, up to the timeout), then allow a short settle window in case a
   * newer one follows, since responses to earlier keystrokes can arrive late.
   */
  private async waitSearchResults(
    text: string,
    mark: number,
    typedMark: number,
  ): Promise<Capture | null> {
    const key = queryKey(text);
    const exact = (c: Capture) =>
      c.operation === 'search' && c.hints.query !== undefined && queryKey(c.hints.query) === key;
    const usable = (c: Capture) =>
      exact(c) || (c.operation === 'search' && c.hints.query === undefined);

    const exactSeen = this.bus.latest(exact, mark);
    if (exactSeen) return exactSeen;
    const found =
      this.bus.latest(usable, mark) ??
      (await this.waitCapture(usable, SEARCH_CAPTURE_TIMEOUT_MS, typedMark));
    if (!found || exact(found)) return found;

    const newer = await this.waitCapture(usable, SEARCH_SETTLE_MS, this.bus.mark());
    return newer ?? found;
  }

  private async doOpenProfile(run: ActiveRun): Promise<StepResult> {
    const [candidate] = await pendingCandidates(1);
    if (!candidate) return 'nothing_to_do';
    const settings = run.settings;
    const uname = candidate.username.toLowerCase();
    const mark = this.bus.mark();

    // First try the result as it is on screen; otherwise look the username up in the search box.
    // The lookup is part of opening this profile, so it counts as a profile open, not a search.
    let clicked = await this.drive(run, { kind: 'clickResult', username: candidate.username });
    if (!clicked.ok && !run.stopReason) {
      const opened =
        (await this.drive(run, { kind: 'openSearch' })).ok &&
        (await this.drive(run, { kind: 'clearSearch' })).ok &&
        (await this.typeText(run, candidate.username));
      if (opened)
        clicked = await this.drive(run, { kind: 'clickResult', username: candidate.username });
    }
    if (run.stopReason) return 'ok';
    if (!clicked.ok) {
      await recordCandidateFailure(candidate.pk);
      return 'driver_failure';
    }

    const tz = settings.schedule.timezone;
    await incrementQuota(dateKeyOf(Date.now(), tz), 'profiles');
    run.profiles++;

    const capture = await this.waitCapture(
      (c) =>
        c.operation === 'profile' &&
        (c.data?.pk === candidate.pk ||
          c.data?.username.toLowerCase() === uname ||
          c.hints.userId === candidate.pk ||
          c.hints.username?.toLowerCase() === uname),
      PROFILE_CAPTURE_TIMEOUT_MS,
      mark,
    );
    if (!capture || capture.operation !== 'profile' || !capture.ok || !capture.data) {
      await recordCandidateFailure(candidate.pk);
      if (!capture) {
        await logEvent('warn', 'capture_missing', 'No se recibió la respuesta del perfil.', {
          operation: 'profile',
        });
      }
      await this.drive(run, { kind: 'back' });
      return capture ? 'ok' : 'driver_failure';
    }
    const profile = capture.data;

    await this.sleep(dwellMs(this.rng));
    if (shouldScroll(this.rng)) {
      await this.drive(run, { kind: 'scroll', dy: Math.abs(scrollDelta(this.rng)) });
      await this.sleep(dwellMs(this.rng) / 2);
    }
    const timeline = this.bus.latest(
      (c) =>
        c.operation === 'timeline' &&
        c.ok &&
        (c.data?.username == null || c.data.username.toLowerCase() === uname),
      mark,
    );
    const timelineData = timeline?.operation === 'timeline' ? (timeline.data ?? null) : null;

    const score = scoreProfile(profile, timelineData, settings, Date.now());
    await upsertLead(profile, score, candidate.source, Date.now());
    await markCandidate(candidate.pk, 'opened');
    if (score.qualified) {
      await logEvent('info', 'lead_saved', `Lead calificado (${score.score} pts).`, {
        username: profile.username,
        score: score.score,
      });
    }

    if (
      !run.stopReason &&
      settings.snowballEnabled &&
      score.qualified &&
      score.score >= settings.snowballMinScore &&
      candidate.source.depth < settings.snowballDepth
    ) {
      await this.expandChaining(run, profile.pk, candidate.source.depth + 1);
    }

    await this.drive(run, { kind: 'back' });
    return 'ok';
  }

  /** Opens "similar accounts" on the current profile. Counts as one profile open. */
  private async expandChaining(run: ActiveRun, fromPk: string, depth: number): Promise<void> {
    const ctx = await this.decisionContext(run);
    if (ctx.profilesLeft <= 0) return;
    const mark = this.bus.mark();
    const r = await this.drive(run, { kind: 'expandChaining' });
    if (!r.ok) return;
    await incrementQuota(dateKeyOf(Date.now(), run.settings.schedule.timezone), 'profiles');
    run.profiles++;
    const capture = await this.waitCapture(
      (c) =>
        c.operation === 'chaining' &&
        (c.hints.targetId === undefined || c.hints.targetId === fromPk) &&
        (c.hints.userId === undefined || c.hints.userId === fromPk),
      CHAINING_CAPTURE_TIMEOUT_MS,
      mark,
    );
    if (!capture || capture.operation !== 'chaining' || !capture.ok || !capture.data) return;
    await this.sleep(dwellMs(this.rng) / 2);
    await this.triageAndStore(
      run,
      capture.data.users.map((u) => ({ ...u, socialContext: null })),
      { type: 'chaining', fromPk, depth },
      null,
    );
  }

  private async finish(run: ActiveRun): Promise<void> {
    clearInterval(run.keepalive);
    for (const wake of [...run.wakers]) wake();
    const reason: StopReason = run.stopReason ?? 'interrupted';
    const outcome = outcomeFor(reason);
    const now = Date.now();
    const tz = run.settings.schedule.timezone;
    try {
      await db.sessions.update(run.cp.sessionId, {
        endedAt: now,
        doneActions: run.cp.doneActions,
        searches: run.searches,
        profiles: run.profiles,
        outcome,
        stopReason: reason,
      });
      await setPlanSessionStatus(run.cp.planDate, run.cp.sessionId, planStatusFor(outcome));
      await updateState(now, tz, (s) => ({
        ...s,
        activeSession: null,
        killSwitch: isBlockReason(reason)
          ? recordBlockEvent(s.killSwitch, reason, now)
          : s.killSwitch,
      }));
      await logEvent(
        isBlockReason(reason) ? 'error' : outcome === 'completed' ? 'info' : 'warn',
        'session_end',
        'Sesión terminada.',
        {
          sessionId: run.cp.sessionId,
          reason,
          actions: run.cp.doneActions,
          searches: run.searches,
          profiles: run.profiles,
        },
      );
      if (isBlockReason(reason)) await notifyBlock(reason);
    } finally {
      this.active = null;
      this.bus.reset();
      await closeManagedTab(tz).catch(() => undefined);
      await browser.alarms.clear(WATCHDOG_ALARM);
      this.onFinished();
    }
  }
}

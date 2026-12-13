import type { ChainingUser, ProfileSnapshot, SearchUser } from '@/core/types';
import type { Capture, DriverCommand, DriverResult, PageState } from '@/messaging/protocol';

/**
 * Scripted stand-in for the managed Instagram tab, used by background tests. It answers driver
 * commands like the content script would and emits normalized captures like the observer would.
 * All data is synthetic.
 */
export interface FakeInstagramScript {
  searchUsers?: (query: string) => SearchUser[];
  profiles?: Record<string, ProfileSnapshot>;
  /** HTTP status for profile responses (default 200). */
  profileStatus?: number;
  chainingUsers?: ChainingUser[];
  loggedIn?: boolean;
  failOpenSearch?: boolean;
  /** Search responses carry no query hint (Instagram changed where it sends the query). */
  omitQueryHint?: boolean;
}

export class FakeInstagram {
  typed = '';
  readonly commands: DriverCommand['kind'][] = [];
  /** Timestamps (ms) of every driver command, in order. */
  readonly times: number[] = [];
  private currentProfile: ProfileSnapshot | null = null;

  constructor(
    private readonly emit: (capture: Capture) => void,
    private readonly script: FakeInstagramScript = {},
  ) {}

  private page(): PageState {
    return {
      url: 'https://www.instagram.com/explore/',
      loggedIn: this.script.loggedIn ?? true,
      challenge: false,
      blockedDialog: false,
      searchInputVisible: true,
    };
  }

  private later(capture: Capture): void {
    setTimeout(() => this.emit(capture), 1);
  }

  handle(command: DriverCommand): Promise<DriverResult> {
    this.commands.push(command.kind);
    this.times.push(Date.now());
    const ok: DriverResult = { ok: true, page: this.page() };
    if (command.kind !== 'probe' && this.script.loggedIn === false) {
      return Promise.resolve({ ok: false, failure: 'not_logged_in' });
    }
    switch (command.kind) {
      case 'probe':
      case 'back':
      case 'scroll':
        return Promise.resolve(ok);
      case 'openSearch':
        return Promise.resolve(
          this.script.failOpenSearch ? { ok: false, failure: 'search_button_not_found' } : ok,
        );
      case 'clearSearch':
        this.typed = '';
        return Promise.resolve(ok);
      case 'typeChar': {
        this.typed += command.char;
        const users = this.script.searchUsers?.(this.typed) ?? [];
        this.later({
          operation: 'search',
          ok: true,
          status: 200,
          hints: this.script.omitQueryHint ? {} : { query: this.typed },
          capturedAt: Date.now(),
          data: { users },
        });
        return Promise.resolve(ok);
      }
      case 'clickResult': {
        const profile = this.script.profiles?.[command.username];
        if (!profile) return Promise.resolve({ ok: false, failure: 'result_not_found' });
        this.currentProfile = profile;
        const status = this.script.profileStatus ?? 200;
        this.later(
          status === 200
            ? {
                operation: 'profile',
                ok: true,
                status,
                hints: { username: profile.username },
                capturedAt: Date.now(),
                data: profile,
              }
            : {
                operation: 'profile',
                ok: false,
                status,
                hints: { username: profile.username },
                capturedAt: Date.now(),
              },
        );
        return Promise.resolve(ok);
      }
      case 'expandChaining': {
        const target = this.currentProfile;
        if (!target) return Promise.resolve({ ok: false, failure: 'chaining_button_not_found' });
        this.later({
          operation: 'chaining',
          ok: true,
          status: 200,
          hints: { targetId: target.pk },
          capturedAt: Date.now(),
          data: { users: this.script.chainingUsers ?? [] },
        });
        return Promise.resolve(ok);
      }
    }
  }
}

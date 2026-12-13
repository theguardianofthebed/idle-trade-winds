// Which game this is: the version, and for a build made by a workflow, the day it was made.
// (So that an old game left on the disk can be told from the newest one — Issue 23.)
// The three values are written in when the page is built (vite.config.ts): the version from package.json,
// the channel and the stamp (LTW_BUILD = 2026-12-13-1310_49f131f) from the environment of the workflow that builds it.
declare const __LTW_VERSION__: string | undefined;
declare const __LTW_CHANNEL__: string | undefined;
declare const __LTW_BUILD__: string | undefined;

export interface Build {
  /** "0.6.0" */
  version: string;
  /** 'release' = a numbered release · 'test' = the nightly test build · '' = run from the source */
  channel: string;
  /** when it was built, Korean time ("2026-12-13", "13:10"), and the commit ("49f131f"); empty when run from the source */
  day: string;
  time: string;
  sha: string;
}

export function readBuild(version: string | undefined, channel: string | undefined, stamp: string | undefined): Build {
  // the stamp: "2026-12-13-1310_49f131f" (day, time, commit; the time and the commit may be missing)
  const m = /^(\d{4}-\d{2}-\d{2})(?:-(\d{2})(\d{2}))?(?:_(\w+))?$/.exec(stamp ?? '');
  return { version: version || '0.0.0', channel: channel === 'test' || channel === 'release' ? channel : '', day: m?.[1] ?? '', time: m?.[2] ? `${m[2]}:${m[3]}` : '', sha: m?.[4] ?? '' };
}

export const BUILD: Build = readBuild(
  typeof __LTW_VERSION__ === 'undefined' ? undefined : __LTW_VERSION__,
  typeof __LTW_CHANNEL__ === 'undefined' ? undefined : __LTW_CHANNEL__,
  typeof __LTW_BUILD__ === 'undefined' ? undefined : __LTW_BUILD__,
);

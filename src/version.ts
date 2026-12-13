// Which game this is: the version, and for a build made by a workflow, the day it was made.
// (So that an old game left on the disk can be told from the newest one — Issue 23.)
// The three values are written in when the page is built (vite.config.ts): the version from package.json,
// the channel and the stamp from the environment of the workflow that builds it.
declare const __LTW_VERSION__: string | undefined;
declare const __LTW_CHANNEL__: string | undefined;
declare const __LTW_BUILD__: string | undefined;

export interface Build {
  /** "0.6.0" */
  version: string;
  /** 'release' = a numbered release · 'test' = the nightly test build · '' = run from the source */
  channel: string;
  /** the day it was built, Korean time ("2026-12-13"), and the commit ("49f131f"); empty when run from the source */
  day: string;
  sha: string;
}

export function readBuild(version: string | undefined, channel: string | undefined, stamp: string | undefined): Build {
  const [day = '', sha = ''] = /^\d{4}-\d{2}-\d{2}(_\w+)?$/.test(stamp ?? '') ? stamp!.split('_') : [];
  return { version: version || '0.0.0', channel: channel === 'test' || channel === 'release' ? channel : '', day, sha };
}

export const BUILD: Build = readBuild(
  typeof __LTW_VERSION__ === 'undefined' ? undefined : __LTW_VERSION__,
  typeof __LTW_CHANNEL__ === 'undefined' ? undefined : __LTW_CHANNEL__,
  typeof __LTW_BUILD__ === 'undefined' ? undefined : __LTW_BUILD__,
);

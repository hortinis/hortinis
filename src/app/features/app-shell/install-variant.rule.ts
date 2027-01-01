/** How Hortinis can be installed from this browser, or `none` when it offers no help with it. */
export type InstallVariant =
  'chromium-phone' | 'chromium-desktop' | 'firefox-android' | 'ios-safari' | 'ios-other' | 'none';

export interface BrowserFacts {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
  /** Whether this page is the installed app rather than a browser tab. */
  readonly standalone: boolean;
}

export function installVariant({
  userAgent,
  maxTouchPoints,
  standalone,
}: BrowserFacts): InstallVariant {
  if (standalone) {
    return 'none';
  }
  // An iPad asks for desktop pages by default and then names itself a Mac; no Mac has touch.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) {
    // Every browser there is built on Safari and most add their own name to its user agent.
    const safari =
      /Version\/.*Safari\//.test(userAgent) &&
      !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\//.test(userAgent);
    return safari ? 'ios-safari' : 'ios-other';
  }
  const android = /Android/.test(userAgent);
  if (/Firefox\//.test(userAgent)) {
    return android ? 'firefox-android' : 'none';
  }
  if (/Chrome\//.test(userAgent)) {
    return android ? 'chromium-phone' : 'chromium-desktop';
  }
  return 'none';
}

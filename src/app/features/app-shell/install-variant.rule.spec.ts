import { installVariant, type InstallVariant } from './install-variant.rule';

const webKit = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const iPhone = `Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) ${webKit}`;
const mac = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${webKit}`;
const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0';

const browsers: [name: string, userAgent: string, touch: number, expected: InstallVariant][] = [
  [
    'Chrome on Android',
    `Mozilla/5.0 (Linux; Android 10; K) ${chrome} Mobile Safari/537.36`,
    5,
    'chromium-phone',
  ],
  [
    'Edge on Android',
    `Mozilla/5.0 (Linux; Android 10; K) ${chrome} Mobile Safari/537.36 EdgA/148.0.0.0`,
    5,
    'chromium-phone',
  ],
  [
    'Chrome on a computer',
    `Mozilla/5.0 (X11; Linux x86_64) ${chrome} Safari/537.36`,
    0,
    'chromium-desktop',
  ],
  [
    'Chrome on a Mac',
    `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${chrome} Safari/537.36`,
    0,
    'chromium-desktop',
  ],
  [
    'Edge on a computer',
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Safari/537.36 Edg/148.0.0.0`,
    0,
    'chromium-desktop',
  ],
  [
    'Firefox on Android',
    'Mozilla/5.0 (Android 16; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0',
    5,
    'firefox-android',
  ],
  [
    'Firefox on a computer',
    'Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0',
    0,
    'none',
  ],
  ['Safari on an iPhone', `${iPhone} Version/26.1 Mobile/15E148 Safari/604.1`, 5, 'ios-safari'],
  ['Chrome on an iPhone', `${iPhone} CriOS/148.0 Mobile/15E148 Safari/604.1`, 5, 'ios-other'],
  ['Firefox on an iPhone', `${iPhone} FxiOS/150.0 Mobile/15E148 Safari/604.1`, 5, 'ios-other'],
  [
    'Edge on an iPhone',
    `${iPhone} Version/26.0 EdgiOS/148.0 Mobile/15E148 Safari/604.1`,
    5,
    'ios-other',
  ],
  ['Safari on an iPad, named as a Mac', `${mac} Version/26.1 Safari/605.1.15`, 5, 'ios-safari'],
  ['Chrome on an iPad, named as a Mac', `${mac} CriOS/148.0 Safari/605.1.15`, 5, 'ios-other'],
  [
    'Safari on an iPad',
    `Mozilla/5.0 (iPad; CPU OS 26_1 like Mac OS X) ${webKit} Version/26.1 Mobile/15E148 Safari/604.1`,
    5,
    'ios-safari',
  ],
  ['Safari on a Mac', `${mac} Version/26.1 Safari/605.1.15`, 0, 'none'],
];

describe('installVariant', () => {
  it.each(browsers)('%s', (_name, userAgent, maxTouchPoints, expected) => {
    expect(installVariant({ userAgent, maxTouchPoints, standalone: false })).toBe(expected);
    expect(installVariant({ userAgent, maxTouchPoints, standalone: true })).toBe('none');
  });
});

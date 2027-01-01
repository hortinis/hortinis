import { type AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { type DownloadFailure, type DownloadState } from './catalog-download';
import { type ProgressView } from './catalog-progress';
import { type ServerRelease } from './catalog-server.rule';

const megabyte = 1_000_000;

/** "18 MB". A size shown before a download is at least 1 MB. */
function megabytes(language: AppLanguage, count: number): string {
  return language.text('megabytes', { size: language.number(count) });
}

/** The sizes of a release. The total adds the rounded parts, so that they agree on screen. */
export function releaseSizes(
  language: AppLanguage,
  { dataBytes, photoBytes }: ServerRelease,
): { data: string; photos: string; total: string } {
  const [data, photos] = [dataBytes, photoBytes].map((bytes) =>
    Math.max(1, Math.round(bytes / megabyte)),
  ) as [number, number];
  return {
    data: megabytes(language, data),
    photos: megabytes(language, photos),
    total: megabytes(language, data + photos),
  };
}

/** The part being downloaded or checked; `null` when no download runs. */
export function downloadProgress(language: AppLanguage, state: DownloadState): ProgressView | null {
  switch (state.step) {
    case 'data':
    case 'photos': {
      const { step, received, total } = state;
      return {
        label: language.text(step === 'data' ? 'catalogData' : 'catalogPhotos'),
        text: language.text('catalogReceived', {
          received: megabytes(language, Math.round(received / megabyte)),
          total: megabytes(language, Math.max(1, Math.round(total / megabyte))),
        }),
        value: total ? received / total : 0,
      };
    }
    case 'checking':
      return {
        label: language.text('catalogData'),
        text: language.text('catalogChecking'),
        value: 1,
      };
    default:
      return null;
  }
}

export interface FailureText {
  readonly title: MessageKey;
  /** What happened; the strip shows only this. Missing for an import error with its own text. */
  readonly text?: MessageKey;
  readonly help?: MessageKey;
}

/** How to tell a failed download. `restartReady`: a newer version of the app waits for a restart. */
export function failureText(failure: DownloadFailure, restartReady: boolean): FailureText {
  const title = 'catalogNotDownloaded';
  switch (failure) {
    case 'server':
      return { title, text: 'serverFailed', help: 'serverFailedHelp' };
    case 'files':
      return { title, text: 'fileFailed', help: 'fileFailedHelp' };
    case 'space':
      return { title, text: 'spaceFailed', help: 'spaceFailedHelp' };
    case 'version':
      return restartReady
        ? { title, text: 'versionFailed', help: 'versionFailedHelp' }
        : { title, text: 'versionNotReady', help: 'versionNotReadyHelp' };
    case 'photos':
      return { title: 'photosNotDownloaded', text: 'photosNotDownloadedText' };
    case 'photos-space':
      return { title: 'photosNotDownloaded', text: 'spaceFailed', help: 'spaceFailedHelp' };
    case 'other':
      return { title };
  }
}

/** What happened and what to do, in full. */
export function failureReason(
  language: AppLanguage,
  { failure, error }: Extract<DownloadState, { step: 'failed' }>,
  restartReady: boolean,
): string {
  const { text, help } = failureText(failure, restartReady);
  if (!text) {
    return error
      ? language.text(error.key, error.parameters)
      : language.text('catalogOperationFailed');
  }
  return help ? `${language.text(text)} ${language.text(help)}` : language.text(text);
}

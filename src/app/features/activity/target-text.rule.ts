import { type Language } from '../../localization/app-language';
import { plantNameText } from '../planting/crop-search.rule';
import { type TargetDetails } from '../activity';

/**
 * A work target written in full, so two plantings of one crop differ: "Basil · Herb spiral",
 * "Tomato · Sun Gold · Patio container", or the space name for a whole space.
 */
export function targetText(target: TargetDetails, language: Language): string {
  if (target.kind === 'space') {
    return target.spaceName;
  }
  const names = [target.crop, ...(target.variety ? [target.variety] : [])].map(
    (name) => plantNameText(name, language).text,
  );
  return [...names, target.spaceName].join(' · ');
}

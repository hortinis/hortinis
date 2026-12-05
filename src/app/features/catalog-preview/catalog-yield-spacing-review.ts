import { CatalogImportError, object } from './catalog-record';
import {
  type ReviewLocale,
  describe,
  reviewValueContext,
  reviewValueLines,
} from './catalog-review-value.rule';

interface ReviewScope {
  id: string;
  label: string;
  catalogSubjectId: string | null;
  kind?: string;
  parentScopeId?: string | null;
}

interface ReviewEvidence {
  id: string;
  sourceRecord: string;
  release: string;
  locator: string;
  url: string;
  originalValue?: unknown;
}

interface ReviewClaim {
  id: string;
  topic: string;
  domain?: string;
  interpretation?: { kind: string; notes: string };
  implementation?: { status: string; predicate: string | null; notes: string };
  recommendation: 'select' | 'alternative' | 'defer';
  scopeIds: string[];
  evidenceIds: string[];
  conditions: {
    geography: string | null;
    growingSystem: string | null;
    lifeStage: string | null;
    eventAnchor: string | null;
    measurementMedium: string | null;
    qualifications: string[];
  };
  reason: string;
  value: unknown;
}

interface ReviewRevision {
  id: string;
  revision: number;
  latest: boolean;
  plant: { label: string; catalogSubjectId: string | null; scopeNotes: string };
  packet: { sha256: string };
  scopes: ReviewScope[];
  evidence: ReviewEvidence[];
  claims: ReviewClaim[];
  approval: {
    approvedClaimIds: string[];
    approvedOn: string;
    revision: number;
    packetSha256: string;
    notes?: string;
  } | null;
}

export interface YieldSpacingReview {
  catalogVersion: string;
  publishable: false;
  reviews: ReviewRevision[];
}

export function readYieldSpacingReview(value: unknown, catalogVersion: string): YieldSpacingReview {
  const data = object(value);
  const { reviews } = data;
  const invalid = () => new CatalogImportError('catalogInvalidYieldSpacingReview');
  if (
    data['catalogVersion'] !== catalogVersion ||
    data['publishable'] !== false ||
    !Array.isArray(reviews) ||
    !reviews.every(validRevision)
  ) {
    throw invalid();
  }
  const revisions = new Map<string, number>();
  const keys = new Set<string>();
  for (const review of reviews) {
    const key = revisionKey(review);
    if (keys.has(key)) {
      throw invalid();
    }
    keys.add(key);
    revisions.set(review.id, Math.max(review.revision, revisions.get(review.id) ?? 0));
  }
  if (reviews.some((review) => review.latest !== (review.revision === revisions.get(review.id)))) {
    throw invalid();
  }
  return { ...data, catalogVersion, publishable: false, reviews };
}

function validRevision(value: unknown): value is ReviewRevision {
  const { id, revision, latest, plant, packet, scopes, evidence, claims, approval } = object(value);
  const { label, catalogSubjectId, scopeNotes } = object(plant);
  const { sha256 } = object(packet);
  if (
    !isText(id) ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    typeof latest !== 'boolean' ||
    !isText(label) ||
    !nullableText(catalogSubjectId) ||
    typeof scopeNotes !== 'string' ||
    typeof sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(sha256) ||
    !validRows(scopes, validScope) ||
    !validRows(evidence, validEvidence) ||
    !validRows(claims, validClaim)
  ) {
    return false;
  }

  const scopeIds = new Set(scopes.map((scope) => scope.id));
  const evidenceIds = new Set(evidence.map((item) => item.id));
  if (
    claims.some(
      (claim) =>
        !claim.scopeIds.every((key) => scopeIds.has(key)) ||
        !claim.evidenceIds.every((key) => evidenceIds.has(key)),
    )
  ) {
    return false;
  }
  if (approval === null) {
    return true;
  }
  const approved = object(approval);
  const selectable = new Set(
    claims.filter((claim) => claim.recommendation === 'select').map((claim) => claim.id),
  );
  return (
    approved['status'] === 'validated' &&
    approved['packetId'] === id &&
    approved['revision'] === revision &&
    approved['packetSha256'] === sha256 &&
    isText(approved['approvedOn']) &&
    (approved['notes'] === undefined || typeof approved['notes'] === 'string') &&
    textArray(approved['approvedClaimIds']) &&
    new Set(approved['approvedClaimIds']).size === approved['approvedClaimIds'].length &&
    approved['approvedClaimIds'].every((key) => selectable.has(key))
  );
}

function validRows<T extends { id: string }>(
  rows: unknown,
  valid: (row: unknown) => row is T,
): rows is T[] {
  return (
    Array.isArray(rows) &&
    rows.every(valid) &&
    new Set(rows.map(({ id }) => id)).size === rows.length
  );
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function nullableText(value: unknown): boolean {
  return value === null || isText(value);
}

function textArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isText);
}

function validScope(value: unknown): value is ReviewScope {
  const { id, label, catalogSubjectId, kind, parentScopeId } = object(value);
  return (
    isText(id) &&
    isText(label) &&
    nullableText(catalogSubjectId) &&
    (kind === undefined || isText(kind)) &&
    (parentScopeId === undefined || nullableText(parentScopeId))
  );
}

function validEvidence(value: unknown): value is ReviewEvidence {
  const { id, sourceRecord, release, locator, url } = object(value);
  const protocol = typeof url === 'string' ? URL.parse(url)?.protocol : undefined;
  return (
    isText(id) &&
    isText(sourceRecord) &&
    isText(release) &&
    isText(locator) &&
    (protocol === 'http:' || protocol === 'https:')
  );
}

function validClaim(value: unknown): value is ReviewClaim {
  const claim = object(value);
  const { id, topic, recommendation, scopeIds, evidenceIds, conditions, reason } = claim;
  const { geography, growingSystem, lifeStage, eventAnchor, measurementMedium, qualifications } =
    object(conditions);
  const { domain, interpretation, implementation } = claim;
  return (
    isText(id) &&
    isText(topic) &&
    (domain === undefined || isText(domain)) &&
    (interpretation === undefined ||
      (isText(object(interpretation)['kind']) &&
        typeof object(interpretation)['notes'] === 'string')) &&
    (implementation === undefined ||
      (isText(object(implementation)['status']) &&
        nullableText(object(implementation)['predicate']) &&
        typeof object(implementation)['notes'] === 'string')) &&
    (recommendation === 'select' ||
      recommendation === 'alternative' ||
      recommendation === 'defer') &&
    textArray(scopeIds) &&
    scopeIds.length > 0 &&
    textArray(evidenceIds) &&
    [geography, growingSystem, lifeStage, eventAnchor, measurementMedium].every(nullableText) &&
    textArray(qualifications) &&
    typeof reason === 'string' &&
    Object.hasOwn(claim, 'value')
  );
}

export function unboundReviewScopes(data: YieldSpacingReview | undefined) {
  const options = new Map<string, string>();
  for (const review of data?.reviews ?? []) {
    for (const scope of review.scopes) {
      if (scope.catalogSubjectId === null) {
        options.set(
          scopeKey(review, scope),
          scope.label === review.plant.label
            ? scope.label
            : `${scope.label} (${review.plant.label})`,
        );
      }
    }
    if (!review.scopes.length && review.plant.catalogSubjectId === null) {
      options.set(scopeKey(review), review.plant.label);
    }
  }
  return [...options].sort(([, a], [, b]) => a.localeCompare(b));
}

/** Catalog subject IDs the review refers to; each must exist in the imported catalog. */
export function reviewSubjectIds(data: YieldSpacingReview): Set<string> {
  const ids = new Set<string>();
  for (const { plant, scopes } of data.reviews) {
    for (const id of [plant.catalogSubjectId, ...scopes.map((scope) => scope.catalogSubjectId)]) {
      if (id) {
        ids.add(id);
      }
    }
  }
  return ids;
}

/** Claim domains in the order the review section offers them as topics. */
export function reviewDomains(data: YieldSpacingReview | undefined): string[] {
  const domains = new Set(
    data?.reviews.flatMap(({ claims }) => claims.map(({ domain }) => domain ?? '')),
  );
  domains.delete('');
  return [...domains].sort();
}

export function reviewRevisions(
  data: YieldSpacingReview | undefined,
  subjectId: string,
  unboundScope: string,
  domain: string,
  locale: ReviewLocale,
) {
  return (data?.reviews ?? [])
    .flatMap((review) => {
      const selectedScopes = review.scopes.filter((scope) =>
        unboundScope
          ? scope.catalogSubjectId === null && scopeKey(review, scope) === unboundScope
          : scope.catalogSubjectId === subjectId,
      );
      const emptyPacket =
        !review.scopes.length &&
        (unboundScope
          ? review.plant.catalogSubjectId === null && scopeKey(review) === unboundScope
          : review.plant.catalogSubjectId === subjectId);
      if (!selectedScopes.length && !emptyPacket) {
        return [];
      }

      const selectedIds = new Set(selectedScopes.map(({ id }) => id));
      if (
        domain &&
        !review.claims.some(
          (claim) => claim.domain === domain && claim.scopeIds.some((id) => selectedIds.has(id)),
        )
      ) {
        return [];
      }
      const approvedIds = new Set(review.approval?.approvedClaimIds);
      const scopes = new Map(review.scopes.map((scope) => [scope.id, scope]));
      return [
        {
          key: revisionKey(review),
          label: review.plant.label,
          scopeNotes: review.plant.scopeNotes,
          revision: review.revision,
          latest: review.latest,
          packetSha256: review.packet.sha256,
          approval: review.approval,
          claims: review.claims
            .filter(
              (claim) =>
                claim.scopeIds.some((id) => selectedIds.has(id)) &&
                (!domain || claim.domain === domain),
            )
            .map((claim) => ({
              ...claim,
              scopes: claim.scopeIds.flatMap((id) => {
                const scope = scopes.get(id);
                return scope
                  ? [
                      {
                        ...scope,
                        parentLabel: scope.parentScopeId
                          ? scopes.get(scope.parentScopeId)?.label
                          : undefined,
                      },
                    ]
                  : [];
              }),
              sources: review.evidence
                .filter(({ id }) => claim.evidenceIds.includes(id))
                .map((source) => ({
                  ...source,
                  original:
                    source.originalValue === undefined
                      ? undefined
                      : describe(source.originalValue, locale),
                })),
              approvedOn: approvedIds.has(claim.id) ? review.approval?.approvedOn : undefined,
              lines: reviewValueLines(claim.value, locale),
              context: reviewValueContext(claim.value),
            })),
        },
      ];
    })
    .sort((a, b) => Number(b.latest) - Number(a.latest) || b.revision - a.revision);
}

function scopeKey(review: ReviewRevision, scope?: ReviewScope): string {
  return JSON.stringify([review.id, scope?.id ?? null]);
}

function revisionKey(review: ReviewRevision): string {
  return JSON.stringify([review.id, review.revision]);
}

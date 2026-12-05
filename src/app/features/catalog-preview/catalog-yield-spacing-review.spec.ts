import {
  readYieldSpacingReview,
  reviewDomains,
  reviewRevisions,
  reviewSubjectIds,
  unboundReviewScopes,
} from './catalog-yield-spacing-review';

const crop = 'c4-plant-concepts-crop';
const cultivar = 'c4-cultivars-named';
const sha = (digit: string) => digit.repeat(64);

function claim(id: string, domain: string, scopeIds: string[], value: unknown) {
  return {
    id,
    topic: `${id} topic`,
    domain,
    recommendation: 'select',
    scopeIds,
    evidenceIds: ['pe_1'],
    conditions: {
      geography: 'France',
      growingSystem: 'home garden',
      lifeStage: null,
      eventAnchor: null,
      measurementMedium: 'soil',
      qualifications: [],
    },
    interpretation: { kind: 'source-explicit', notes: 'Supplier guidance.' },
    implementation: { status: 'planned', predicate: null, notes: 'Pending admission.' },
    reason: 'Exact supplier figure.',
    value,
  };
}

function revision(revisionNumber: number, latest: boolean, approval: unknown) {
  return {
    id: 'pr_1',
    revision: revisionNumber,
    latest,
    plant: { label: 'Crop', catalogSubjectId: crop, scopeNotes: '' },
    packet: { sha256: sha(String(revisionNumber)) },
    scopes: [
      {
        id: 'ps_crop',
        label: 'Crop',
        catalogSubjectId: crop,
        inCatalog: true,
        kind: 'generic',
        parentScopeId: null,
      },
      {
        id: 'ps_named',
        label: 'Named',
        catalogSubjectId: cultivar,
        inCatalog: true,
        kind: 'cultivar',
        parentScopeId: 'ps_crop',
      },
      {
        id: 'ps_trial',
        label: 'Trial clone',
        catalogSubjectId: null,
        inCatalog: false,
        kind: 'cultivar',
        parentScopeId: 'ps_crop',
      },
    ],
    evidence: [
      {
        id: 'pe_1',
        sourceRecord: 'Supplier listing',
        release: 'unknown',
        locator: 'Sowing',
        url: 'https://example.org/listing',
        originalValue: { soilF: 65 },
      },
    ],
    claims: [
      claim('yield', 'harvest', ['ps_crop'], { amount: 2, unit: 'kg/m2', timeBasis: 'crop-cycle' }),
      claim('sowing', 'planting', ['ps_named'], { weeks: 2 }),
      claim('frost', 'temperature', ['ps_trial'], { ratingF: 10 }),
    ],
    approval,
  };
}

const approvalOf = (claimIds: string[]) => ({
  status: 'validated',
  packetId: 'pr_1',
  revision: 1,
  packetSha256: sha('1'),
  approvedOn: '2026-11-27',
  approvedClaimIds: claimIds,
});

const document = (approval = approvalOf(['yield'])) =>
  readYieldSpacingReview(
    {
      catalogVersion: '2026.11.28',
      publishable: false,
      reviews: [revision(1, false, approval), revision(2, true, null)],
    },
    '2026.11.28',
  );

describe('Yield, spacing, temperature and establishment review', () => {
  it('keeps cultivar claims on their exact scope and names the parent', () => {
    const [current] = reviewRevisions(document(), cultivar, '', '', 'en');
    expect(current?.latest).toBe(true);
    expect(current?.claims.map(({ id }) => id)).toEqual(['sowing']);
    expect(current?.claims[0]?.scopes[0]).toMatchObject({ kind: 'cultivar', parentLabel: 'Crop' });
    expect(current?.claims[0]?.lines).toEqual(['2 weeks']);
    expect(current?.claims[0]?.sources[0]?.original).toBe('soil: 65°F');
    expect(current?.claims[0]?.approvedOn).toBeUndefined();

    const [trialScope] = unboundReviewScopes(document());
    expect(trialScope?.[1]).toBe('Trial clone (Crop)');
    const trial = reviewRevisions(document(), '', trialScope![0], '', 'en');
    expect(trial.flatMap(({ claims }) => claims.map(({ id }) => id))).toEqual(['frost', 'frost']);
  });

  it('shows an earlier curator approval only on its packet revision', () => {
    const [current, earlier] = reviewRevisions(document(), crop, '', '', 'en');
    expect(current?.revision).toBe(2);
    expect(current?.approval).toBeNull();
    expect(current?.claims[0]?.approvedOn).toBeUndefined();
    expect(earlier?.revision).toBe(1);
    expect(earlier?.packetSha256).toBe(sha('1'));
    expect(earlier?.claims[0]).toMatchObject({ id: 'yield', approvedOn: '2026-11-27' });
  });

  it('lists every catalog subject the review refers to', () => {
    expect([...reviewSubjectIds(document())].sort()).toEqual([cultivar, crop]);
  });

  it('filters revisions by topic', () => {
    expect(reviewDomains(document())).toEqual(['harvest', 'planting', 'temperature']);
    expect(reviewRevisions(document(), crop, '', 'temperature', 'en')).toEqual([]);
    expect(reviewRevisions(document(), crop, '', 'harvest', 'en')).toHaveLength(2);
  });

  it('rejects an approval recorded for another packet revision', () => {
    expect(() => document({ ...approvalOf(['yield']), revision: 2 })).toThrow();
    expect(() => document({ ...approvalOf(['yield']), packetSha256: sha('2') })).toThrow();
    expect(() => document(approvalOf(['yield', 'yield']))).toThrow();
  });
});

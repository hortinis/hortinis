import {
  catalogOffer,
  type InstalledCatalog,
  type ServerRelease,
  serverRelease,
} from './catalog-server.rule';

const manifest = {
  catalogVersion: 'r2',
  requiredArtifacts: [{ byteSize: 10 }, { byteSize: 20 }],
  optionalArtifacts: [{ byteSize: 5 }],
};
const photoIndex = {
  assets: [
    { path: 'a', byteSize: 100 },
    { path: 'b', byteSize: 50 },
    { path: 'a', byteSize: 100 },
  ],
};

describe('serverRelease', () => {
  it('adds the sizes of the files, and of each photo once', () => {
    expect(serverRelease(manifest, photoIndex)).toEqual({
      version: 'r2',
      dataBytes: 35,
      photoBytes: 150,
    });
  });

  it.each([
    ['null', null, photoIndex],
    ['text', 'hello', photoIndex],
    ['another document', { version: 1 }, photoIndex],
    ['a file without a size', { ...manifest, requiredArtifacts: [{}] }, photoIndex],
    ['no version', { ...manifest, catalogVersion: undefined }, photoIndex],
    ['no photo index', manifest, {}],
  ])('recognizes no release in %s', (_label, file, index) => {
    expect(serverRelease(file, index)).toBeUndefined();
  });
});

describe('catalogOffer', () => {
  const release: ServerRelease = { version: 'r2', dataBytes: 1, photoBytes: 1 };
  const catalog = (
    version: string,
    photos: InstalledCatalog['photos'] = 'installed',
  ): InstalledCatalog => ({ id: version, version, installedAt: new Date(0), photos });

  it.each([
    ['nothing without a release', null, {}, null],
    ['a first catalog', release, {}, 'first'],
    ['a newer one', release, { active: catalog('r1'), previous: catalog('r0') }, 'new'],
    ['nothing for the active one', release, { active: catalog('r2') }, null],
    ['its photos when they are missing', release, { active: catalog('r2', 'missing') }, 'photos'],
    ['no photos when it has none', release, { active: catalog('r2', 'none') }, null],
    [
      'nothing for the previous one, after a restore',
      release,
      { active: catalog('r1'), previous: catalog('r2') },
      null,
    ],
  ] as const)('offers %s', (_label, server, installed, expected) => {
    expect(catalogOffer(server, installed)).toBe(expected);
  });
});

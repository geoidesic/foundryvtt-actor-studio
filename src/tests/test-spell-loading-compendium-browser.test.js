import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  collectSpellListTargets,
  buildCompendiumBrowserFilters,
  extractPackCollectionFromUuid,
  filterDocumentsByGasSources,
  detectMissingSpellListSources,
  mapSpellDocToAvailableSpell,
  fetchClassSpellsViaCompendiumBrowser,
  getSpellActivationDisplay,
  getSpellComponentsDisplay,
  normalizeSpellActivation
} from '~/src/helpers/spellLoading.js';

describe('spellLoading CompendiumBrowser helpers', () => {
  const SRD_CURE = 'Compendium.dnd5e.spells.Item.srdCureWounds00';
  const PHB_CURE = 'Compendium.dnd-players-handbook.spells.Item.phbsplCureWounds';
  const SRD_FIREBALL = 'Compendium.dnd5e.spells.Item.srdFireball000';
  const PHB_FIREBALL = 'Compendium.dnd-players-handbook.spells.Item.phbsplFireball0';
  const HOMEBREW = 'Compendium.world.custom-spells.Item.homebrewBolt00';

  describe('extractPackCollectionFromUuid', () => {
    it('extracts dotted pack collections from Foundry UUIDs', () => {
      expect(extractPackCollectionFromUuid(SRD_CURE)).toBe('dnd5e.spells');
      expect(extractPackCollectionFromUuid(PHB_CURE)).toBe('dnd-players-handbook.spells');
      expect(extractPackCollectionFromUuid(HOMEBREW)).toBe('world.custom-spells');
      expect(extractPackCollectionFromUuid(null)).toBe(null);
      expect(extractPackCollectionFromUuid('Actor.abc')).toBe(null);
    });
  });

  describe('collectSpellListTargets', () => {
    it('collects identifiers and uuids from class SpellLists (cross-SRD ready)', () => {
      const registry = {
        forType: vi.fn((type, identifier) => {
          if (type === 'class' && identifier === 'artificer') {
            return {
              metadata: { type: 'class', identifier: 'artificer' },
              identifiers: new Set(['cure-wounds', 'fire-bolt']),
              uuids: new Set([SRD_CURE, 'Compendium.dnd5e.spells.Item.srdFireBolt000']),
              indexes: [
                { name: 'Cure Wounds', system: { identifier: 'cure-wounds' }, uuid: SRD_CURE },
                { name: 'Fire Bolt', system: { identifier: 'fire-bolt' } }
              ]
            };
          }
          return null;
        })
      };

      const targets = collectSpellListTargets('Artificer', { registry });
      expect(registry.forType).toHaveBeenCalledWith('class', 'artificer');
      expect(registry.forType).toHaveBeenCalledWith('subclass', 'artificer');
      expect(targets.hasTargets).toBe(true);
      expect(targets.spellIdentifiers.has('cure-wounds')).toBe(true);
      expect(targets.spellIdentifiers.has('fire-bolt')).toBe(true);
      expect(targets.spellUuids.has(SRD_CURE)).toBe(true);
      expect(targets.spellNames.has('cure wounds')).toBe(true);
    });

    it('supports multiple class identifiers', () => {
      const registry = {
        forType: vi.fn((type, identifier) => {
          if (type !== 'class') return null;
          if (identifier === 'wizard') {
            return {
              identifiers: new Set(['magic-missile']),
              uuids: new Set(['Compendium.dnd5e.spells.Item.mm']),
              indexes: [{ name: 'Magic Missile', system: { identifier: 'magic-missile' } }]
            };
          }
          if (identifier === 'cleric') {
            return {
              identifiers: new Set(['bless']),
              uuids: new Set(['Compendium.dnd5e.spells.Item.bless']),
              indexes: [{ name: 'Bless', system: { identifier: 'bless' } }]
            };
          }
          return null;
        })
      };

      const targets = collectSpellListTargets(['Wizard', 'Cleric'], { registry });
      expect(targets.spellIdentifiers.has('magic-missile')).toBe(true);
      expect(targets.spellIdentifiers.has('bless')).toBe(true);
    });

    it('returns hasTargets false when registry missing or empty', () => {
      expect(collectSpellListTargets('wizard', { registry: null }).hasTargets).toBe(false);
      expect(collectSpellListTargets('wizard', {
        registry: { forType: () => null }
      }).hasTargets).toBe(false);
    });
  });

  describe('buildCompendiumBrowserFilters', () => {
    it('prefers identifier filters for cross-SRD matching', () => {
      const filters = buildCompendiumBrowserFilters({
        spellIdentifiers: new Set(['cure-wounds', 'fire-bolt']),
        spellUuids: new Set([SRD_CURE])
      });
      expect(filters).toHaveLength(1);
      expect(filters[0]).toEqual({
        k: 'system.identifier',
        o: 'in',
        v: expect.any(Set)
      });
      expect([...filters[0].v].sort()).toEqual(['cure-wounds', 'fire-bolt']);
    });

    it('falls back to uuid filter when identifiers are unavailable', () => {
      const filters = buildCompendiumBrowserFilters({
        spellIdentifiers: new Set(),
        spellUuids: new Set([SRD_CURE, SRD_FIREBALL])
      });
      expect(filters).toEqual([{
        k: 'uuid',
        o: 'in',
        v: expect.any(Set)
      }]);
      expect(filters[0].v.has(SRD_CURE)).toBe(true);
    });

    it('returns empty filters when nothing to match', () => {
      expect(buildCompendiumBrowserFilters({
        spellIdentifiers: new Set(),
        spellUuids: new Set()
      })).toEqual([]);
    });
  });

  describe('filterDocumentsByGasSources', () => {
    it('keeps only spells from GAS-configured packs (CB may search more widely)', () => {
      const packs = [
        { collection: 'dnd-players-handbook.spells' },
        { collection: 'world.custom-spells' }
      ];
      const docs = [
        { name: 'Cure Wounds', uuid: PHB_CURE, pack: 'dnd-players-handbook.spells' },
        { name: 'Cure Wounds', uuid: SRD_CURE, pack: 'dnd5e.spells' },
        { name: "Bob's Bolt", uuid: HOMEBREW, pack: 'world.custom-spells' }
      ];

      const filtered = filterDocumentsByGasSources(docs, packs);
      expect(filtered.map((d) => d.uuid)).toEqual([PHB_CURE, HOMEBREW]);
    });

    it('orders results by GAS pack priority so name-dedupe keeps the preferred source', () => {
      const packs = [
        { collection: 'dnd-players-handbook.spells' },
        { collection: 'dnd5e.spells' }
      ];
      const docs = [
        { name: 'Cure Wounds', uuid: SRD_CURE, pack: 'dnd5e.spells' },
        { name: 'Cure Wounds', uuid: PHB_CURE, pack: 'dnd-players-handbook.spells' }
      ];

      const filtered = filterDocumentsByGasSources(docs, packs);
      expect(filtered.map((d) => d.uuid)).toEqual([PHB_CURE, SRD_CURE]);
    });

    it('derives pack from uuid when doc.pack is missing', () => {
      const packs = [{ collection: 'dnd-players-handbook.spells' }];
      const filtered = filterDocumentsByGasSources(
        [{ name: 'Fireball', uuid: PHB_FIREBALL }],
        packs
      );
      expect(filtered).toHaveLength(1);
      expect(filtered[0].uuid).toBe(PHB_FIREBALL);
    });
  });

  describe('detectMissingSpellListSources', () => {
    it('reports SpellList identifiers not found in GAS-filtered results', () => {
      const targets = {
        spellIdentifiers: new Set(['cure-wounds', 'fire-bolt', 'magic-missile']),
        spellUuids: new Set([SRD_CURE])
      };
      const found = [
        { name: 'Cure Wounds', uuid: PHB_CURE, system: { identifier: 'cure-wounds' } }
      ];
      const missing = detectMissingSpellListSources(targets, found);
      expect(missing.missingIdentifiers.sort()).toEqual(['fire-bolt', 'magic-missile']);
      expect(missing.missingCount).toBe(2);
      expect(missing.expectedCount).toBe(3);
      expect(missing.foundCount).toBe(1);
    });
  });

  describe('mapSpellDocToAvailableSpell', () => {
    it('maps modern method/prepared fields without touching deprecated preparation getter', () => {
      const mapped = mapSpellDocToAvailableSpell({
        id: 'abc',
        name: 'Cure Wounds',
        img: 'icons/cure.svg',
        type: 'spell',
        uuid: PHB_CURE,
        system: {
          level: 1,
          school: 'evo',
          method: 'prepared',
          prepared: false,
          components: { vocal: true },
          description: { value: 'heal' },
          activation: { type: 'action' }
        },
        labels: { classes: 'Artificer' }
      });

      expect(mapped).toMatchObject({
        _id: 'abc',
        name: 'Cure Wounds',
        uuid: PHB_CURE,
        system: {
          level: 1,
          school: 'evo',
          preparation: { mode: 'prepared', prepared: false }
        }
      });
    });

    it('preserves dnd5e 3.x activation.cost and properties for display', () => {
      const mapped = mapSpellDocToAvailableSpell({
        id: 'abc',
        name: 'Cure Wounds',
        img: 'icons/cure.svg',
        type: 'spell',
        uuid: PHB_CURE,
        system: {
          level: 1,
          school: 'evo',
          preparation: { mode: 'prepared', prepared: false },
          properties: new Set(['vocal', 'somatic', 'material']),
          activation: { type: 'action', cost: 1, condition: '' }
        },
        labels: {}
      });

      expect(mapped.system.activation).toMatchObject({ type: 'action', value: 1, cost: 1 });
      expect(mapped.system.properties).toEqual(['vocal', 'somatic', 'material']);
      expect(getSpellActivationDisplay(mapped)).toBe('A');
      expect(getSpellComponentsDisplay(mapped)).toBe('V, S, M');
    });
  });

  describe('spell activation / component display (#243)', () => {
    it('normalizes cost (v3) and value (v4+)', () => {
      expect(normalizeSpellActivation({ type: 'bonus', cost: 1 })).toEqual({
        type: 'bonus',
        value: 1
      });
      expect(normalizeSpellActivation({ type: 'reaction', value: 1 })).toEqual({
        type: 'reaction',
        value: 1
      });
      expect(normalizeSpellActivation(null)).toEqual({ type: '', value: null });
    });

    it('maps activation types to A/B/R/S/N badges', () => {
      expect(getSpellActivationDisplay({ system: { activation: { type: 'action', cost: 1 } } })).toBe('A');
      expect(getSpellActivationDisplay({ system: { activation: { type: 'bonus', value: 1 } } })).toBe('B');
      expect(getSpellActivationDisplay({ system: { activation: { type: 'reaction' } } })).toBe('R');
      expect(getSpellActivationDisplay({ system: { activation: { type: 'special' } } })).toBe('S');
      expect(getSpellActivationDisplay({ system: { activation: { type: 'none' } } })).toBe('N');
      expect(getSpellActivationDisplay({ system: { activation: {} } })).toBe('N');
      expect(getSpellActivationDisplay({ system: {} })).toBe('N');
    });

    it('keeps timed activations readable', () => {
      expect(getSpellActivationDisplay({
        system: { activation: { type: 'minute', cost: 10 } }
      })).toBe('10 minute');
    });

    it('reads VSM from properties or legacy components', () => {
      expect(getSpellComponentsDisplay({
        system: { properties: ['vocal', 'material'] }
      })).toBe('V, M');
      expect(getSpellComponentsDisplay({
        system: { components: { vocal: true, somatic: true, material: false } }
      })).toBe('V, S');
      expect(getSpellComponentsDisplay({ system: {} })).toBe('');
    });
  });

  describe('fetchClassSpellsViaCompendiumBrowser', () => {
    const gasPacks = [{ collection: 'dnd-players-handbook.spells' }];

    const artificerList = {
      metadata: { type: 'class', identifier: 'artificer' },
      identifiers: new Set(['cure-wounds', 'fireball']),
      uuids: new Set([SRD_CURE, SRD_FIREBALL]),
      indexes: [
        { name: 'Cure Wounds', system: { identifier: 'cure-wounds' } },
        { name: 'Fireball', system: { identifier: 'fireball' } }
      ]
    };

    const registry = {
      forType: (type, identifier) => (
        type === 'class' && identifier === 'artificer' ? artificerList : null
      )
    };

    it('loads cross-SRD spells by identifier and post-filters to GAS sources', async () => {
      const fetchFn = vi.fn(async () => ([
        {
          id: 'phb-cure',
          name: 'Cure Wounds',
          img: '',
          type: 'spell',
          uuid: PHB_CURE,
          pack: 'dnd-players-handbook.spells',
          system: { level: 1, school: 'evo', identifier: 'cure-wounds', method: 'prepared', prepared: false }
        },
        {
          id: 'srd-cure',
          name: 'Cure Wounds',
          img: '',
          type: 'spell',
          uuid: SRD_CURE,
          pack: 'dnd5e.spells',
          system: { level: 1, school: 'evo', identifier: 'cure-wounds', method: 'prepared', prepared: false }
        },
        {
          id: 'phb-fb',
          name: 'Fireball',
          img: '',
          type: 'spell',
          uuid: PHB_FIREBALL,
          pack: 'dnd-players-handbook.spells',
          system: { level: 3, school: 'evo', identifier: 'fireball', method: 'prepared', prepared: false }
        }
      ]));

      const result = await fetchClassSpellsViaCompendiumBrowser({
        classIdentifiers: 'Artificer',
        packs: gasPacks,
        registry,
        fetchFn,
        documentClass: { metadata: { name: 'Item' } }
      });

      expect(result.ok).toBe(true);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      const [, options] = fetchFn.mock.calls[0];
      expect(options.types).toEqual(new Set(['spell']));
      expect(options.filters[0].k).toBe('system.identifier');
      expect(result.spells.map((s) => s.uuid).sort()).toEqual([PHB_CURE, PHB_FIREBALL].sort());
      expect(result.missing.missingCount).toBe(0);
    });

    it('detects missing SpellList entries when GAS sources lack matches', async () => {
      const fetchFn = vi.fn(async () => ([
        {
          id: 'phb-cure',
          name: 'Cure Wounds',
          type: 'spell',
          uuid: PHB_CURE,
          pack: 'dnd-players-handbook.spells',
          system: { level: 1, identifier: 'cure-wounds' }
        }
      ]));

      const result = await fetchClassSpellsViaCompendiumBrowser({
        classIdentifiers: 'artificer',
        packs: gasPacks,
        registry,
        fetchFn,
        documentClass: { metadata: { name: 'Item' } }
      });

      expect(result.ok).toBe(true);
      expect(result.missing.missingIdentifiers).toEqual(['fireball']);
    });

    it('signals fallback when CompendiumBrowser is unavailable', async () => {
      const result = await fetchClassSpellsViaCompendiumBrowser({
        classIdentifiers: 'artificer',
        packs: gasPacks,
        registry,
        fetchFn: null,
        documentClass: { metadata: { name: 'Item' } }
      });
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('unavailable');
    });

    it('signals fallback when CB returns only non-GAS packs', async () => {
      const fetchFn = vi.fn(async () => ([
        {
          id: 'srd-cure',
          name: 'Cure Wounds',
          type: 'spell',
          uuid: SRD_CURE,
          pack: 'dnd5e.spells',
          system: { identifier: 'cure-wounds' }
        }
      ]));

      const result = await fetchClassSpellsViaCompendiumBrowser({
        classIdentifiers: 'artificer',
        packs: gasPacks,
        registry,
        fetchFn,
        documentClass: { metadata: { name: 'Item' } }
      });

      expect(result.ok).toBe(false);
      expect(result.reason).toBe('filtered-empty');
    });

    it('signals fallback when fetch throws', async () => {
      const fetchFn = vi.fn(async () => {
        throw new Error('CB boom');
      });

      const result = await fetchClassSpellsViaCompendiumBrowser({
        classIdentifiers: 'artificer',
        packs: gasPacks,
        registry,
        fetchFn,
        documentClass: { metadata: { name: 'Item' } }
      });

      expect(result.ok).toBe(false);
      expect(result.reason).toBe('fetch-error');
      expect(result.error).toBeInstanceOf(Error);
    });

    it('signals fallback when SpellList has no targets', async () => {
      const result = await fetchClassSpellsViaCompendiumBrowser({
        classIdentifiers: 'fighter',
        packs: gasPacks,
        registry: { forType: () => null },
        fetchFn: vi.fn(),
        documentClass: { metadata: { name: 'Item' } }
      });
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('no-targets');
    });

    it('uses uuid filters when SpellList identifiers cannot be resolved (pack missing)', async () => {
      const uuidOnlyRegistry = {
        forType: () => ({
          metadata: { type: 'class', identifier: 'artificer' },
          identifiers: new Set(),
          uuids: new Set([SRD_CURE]),
          indexes: []
        })
      };
      const fetchFn = vi.fn(async (_doc, options) => {
        expect(options.filters[0].k).toBe('uuid');
        return [{
          id: 'srd-cure',
          name: 'Cure Wounds',
          type: 'spell',
          uuid: SRD_CURE,
          pack: 'dnd5e.spells',
          system: { identifier: 'cure-wounds' }
        }];
      });

      const result = await fetchClassSpellsViaCompendiumBrowser({
        classIdentifiers: 'artificer',
        packs: [{ collection: 'dnd5e.spells' }],
        registry: uuidOnlyRegistry,
        fetchFn,
        documentClass: { metadata: { name: 'Item' } }
      });

      expect(result.ok).toBe(true);
      expect(result.spells[0].uuid).toBe(SRD_CURE);
    });
  });

  describe('warnAboutMissingSpellSources', () => {
    it('notifies GMs and skips players', async () => {
      const { warnAboutMissingSpellSources } = await import('~/src/helpers/spellLoading.js');
      const notify = vi.fn();
      const logWarn = vi.fn();
      const missing = {
        missingCount: 2,
        missingIdentifiers: ['fire-bolt', 'magic-missile'],
        expectedCount: 3,
        foundCount: 1
      };

      warnAboutMissingSpellSources(missing, 'Artificer', {
        localize: (key, data) => `${key}:${data.missing}`,
        notify,
        logWarn,
        isGM: true
      });
      expect(notify).toHaveBeenCalledWith('Spells.MissingSources:2');
      expect(logWarn).toHaveBeenCalled();

      notify.mockClear();
      warnAboutMissingSpellSources(missing, 'Artificer', {
        localize: (key) => key,
        notify,
        logWarn,
        isGM: false
      });
      expect(notify).not.toHaveBeenCalled();
    });
  });
});

describe('loadAvailableSpells CompendiumBrowser integration', () => {
  let spellModule;
  let getPacksFromSettings;
  let get;

  const PHB_CURE = 'Compendium.dnd-players-handbook.spells.Item.phbsplCureWounds';
  const SRD_CURE = 'Compendium.dnd5e.spells.Item.srdCureWounds00';

  beforeEach(async () => {
    vi.resetModules();

    global.window = globalThis;
    global.ui = { notifications: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
    global.foundry = { utils: { deepClone: (o) => JSON.parse(JSON.stringify(o)) } };
    global.game = {
      settings: { get: vi.fn((mod, key) => {
        if (key === 'enableCustomSpellListFiltering') return false;
        return true;
      }) },
      user: { isGM: true },
      modules: { get: vi.fn(() => ({ active: false })) },
      i18n: {
        localize: (k) => k,
        format: (k, data) => `${k}:${JSON.stringify(data)}`
      }
    };
    global.window.GAS = {
      log: { d: vi.fn(), w: vi.fn(), e: vi.fn(), g: vi.fn(), p: vi.fn() },
      dnd5eVersion: 4
    };
    global.dnd5e = {
      registry: {
        ready: Promise.resolve(),
        spellLists: {
          forType: vi.fn((type, identifier) => {
            if (type === 'class' && identifier === 'artificer') {
              return {
                metadata: { type: 'class', identifier: 'artificer' },
                identifiers: new Set(['cure-wounds']),
                uuids: new Set([SRD_CURE]),
                indexes: [{ name: 'Cure Wounds', system: { identifier: 'cure-wounds' } }]
              };
            }
            return null;
          })
        }
      },
      applications: {
        CompendiumBrowser: {
          fetch: vi.fn()
        }
      }
    };
    global.Item = { metadata: { name: 'Item' } };

    getPacksFromSettings = vi.fn(() => [
      { collection: 'dnd-players-handbook.spells', getDocuments: vi.fn(async () => []) }
    ]);

    // Override setup.js's inert svelte/store mock with real stores.
    vi.doMock('svelte/store', async () => {
      const actual = await vi.importActual('svelte/store');
      return {
        ...actual,
        get: (store) => {
          let value;
          const unsub = store.subscribe((v) => { value = v; });
          unsub();
          return value;
        }
      };
    });

    vi.doMock('~/src/helpers/Utility', () => ({
      getPacksFromSettings,
      extractItemsFromPacksAsync: vi.fn(async () => []),
      advancementEntriesToArray: vi.fn((v) => (Array.isArray(v) ? v : [])),
      localize: (key) => `GAS.${key}`
    }));

    vi.doMock('~/src/stores/index', async () => {
      const { writable } = await vi.importActual('svelte/store');
      return {
        readOnlyTabs: writable([]),
        characterClass: writable(null),
        characterSubClass: writable(null),
        isLevelUp: writable(false),
        newLevelValueForExistingClass: writable(false),
        levelUpClassObject: writable(null),
        classUuidForLevelUp: writable(null)
      };
    });

    vi.doMock('~/src/plugins/donation-tracker', () => ({
      default: {
        packHasDTFolders: () => false,
        getDTFolderIdsFromPack: () => []
      }
    }));

    ({ get } = await import('svelte/store'));
    spellModule = await import('~/src/stores/spellSelection.js');
  });

  it('uses CompendiumBrowser for dnd5e v4+ class filtering and warns on missing sources', async () => {
    dnd5e.applications.CompendiumBrowser.fetch.mockResolvedValue([
      {
        id: 'phb-cure',
        name: 'Cure Wounds',
        img: '',
        type: 'spell',
        uuid: PHB_CURE,
        pack: 'dnd-players-handbook.spells',
        system: { level: 1, school: 'evo', identifier: 'cure-wounds', method: 'prepared', prepared: false },
        labels: {}
      }
    ]);

    // Expand artificer list to include a missing identifier for warning coverage
    dnd5e.registry.spellLists.forType.mockImplementation((type, identifier) => {
      if (type === 'class' && identifier === 'artificer') {
        return {
          metadata: { type: 'class', identifier: 'artificer' },
          identifiers: new Set(['cure-wounds', 'fire-bolt']),
          uuids: new Set([SRD_CURE]),
          indexes: [
            { name: 'Cure Wounds', system: { identifier: 'cure-wounds' } },
            { name: 'Fire Bolt', system: { identifier: 'fire-bolt' } }
          ]
        };
      }
      return null;
    });

    await spellModule.loadAvailableSpells('Artificer');

    expect(dnd5e.applications.CompendiumBrowser.fetch).toHaveBeenCalled();
    const spells = get(spellModule.availableSpells);
    expect(spells).toHaveLength(1);
    expect(spells[0].uuid).toBe(PHB_CURE);
    expect(ui.notifications.warn).toHaveBeenCalled();
    expect(window.GAS.log.w).toHaveBeenCalled();
  });

  it('falls back to pack iteration when CompendiumBrowser fetch fails', async () => {
    dnd5e.applications.CompendiumBrowser.fetch.mockRejectedValue(new Error('nope'));

    const packDocs = [
      {
        id: 'legacy',
        name: 'Cure Wounds',
        img: '',
        type: 'spell',
        uuid: SRD_CURE,
        system: { level: 1, school: 'evo', identifier: 'cure-wounds', method: 'prepared', prepared: false },
        labels: { classes: 'Artificer' },
        _source: {}
      }
    ];
    getPacksFromSettings.mockReturnValue([
      {
        collection: 'dnd-players-handbook.spells',
        getDocuments: vi.fn(async () => packDocs)
      }
    ]);

    await spellModule.loadAvailableSpells('Artificer');

    const spells = get(spellModule.availableSpells);
    expect(spells.some((s) => s.uuid === SRD_CURE)).toBe(true);
  });

  it('does not use CompendiumBrowser on dnd5e v3', async () => {
    window.GAS.dnd5eVersion = 3;
    getPacksFromSettings.mockReturnValue([
      {
        collection: 'dnd5e.spells',
        getDocuments: vi.fn(async () => ([
          {
            id: '1',
            name: 'Fire Bolt',
            type: 'spell',
            uuid: 'Compendium.dnd5e.spells.Item.fb',
            system: { level: 0, school: 'evo' }
          }
        ])),
        getIndex: vi.fn(async () => new Map())
      }
    ]);

    await spellModule.loadAvailableSpells('Wizard');
    expect(dnd5e.applications.CompendiumBrowser.fetch).not.toHaveBeenCalled();
  });
});

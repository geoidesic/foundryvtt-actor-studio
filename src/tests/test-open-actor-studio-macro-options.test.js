import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/src/app/PCApplication.js', () => ({ default: vi.fn() }));
vi.mock('~/config/systems/dnd5e.json', () => ({ default: { actorTypes: { character: true } } }));
vi.mock('~/src/helpers/Utility', () => ({
  userHasRightPermissions: () => true,
  safeGetSetting: vi.fn(() => true),
}));
vi.mock('~/src/helpers/constants', () => ({
  MODULE_ID: 'foundryvtt-actor-studio',
}));
vi.mock('~/src/stores/index', () => ({
  resetStores: vi.fn(),
}));

describe('openActorStudio macro options (#221)', () => {
  let normalizeOpenActorStudioArgs;
  let resolveActorFolderId;

  beforeEach(async () => {
    vi.resetModules();

    const alice = { id: 'foldAlice', _id: 'foldAlice', name: 'Alice', type: 'Actor' };
    const bob = { id: 'foldBob', _id: 'foldBob', name: 'Bob', type: 'Actor' };
    const itemFolder = { id: 'foldItem', _id: 'foldItem', name: 'Alice', type: 'Item' };
    const folders = [alice, bob, itemFolder];

    globalThis.game = {
      folders: {
        get: (id) => folders.find((f) => f.id === id) ?? null,
        find: (predicate) => folders.find(predicate) ?? null,
        contents: folders,
      },
    };

    ({ normalizeOpenActorStudioArgs, resolveActorFolderId } = await import(
      '~/src/hooks/actorStudioStartButtons.js'
    ));
  });

  describe('normalizeOpenActorStudioArgs', () => {
    it('keeps positional name/folder/type args', () => {
      expect(normalizeOpenActorStudioArgs('[T]', 'Alice', 'character')).toEqual({
        actorName: '[T]',
        folderRef: 'Alice',
        actorType: 'character',
      });
    });

    it('accepts a macro options object with name/folder/type', () => {
      expect(normalizeOpenActorStudioArgs({
        name: '[T]',
        folder: 'Alice',
        type: 'character',
      })).toEqual({
        actorName: '[T]',
        folderRef: 'Alice',
        actorType: 'character',
      });
    });

    it('accepts actorName/folderName/actorType aliases', () => {
      expect(normalizeOpenActorStudioArgs({
        actorName: '[C] Hero',
        folderName: 'Bob',
        actorType: 'character',
      })).toEqual({
        actorName: '[C] Hero',
        folderRef: 'Bob',
        actorType: 'character',
      });
    });
  });

  describe('resolveActorFolderId', () => {
    it('returns null for empty refs so actors land in root', () => {
      expect(resolveActorFolderId('')).toBeNull();
      expect(resolveActorFolderId(null)).toBeNull();
      expect(resolveActorFolderId(undefined)).toBeNull();
    });

    it('resolves Actor folders by id', () => {
      expect(resolveActorFolderId('foldAlice')).toBe('foldAlice');
    });

    it('resolves Actor folders by name', () => {
      expect(resolveActorFolderId('Alice')).toBe('foldAlice');
      expect(resolveActorFolderId('Bob')).toBe('foldBob');
    });

    it('resolves Actor folders case-insensitively by name', () => {
      expect(resolveActorFolderId('alice')).toBe('foldAlice');
    });

    it('ignores non-Actor folders and falls back to root when missing', () => {
      // Item folder shares the name Alice but must not match
      expect(resolveActorFolderId('foldItem')).toBeNull();
      expect(resolveActorFolderId('Missing User')).toBeNull();
    });
  });
});

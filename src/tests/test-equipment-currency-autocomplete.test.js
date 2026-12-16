import { describe, it, expect } from 'vitest';
import {
  isFixedEquipmentEntry,
  canAutoCompleteStandaloneItems,
  isGroupNonEditable,
  getEquipmentItemClasses,
} from '../stores/equipmentSelections.js';

describe('Equipment currency auto-complete', () => {
  it('treats currency entries as fixed like linked', () => {
    expect(isFixedEquipmentEntry({ type: 'linked' })).toBe(true);
    expect(isFixedEquipmentEntry({ type: 'currency' })).toBe(true);
    expect(isFixedEquipmentEntry({ type: 'weapon' })).toBe(false);
  });

  it('auto-completes standalone AND groups that only contain linked + currency', () => {
    const items = [
      {
        _id: 'farmer-and',
        type: 'AND',
        children: [
          { _id: 'sickle', type: 'linked', key: 'Compendium.dnd5e.items.Item.iGKxi3VV3Phldp5d', label: 'Sickle' },
          { _id: 'tools', type: 'linked', key: 'Compendium.dnd5e.items.Item.8d2bQcnHXjpaZbDy', label: "Carpenter's Tools" },
          { _id: 'gp', type: 'currency', key: 'gp', count: 30, label: '30 GP' },
        ],
      },
    ];

    expect(canAutoCompleteStandaloneItems(items)).toBe(true);

    const group = { type: 'standalone', completed: true, items };
    expect(isGroupNonEditable(group)).toBe(true);
    expect(getEquipmentItemClasses(group, items[0].children[2], false)).toContain('selected');
  });

  it('does not auto-complete when a granular choice remains', () => {
    const items = [
      {
        _id: 'mixed-and',
        type: 'AND',
        children: [
          { _id: 'armor', type: 'linked', key: 'Compendium.dnd5e.items.Item.armor', label: 'Leather Armor' },
          { _id: 'weapon', type: 'weapon', count: 1, label: 'Simple Weapon' },
          { _id: 'gp', type: 'currency', key: 'gp', count: 15, label: '15 GP' },
        ],
      },
    ];

    expect(canAutoCompleteStandaloneItems(items)).toBe(false);
  });
});

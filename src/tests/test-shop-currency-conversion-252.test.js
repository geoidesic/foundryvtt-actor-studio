import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PurchaseHandler } from '../plugins/equipment-purchase/handlers/PurchaseHandler.js';

describe('Shop currency conversion regression (#252)', () => {
  let originalConfig;

  beforeEach(() => {
    originalConfig = global.CONFIG;
    // Mirror real CONFIG.DND5E.currencies: conversion = coins equal to 1 GP
    global.CONFIG = {
      DND5E: {
        currencies: {
          pp: { conversion: 0.1 },
          gp: { conversion: 1 },
          ep: { conversion: 2 },
          sp: { conversion: 10 },
          cp: { conversion: 100 },
          credits: { conversion: 1 }
        }
      }
    };
  });

  afterEach(() => {
    global.CONFIG = originalConfig;
  });

  it('treats rations (5sp) as affordable with 7gp remaining', () => {
    const remainingGoldInCopper = 700;
    const rations = {
      name: 'Rations',
      system: {
        price: {
          value: 5,
          denomination: 'sp'
        }
      }
    };

    const priceInCopper = PurchaseHandler.getItemCopperValue(rations, 1);

    expect(priceInCopper).toBe(50);
    expect(priceInCopper <= remainingGoldInCopper).toBe(true);
  });

  it('does not treat silver prices as gold', () => {
    const item = {
      name: 'Arrow',
      system: {
        price: {
          value: 5,
          denomination: 'sp'
        }
      }
    };

    // 5sp = 0.5gp = 50cp, not 5gp (500cp) or 50gp (5000cp)
    expect(PurchaseHandler.getItemCopperValue(item, 1)).toBe(50);
    expect(PurchaseHandler.formatCurrency(PurchaseHandler.getItemCopperValue(item, 1))).toEqual({
      gp: 0,
      sp: 5,
      cp: 0
    });
  });

  it('converts standard denominations using dnd5e coins-per-gp rates', () => {
    expect(PurchaseHandler.getDenominationMultiplier('cp')).toBe(1);
    expect(PurchaseHandler.getDenominationMultiplier('sp')).toBe(10);
    expect(PurchaseHandler.getDenominationMultiplier('ep')).toBe(50);
    expect(PurchaseHandler.getDenominationMultiplier('gp')).toBe(100);
    expect(PurchaseHandler.getDenominationMultiplier('pp')).toBe(1000);
  });

  it('uses CONFIG.DND5E currency conversions for custom denominations', () => {
    const item = {
      name: 'Rail Ticket',
      system: {
        price: {
          value: 3,
          denomination: 'credits'
        }
      }
    };

    // credits conversion 1 (= gp) => 100 copper per credit, so 3 credits = 300 copper
    expect(PurchaseHandler.getItemCopperValue(item, 1)).toBe(300);
  });

  it('falls back to default denomination table when CONFIG is unavailable', () => {
    global.CONFIG = undefined;

    const item = {
      name: 'Torch',
      system: {
        price: {
          value: 1,
          denomination: 'sp'
        }
      }
    };

    expect(PurchaseHandler.getItemCopperValue(item, 1)).toBe(10);
  });
});

import { TJSGameSettings } from '#runtime/svelte/store/fvtt/settings';
import { camelCaseToTitleCase } from '~/src/helpers/Utility'

import { MODULE_ID } from '~/src/helpers/constants';

const DT_MODULE_ID = 'donation-tracker';
const DT_DEVELOPER_LEVELS = ['member', 'benefactor', 'benefactorOfKnowledge'];

class DonationTrackerGameSettings extends TJSGameSettings {
   constructor() {
      super(MODULE_ID);
      this.#initializedKeys = new Set();
   }

   #initializedKeys;

   /**
    * Rank ids to register folder-name settings for.
    * Prefer live membership ranks; fall back to DT's world config / developer defaults
    * so registration does not depend on membershipReady succeeding.
    * @returns {string[]}
    */
   getRankKeys() {
      const ranks = game.membership?.RANKS;
      if (ranks && typeof ranks === 'object') {
         return Object.entries(ranks)
            .filter(([, value]) => value !== -1)
            .map(([key]) => key);
      }

      try {
         const server = game.settings.get(DT_MODULE_ID, 'server');
         if (server === '') return [...DT_DEVELOPER_LEVELS];

         const levels = game.settings.get(DT_MODULE_ID, 'membershipLevels')?.levels;
         if (Array.isArray(levels) && levels.length) {
            return levels.map((level) => level?.id).filter(Boolean);
         }
      } catch (e) {
         window.GAS?.log?.w?.('Unable to read Donation Tracker membership levels for settings registration', e);
      }

      return [];
   }

   isRegistered(key) {
      if (this.#initializedKeys.has(key)) return true;
      return Boolean(game.settings?.settings?.has?.(`${MODULE_ID}.${key}`));
   }

   init() {
      if (!game.modules.get(DT_MODULE_ID)?.active) return;

      window.GAS?.log?.i?.('Registering Actor Studio Donation Tracker integration');
      const namespace = this.namespace;
      const allSettings = [];

      const maybePush = (setting) => {
         if (this.isRegistered(setting.key)) return;
         allSettings.push(setting);
      };

      maybePush({
         namespace,
         key: 'enable-donation-tracker',
         options: {
            name: game.i18n.localize('GAS.Setting.DonationTrackerEnabled.Name'),
            hint: game.i18n.localize('GAS.Setting.DonationTrackerEnabled.Hint'),
            scope: 'world',
            config: true,
            type: Boolean,
            default: true,
            onchange: () => {}
         }
      });

      maybePush({
         namespace,
         key: 'enable-donation-tracker-unregistered-access',
         options: {
            name: game.i18n.localize('GAS.Setting.DonationTracker_UnregisteredAccess.Name'),
            hint: game.i18n.localize('GAS.Setting.DonationTracker_UnregisteredAccess.Hint'),
            scope: 'world',
            config: true,
            type: Boolean,
            default: false,
            onchange: () => {}
         }
      });

      for (const rank of this.getRankKeys()) {
         maybePush({
            namespace,
            key: `donation-tracker-rank-${rank}`,
            options: {
               name: `${camelCaseToTitleCase(rank)}`,
               hint: `${game.i18n.localize('GAS.Setting.DonationTrackerRank.Hint')}: ${camelCaseToTitleCase(rank)}`,
               scope: 'world',
               config: true,
               type: String,
               default: `${camelCaseToTitleCase(rank)}`,
               onchange: () => {}
            }
         });
      }

      if (!allSettings.length) return;

      this.registerAll(allSettings, !game.user.isGM);
      for (const setting of allSettings) {
         this.#initializedKeys.add(setting.key);
      }
   }
}

export default new DonationTrackerGameSettings();

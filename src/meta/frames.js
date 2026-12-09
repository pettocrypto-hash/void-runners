// The names of the card frames: the mastery ladder (2.1.4) and the abyss (2.2 A) give the same frames, so they read the
// same everywhere. Its own module because profile.js imports abyss.js and mastery.js imports profile.js – abyss.js
// taking the texts from mastery.js would close that circle. Pure.
import { t } from '../core/i18n.js';

/** frame id → its text (a function: the language can change at run time). */
export const FRAME_TEXT = Object.freeze({
  bronze: () => t('Kartenrahmen Bronze'),
  silver: () => t('Kartenrahmen Silber'),
  gold: () => t('Kartenrahmen Gold'),
  master: () => t('Animierter Meister-Rahmen'),
});

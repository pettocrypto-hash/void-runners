// English dictionary of VOID RUNNERS 2.0 (src/core/i18n.js t()): German display text → English.
// One file per area, so the parts can grow side by side; a key that two files share must have the
// same translation (tests/i18n.test.mjs).
import config from './en-config.js';
import core from './en-core.js';
import meta from './en-meta.js';
import screensA from './en-screens-a.js';
import screensB from './en-screens-b.js';

export default Object.freeze({ ...config, ...core, ...meta, ...screensA, ...screensB });

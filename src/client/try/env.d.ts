// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** True only in the build that runs without a server (`npm run build:try`). The usual build has `false` here, so everything behind it is left out. */
declare const __TRY__: boolean;

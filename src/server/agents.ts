// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { one } from './db';
import { isDemo, type User } from './auth';
import { env } from './env';

/** A demo account may have only a few agents at a time, however they come: with an invitation, a token, a connection from another program, or as a standing agent on a board. */
export const agentsFull = (u: User) =>
  isDemo(u) &&
  one(
    'SELECT count(*) n FROM tokens WHERE user_id=? AND (expires IS NULL OR expires>? OR refresh_expires>?)',
    u.id,
    Date.now(),
    Date.now(),
  )!.n +
    one('SELECT count(*) n FROM board_agents WHERE user_id=?', u.id)!.n >=
    env.demoAgents;

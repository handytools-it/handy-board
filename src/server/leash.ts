// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { spawn, type ChildProcess } from 'node:child_process';

/**
 * A tunnel, or any other program started for one, must never outlive this program, also when it is ended by force or crashes and has no time to say goodbye. On macOS and Linux a tiny shell holds the other end of a pipe:
 * the system closes the pipe together with this program, and the shell then ends the tunnel. On Windows the system itself ends the programs a Node program started.
 */
export function leash(p: ChildProcess): ChildProcess {
  if (process.platform === 'win32' || !p.pid) return p;
  try {
    const g = spawn(
      '/bin/sh',
      [
        '-c',
        'trap "" HUP INT TERM; read x; kill "$1" 2>/dev/null && sleep 3 && kill -9 "$1" 2>/dev/null',
        'handy-board-tunnel-guard',
        String(p.pid),
      ],
      { stdio: ['pipe', 'ignore', 'ignore'], detached: true, env: { PATH: '/usr/bin:/bin' } },
    );
    g.on('error', () => {});
    g.stdin!.on('error', () => {});
    g.unref();
    (g.stdin as any).unref?.();
    p.once('exit', () => {
      try {
        g.kill('SIGKILL');
      } catch {
        /* gone */
      }
    });
  } catch {
    /* the usual way out still ends the tunnel */
  }
  return p;
}

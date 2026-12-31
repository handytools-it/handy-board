// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * The program without a window keeps the computer from dozing off while guests can come in. It asks the system through a small program the system already has, which ends by itself when this program ends:
 * macOS `caffeinate`; Windows PowerShell holding `SetThreadExecutionState`; Linux `systemd-inhibit`, where there is one. Nothing is installed. A closed laptop lid still wins everywhere.
 */
export interface Keeper {
  cmd: string;
  args: string[];
}
/** `find`: where a program of this name is, or null. */
export function keeper(
  platform: NodeJS.Platform | string,
  pid: number,
  find: (cmd: string) => string | null,
  env: Record<string, string | undefined> = process.env,
): Keeper | null {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (platform === 'darwin') return { cmd: '/usr/bin/caffeinate', args: ['-i', '-w', String(pid)] };
  if (platform === 'win32') {
    // ES_CONTINUOUS | ES_SYSTEM_REQUIRED: the system stays up while this small process lives; the screen may still go dark. It waits for our program and ends with it
    const script =
      `$s = Add-Type -PassThru -Name Wake -Namespace HandyBoard -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; ` +
      `[void]$s::SetThreadExecutionState(0x80000001); ` +
      `try { Wait-Process -Id ${pid} -ErrorAction Stop } catch { }`;
    const root = env.SystemRoot || env.windir;
    return {
      cmd:
        find('powershell') ?? (root ? `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe` : 'powershell.exe'),
      args: ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script],
    };
  }
  if (platform === 'linux') {
    const inhibit = find('systemd-inhibit'),
      tail = find('tail');
    if (!inhibit || !tail) return null;
    return {
      cmd: inhibit,
      args: [
        '--what=idle:sleep',
        '--mode=block',
        '--who=Handy Board',
        '--why=Guests can come to the boards',
        tail,
        `--pid=${pid}`,
        '-f',
        '/dev/null',
      ],
    };
  }
  return null;
}

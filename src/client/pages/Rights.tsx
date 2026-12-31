// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { Check } from 'lucide-react';
import { levels, rights } from '../help/rights';
import { L } from '../i18n';

/** The table "who can do what". `mine` marks the column of the person who reads it. */
export function Rights({ mine }: { mine?: number }) {
  const l = levels(L);
  return (
    <div
      className="rights"
      role="region"
      tabIndex={0}
      aria-label={L('Kto co może na tablicy', 'Who can do what on a board')}
    >
      <table>
        <thead>
          <tr>
            <td />
            {l.map((n, i) => (
              <th key={n} scope="col" className={i + 1 === mine ? 'me' : ''}>
                <span>{n}</span>
                {i + 1 === mine && <span className="sr"> ({L('Ty', 'You')})</span>}
              </th>
            ))}
          </tr>
        </thead>
        {rights(L).map((g) => (
          <tbody key={g.title}>
            <tr>
              <th className="rgroup" scope="rowgroup" colSpan={6}>
                {g.title}
              </th>
            </tr>
            {g.rows.map((r) => (
              <tr key={r.what}>
                <th scope="row">{r.what}</th>
                {l.map((n, i) => (
                  <td key={n} className={i + 1 === mine ? 'me' : ''}>
                    {i + 1 >= r.need ? (
                      <>
                        <Check size={17} aria-hidden="true" />
                        <span className="sr">{L('tak', 'yes')}</span>
                      </>
                    ) : (
                      <>
                        <span aria-hidden="true">–</span>
                        <span className="sr">{L('nie', 'no')}</span>
                      </>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

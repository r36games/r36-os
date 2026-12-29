// Checked-against: layouts.json. Writes the table in references/controls.md from the one source:
//   node kit/controls/table.mjs
import {readFileSync, writeFileSync} from 'node:fs';
const T = JSON.parse(readFileSync(new URL('./layouts.json', import.meta.url), 'utf8')), f = new URL('../../../references/controls.md', import.meta.url), B = ['A', 'R1', 'B', 'X', 'Y', 'L1', 'R2', 'L2'], PLACE = {A: 'bottom (`A`)', B: 'right (`B`)', X: 'left (`X`)', Y: 'top (`Y`)'};   // (the letter is the job name in code, not what is printed)
const rows = Object.entries(T.types).map(([k, t]) => { const of = b => { const r = Object.entries(t.roles).find(([, v]) => v.includes(b)); return r ? `\`${r[0]}\` ${((t.alias || {})[r[0]] || '').replace(/\|/g, '/')}`.trim() : '-'; }; return `| **${k}** ${t.name} | ` + B.map(of).join(' | ') + ` | ${t.look} |`; });
const s = readFileSync(f, 'utf8').replace(/<!-- table -->[\s\S]*<!-- \/table -->/, '<!-- table -->\n| type | ' + B.map(b => PLACE[b] || b).join(' | ') + ' | right stick |\n|' + '---|'.repeat(B.length + 2) + '\n' + rows.join('\n') + '\n<!-- /table -->'); writeFileSync(f, s);

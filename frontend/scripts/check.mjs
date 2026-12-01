import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
for(const file of readdirSync(new URL('../dist/',import.meta.url)).filter(file=>file.endsWith('.js')))execFileSync(process.execPath,['--check',`dist/${file}`],{stdio:'inherit'});
console.log('All frontend modules passed syntax checks.');

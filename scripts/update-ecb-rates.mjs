
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml';
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'rates');
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
const MAX_RESPONSE_BYTES = 50 * 1024 * 1024;
const MS_PER_DAY = 86_400_000;

function parse(xml) {
  const series = new Map();
  let day = null;
  for (const line of xml.split(/\r?\n|>\s*</)) {
    const time = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(line);
    if (time) {
      day = Math.floor(Date.parse(`${time[1]}T00:00:00Z`) / MS_PER_DAY);
      continue;
    }
    const cube = /currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/.exec(line);
    if (cube && day !== null) {
      const rate = Number(cube[2]);
      if (!Number.isFinite(rate) || rate <= 0) continue;
      const list = series.get(cube[1]) ?? [];
      list.push([day, rate]);
      series.set(cube[1], list);
    }
  }
  for (const list of series.values()) list.sort((a, b) => a[0] - b[0]);
  return series;
}

async function isFresh() {
  try {
    const index = JSON.parse(await readFile(join(OUT_DIR, 'index.json'), 'utf8'));
    return Date.now() - Date.parse(index.fetchedAt) < MAX_AGE_MS;
  } catch {
    return false;
  }
}

async function writeAtomic(file, data) {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

async function main() {
  if (!process.argv.includes('--force') && (await isFresh())) {
    console.log('ECB-Kurse sind aktuell, übersprungen.');
    return;
  }

  const response = await fetch(SOURCE, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > MAX_RESPONSE_BYTES) throw new Error('Antwort ist zu groß');
  const text = await response.text();
  if (text.length > MAX_RESPONSE_BYTES) throw new Error('Antwort ist zu groß');
  const series = parse(text);
  if (series.size === 0) throw new Error('Keine Kurse in der Antwort gefunden');

  await mkdir(OUT_DIR, { recursive: true });
  let updated = 0;
  for (const list of series.values()) updated = Math.max(updated, list[list.length - 1][0]);
  const updatedIso = new Date(updated * MS_PER_DAY).toISOString().slice(0, 10);

  for (const [currency, points] of series) {
    await writeAtomic(
      join(OUT_DIR, `${currency}.json`),
      JSON.stringify({ currency, updated: updatedIso, points }),
    );
  }
  await writeAtomic(
    join(OUT_DIR, 'index.json'),
    JSON.stringify({
      source: 'European Central Bank, euro foreign exchange reference rates',
      updated: updatedIso,
      fetchedAt: new Date().toISOString(),
      currencies: [...series.keys()].sort(),
    }),
  );
  console.log(`ECB-Kurse für ${series.size} Währungen bis ${updatedIso} geschrieben.`);
}

main().catch((err) => {
  console.warn(`ECB-Kurse konnten nicht aktualisiert werden: ${err.message}`);
});

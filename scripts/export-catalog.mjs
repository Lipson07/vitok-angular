import { mkdirSync, writeFileSync } from 'node:fs';
import { openDatabase } from '../server/db/setup.mjs';
import { prepareCatalog } from '../server/db/catalog.mjs';

const db = openDatabase(':memory:');
try {
  const catalog = prepareCatalog(db);
  const query = { kind: 'all', q: '', pageSize: 50, sort: 'library' };
  const first = catalog.page({ ...query, page: 1 });
  const items = [...first.items];
  for (let page = 2; items.length < first.total; page++) {
    items.push(...catalog.page({ ...query, page }).items);
  }
  const publicDir = new URL('../public/', import.meta.url);
  mkdirSync(publicDir, { recursive: true });
  writeFileSync(new URL('catalog.json', publicDir), JSON.stringify(items) + '\n');
} finally {
  db.close();
}

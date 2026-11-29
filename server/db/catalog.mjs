export const catalogOrder = new Map([
  ['library', 'm.id'],
  ['title', 'catalog_fold(m.title), m.id'],
  ['duration', 'm.duration_seconds IS NULL, m.duration_seconds, m.id'],
]);

const projection =
  "m.id, m.title, m.artist, m.kind, '/media/' || m.file AS url, m.duration_seconds AS durationSeconds";
const fold = (value) => value.normalize('NFC').toLowerCase().replaceAll('ё', 'е');

export function prepareCatalog(db) {
  db.function('catalog_fold', { deterministic: true }, fold);
  const filter = `
    WHERE (? = 'all' OR m.kind = ?)
    AND (? = '' OR instr(catalog_fold(m.title || ' ' || m.artist ||
      CASE WHEN m.artist = 'Volna Lab' THEN ' Студия Виток' ELSE '' END), ?) > 0)
  `;
  const count = db.prepare(`SELECT COUNT(*) AS total FROM media m ${filter}`);
  const pages = new Map(
    [...catalogOrder].map(([key, order]) => [
      key,
      db.prepare(
        `SELECT ${projection} FROM media m ${filter} ORDER BY ${order} LIMIT ? OFFSET ?`,
      ),
    ]),
  );
  const tracks = db.prepare(`
    SELECT ${projection} FROM playlist_items i
    JOIN media m ON m.id=i.media_id WHERE i.playlist_id=? ORDER BY i.position
  `);

  return {
    page({ kind, q, page, pageSize, sort }) {
      const query = fold(q);
      const args = [kind, kind, query, query];
      return {
        items: pages.get(sort).all(...args, pageSize, (page - 1) * pageSize),
        page,
        pageSize,
        total: count.get(...args).total,
      };
    },
    tracks: (playlistId) => tracks.all(playlistId),
  };
}

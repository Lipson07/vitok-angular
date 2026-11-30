UPDATE media
SET title = 'Гимнопедия № 1', artist = 'Кевин Маклауд',
    file = 'gymnopedie-1.mp3', duration_seconds = 187
WHERE id = 1 AND file = 'tone-a.mp3';

UPDATE media
SET title = 'Гимнопедия № 3', artist = 'Кевин Маклауд',
    file = 'gymnopedie-3.mp3', duration_seconds = 145
WHERE id = 2 AND file = 'tone-b.mp3';

UPDATE media
SET title = 'Big Buck Bunny', artist = 'Blender Foundation',
    file = 'big-buck-bunny.mp4', duration_seconds = 30
WHERE id = 3 AND file = 'field.mp4';

PRAGMA user_version=3;

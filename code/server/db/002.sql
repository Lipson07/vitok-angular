ALTER TABLE media ADD COLUMN duration_seconds REAL CHECK(duration_seconds > 0);

UPDATE media
SET duration_seconds = CASE file
  WHEN 'tone-a.mp3' THEN 14
  WHEN 'tone-b.mp3' THEN 18
  WHEN 'field.mp4' THEN 8
END
WHERE file IN ('tone-a.mp3', 'tone-b.mp3', 'field.mp4');

PRAGMA user_version=2;

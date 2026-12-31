-- Shared immutable music assets; changing a template default must not change a published invitation.
CREATE TABLE music_library (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  genre TEXT NOT NULL CHECK(length(genre) BETWEEN 1 AND 80),
  r2_key TEXT NOT NULL UNIQUE CHECK(r2_key LIKE 'themes/preview-music/%.mp3'),
  bytes INTEGER NOT NULL CHECK(bytes > 0 AND bytes <= 8388608),
  created_at TEXT NOT NULL
);
-- These four originals have already been uploaded to staging R2.
-- Copy the same objects to the production PUBLIC bucket before deploying there.
INSERT INTO music_library (id,title,genre,r2_key,bytes,created_at) VALUES
 ('serat-v1','Serat — First Light','Romantic piano','themes/preview-music/serat-v1.mp3',280546,'2026-12-31T00:00:00Z'),
 ('gerbang-kisah-v1','Gerbang Kisah — Langkah Menuju Janji','Cinematic Nusantara','themes/preview-music/gerbang-kisah-v1.mp3',280546,'2026-12-31T00:00:00Z'),
 ('teluk-lentera-v1','Teluk Lentera — Cahaya di Teluk','Ambient romance','themes/preview-music/teluk-lentera-v1.mp3',280546,'2026-12-31T00:00:00Z'),
 ('quest-cinta-v1','Quest Cinta — Two Hearts Adventure','Retro 8-bit','themes/preview-music/quest-cinta-v1.mp3',280546,'2026-12-31T00:00:00Z');

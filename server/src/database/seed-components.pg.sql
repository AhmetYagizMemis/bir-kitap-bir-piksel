-- Seed the 24 frozen approved components from components.json and lock the catalog.
-- Safe to re-run inside a single transaction.

BEGIN;

UPDATE public.system_locks SET locked = 0 WHERE key = 'components_catalog';

INSERT INTO public.components (id, name, width, height, token_cost, supported_features)
VALUES
  -- Küçük bileşenler — 1x1 — 2 Token (9)
  ('pencil_set',       'Kalem & Silgi Seti',        1, 1,  2, '["color"]'::jsonb),
  ('notebook',         'Kareli/Çizgili Defter',     1, 1,  2, '["color"]'::jsonb),
  ('crayon_box',       'Boya Kalemi Seti',          1, 1,  2, '[]'::jsonb),
  ('backpack',         'Okul Çantası',              1, 1,  2, '["color"]'::jsonb),
  ('water_bottle',     'Matara/Suluk',              1, 1,  2, '["color"]'::jsonb),
  ('eraser_sharpener', 'Açacak & Silgi Paketi',     1, 1,  2, '[]'::jsonb),
  ('story_book',       'Hikaye Kitabı',             1, 1,  2, '["badge"]'::jsonb),
  ('dictionary',       'Sözlük',                    1, 1,  2, '[]'::jsonb),
  ('comic_atlas',      'Çocuk Bilim Dergisi',       1, 1,  2, '[]'::jsonb),
  -- Orta bileşenler — 2x2 — 5 veya 7 Token (11)
  ('book_stack',       '5''li Kitap Seti',          2, 2,  5, '["color"]'::jsonb),
  ('encyclopedia',     'Ansiklopedi Serisi',        2, 2,  5, '[]'::jsonb),
  ('microscope',       'Mikroskop / Fen Seti',      2, 2,  7, '["color"]'::jsonb),
  ('globe',            'Dünya Küresi',              2, 2,  7, '[]'::jsonb),
  ('math_kit',         'Pergel & Cetvel Seti',      2, 2,  7, '[]'::jsonb),
  ('chemistry_flask',  'Deney Tüpü Seti',           2, 2,  7, '[]'::jsonb),
  ('solar_system',     'Güneş Sistemi Maketi',      2, 2,  7, '[]'::jsonb),
  ('robot_kit',        'Kodlama & Robotik Seti',    2, 2,  7, '[]'::jsonb),
  ('paint_palette',    'Sulu Boya & Palet',         2, 2,  7, '[]'::jsonb),
  ('recorder_flute',   'Blok Flüt',                 2, 2,  7, '[]'::jsonb),
  ('sports_ball',      'Spor Topu',                 2, 2,  7, '[]'::jsonb),
  -- Büyük bileşenler — 3x3 — 15 veya 20 Token (4)
  ('study_desk',       'Çalışma Masası & Sandalye', 3, 3, 15, '[]'::jsonb),
  ('smart_board',      'Sınıf Yazı Tahtası',        3, 3, 15, '[]'::jsonb),
  ('bookshelf',        'Dolu Kitaplık',             3, 3, 20, '["color"]'::jsonb),
  ('reading_corner',   'Okuma Köşesi Seti',         3, 3, 20, '[]'::jsonb)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  width = EXCLUDED.width,
  height = EXCLUDED.height,
  token_cost = EXCLUDED.token_cost,
  supported_features = EXCLUDED.supported_features;

UPDATE public.system_locks SET locked = 1 WHERE key = 'components_catalog';

COMMIT;

-- =============================================================================
-- Katalog produk BWL — Price List "Effective 01 January 2025"
-- (harga = DP (IDR), sudah termasuk PPN 12% dari BWL; BV per satuan jual).
--
-- Cara pakai (server, database pos_drs):
--   mysql -u drs_secret -p -h 127.0.0.1 -P 5431 pos_drs < katalog-bwl-2025-01-01.sql
--
-- AMAN DIULANG: produk dicocokkan lewat KODE (sku).
--   - Kode belum ada  -> produk baru dibuat (kategori, satuan, harga, BV).
--   - Kode sudah ada  -> HANYA harga jual & BV yang diperbarui (nama, kategori,
--     satuan, stok, harga beli tidak disentuh). Jadi file yang sama/versi
--     price list berikutnya bisa dijalankan lagi utk update harga.
-- Tidak menyentuh stok, pembelian, invoice, atau jurnal. Satu transaksi:
-- kalau ada error, tidak ada yang tersimpan.
--
-- Harga dipasang di level harga DEFAULT (level pertama urut nama = 'ecer',
-- sama dgn pilihan awal di layar Buat Invoice).
--
-- Kode (sku) di bawah boleh diubah dulu sesuai kebiasaan toko SEBELUM
-- dijalankan pertama kali (mis. "#9-90" -> "9B"). Setelah produk dibuat,
-- ganti kode lewat halaman Produk.
-- =============================================================================

SET NAMES utf8mb4;
START TRANSACTION;

-- Satuan yang dipakai katalog ini (dibuat kalau belum ada).
INSERT INTO units (id, name) SELECT UUID(), 'pcs'    FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM units WHERE name = 'pcs');
INSERT INTO units (id, name) SELECT UUID(), 'lembar' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM units WHERE name = 'lembar');
INSERT INTO units (id, name) SELECT UUID(), 'box'    FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM units WHERE name = 'box');

SET @level_id = (SELECT id FROM price_levels ORDER BY name LIMIT 1);

DROP TEMPORARY TABLE IF EXISTS tmp_katalog;
CREATE TEMPORARY TABLE tmp_katalog (
  sku        VARCHAR(50)   NOT NULL PRIMARY KEY,
  name       VARCHAR(150)  NOT NULL,
  category   VARCHAR(100)  NOT NULL,
  base_unit  VARCHAR(30)   NOT NULL,   -- satuan stok
  sell_unit  VARCHAR(30)   NOT NULL,   -- satuan yang diberi harga
  conv       DECIMAL(18,4) NOT NULL,   -- isi 1 sell_unit dalam base_unit
  price      INT           NOT NULL,   -- harga jual per sell_unit
  bv_base    DECIMAL(12,2) NOT NULL    -- BV per base_unit (BV price list / conv)
);

INSERT INTO tmp_katalog (sku, name, category, base_unit, sell_unit, conv, price, bv_base) VALUES
-- DR's Secret ---------------------------------------------------------------
('#1-50',      'Cleanser 1 50ml',                              'DR''s Secret', 'pcs',    'pcs', 1,   420000, 15),
('#1-118',     'Cleanser 1 118ml',                             'DR''s Secret', 'pcs',    'pcs', 1,   715000, 21),
('T2-50',      'Toner T2 50ml',                                'DR''s Secret', 'pcs',    'pcs', 1,   495000, 15),
('T2-118',     'Toner T2 118ml',                               'DR''s Secret', 'pcs',    'pcs', 1,   925000, 28),
('T3',         'Skinlight T3 30ml',                            'DR''s Secret', 'pcs',    'pcs', 1,  1290000, 41),
('T4',         'Skinrecon T4 30ml',                            'DR''s Secret', 'pcs',    'pcs', 1,  1290000, 41),
('#5',         'Sunscreen 5 30ml',                             'DR''s Secret', 'pcs',    'pcs', 1,   875000, 26),
('#5M',        'Sunscreen Matte 5M 30ml',                      'DR''s Secret', 'pcs',    'pcs', 1,   875000, 26),
('#6',         'Moisturizer 6 30ml',                           'DR''s Secret', 'pcs',    'pcs', 1,  1030000, 28),
('#7',         'C15 Essence 7 15ml',                           'DR''s Secret', 'pcs',    'pcs', 1,  1030000, 28),
('#8',         'Spot Serum 8 30ml',                            'DR''s Secret', 'pcs',    'pcs', 1,   560000, 13),
('#9-30',      'Refining Serum 9 30ml',                        'DR''s Secret', 'pcs',    'pcs', 1,   685000, 16),
('#9-90',      'Refining Serum 9 90ml',                        'DR''s Secret', 'pcs',    'pcs', 1,  1890000, 60),
('#10-30',     'Aqua Boost 10 30ml',                           'DR''s Secret', 'pcs',    'pcs', 1,   998000, 40),
('#10-90',     'Aqua Boost 10 90ml',                           'DR''s Secret', 'pcs',    'pcs', 1,  2260000, 85),
('A6',         'Emulsion (A6) 90ml',                           'DR''s Secret', 'pcs',    'pcs', 1,   750000, 22),
('VEM',        'Vitalising Eye Mask',                          'DR''s Secret', 'lembar', 'box', 10,  788000, 3),
('VEM-TWIN',   'Vitalising Eye Mask Twin Box (20 pairs)',      'DR''s Secret', 'pcs',    'pcs', 1,  1185000, 38),
('LIP-BUTTER', 'Conditioning Lip Butter (Sweet Tangerine) 4g', 'DR''s Secret', 'pcs',    'pcs', 1,   350000, 10),
('LIP-02',     'Lip Glacier (02 Hope) 4ml',                    'DR''s Secret', 'pcs',    'pcs', 1,   650000, 26),
('LIP-04',     'Lip Glacier (04 Bold) 4ml',                    'DR''s Secret', 'pcs',    'pcs', 1,   650000, 26),
-- Aestier -------------------------------------------------------------------
('A3-AA',      'Age Arrest A3 (30 tabs)',                      'Aestier',      'pcs',    'pcs', 1,  1890000, 60),
('A3-ESS',     'AR Essence A3 30ml',                           'Aestier',      'pcs',    'pcs', 1,   505000, 15),
('CC',         'Cleansing Cream 148ml',                        'Aestier',      'pcs',    'pcs', 1,   580000, 17),
('EC',         'Eye Cream 15ml',                               'Aestier',      'pcs',    'pcs', 1,  1155000, 35),
('HM-1',       'Hydro Mask Single Pack (4 pcs)',               'Aestier',      'pcs',    'pcs', 1,   580000, 20),
('HM-2',       'Hydro Mask Twin Pack (8 pcs)',                 'Aestier',      'pcs',    'pcs', 1,   925000, 25),
('A5',         'Total Base A5 50ml',                           'Aestier',      'pcs',    'pcs', 1,   685000, 25),
-- Avance --------------------------------------------------------------------
('BCSO',       'Avance Black Currant Seed Oil (60 softgels)',  'Avance',       'pcs',    'pcs', 1,   525000, 15),
('HAJ',        'Avance HA Jelly (21 sticks)',                  'Avance',       'pcs',    'pcs', 1,   705000, 25),
('PC565',      'Avance PhosChol 565 (60 softgels)',            'Avance',       'pcs',    'pcs', 1,  1470000, 60),
('EPA',        'Avance Super EPA 2000 (30 softgels)',          'Avance',       'pcs',    'pcs', 1,   420000, 10),
-- Optrimax ------------------------------------------------------------------
('PUNCH',      'Optrimax Punch (15 sachets)',                  'Optrimax',     'pcs',    'pcs', 1,   755000, 22),
('ZYME',       'Optrimax Zyme (15 sachets)',                   'Optrimax',     'pcs',    'pcs', 1,   925000, 28),
('VGMIX',      'Optrimax VG Mix (15 sachets)',                 'Optrimax',     'pcs',    'pcs', 1,  1010000, 30),
('JUICED',     'Optrimax Juiced! (10 sachets)',                'Optrimax',     'pcs',    'pcs', 1,   680000, 22),
-- Miraglo -------------------------------------------------------------------
('MIRAGLO',    'Miraglo Face (1 piece)',                       'Miraglo',      'pcs',    'pcs', 1,   285000, 8),
-- PentaLab ------------------------------------------------------------------
('BAL-OIL',    'PentaLab Balancing Oil 30ml',                  'PentaLab',     'pcs',    'pcs', 1,   810000, 30),
('EUCA',       'PentaLab Eucalyptus Forest Body Cream 200ml',  'PentaLab',     'pcs',    'pcs', 1,   505000, 15);

-- 1) Kategori yang belum ada.
INSERT INTO product_categories (id, name)
SELECT UUID(), c.category
FROM (SELECT DISTINCT category FROM tmp_katalog) c
WHERE NOT EXISTS (SELECT 1 FROM product_categories pc WHERE pc.name = c.category);

-- 2) Produk baru (kode belum ada).
INSERT INTO products (id, category_id, base_unit_id, sku, name, bv_points, is_active)
SELECT UUID(),
       (SELECT pc.id FROM product_categories pc WHERE pc.name = t.category ORDER BY pc.created_at LIMIT 1),
       bu.id, t.sku, t.name, t.bv_base, 1
FROM tmp_katalog t
JOIN units bu ON bu.name = t.base_unit
WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.sku = t.sku);

-- 3) BV produk yang sudah ada ikut price list.
UPDATE products p JOIN tmp_katalog t ON t.sku = p.sku
SET p.bv_points = t.bv_base;

-- 4) Satuan dasar (konversi 1) & satuan jual (mis. box = 10 lembar).
INSERT INTO product_units (id, product_id, unit_id, conversion_factor, is_base_unit)
SELECT UUID(), p.id, p.base_unit_id, 1, 1
FROM products p JOIN tmp_katalog t ON t.sku = p.sku
WHERE NOT EXISTS (SELECT 1 FROM product_units pu WHERE pu.product_id = p.id AND pu.unit_id = p.base_unit_id);

INSERT INTO product_units (id, product_id, unit_id, conversion_factor, is_base_unit)
SELECT UUID(), p.id, su.id, t.conv, 0
FROM products p
JOIN tmp_katalog t ON t.sku = p.sku
JOIN units su ON su.name = t.sell_unit
WHERE su.id <> p.base_unit_id
  AND NOT EXISTS (SELECT 1 FROM product_units pu WHERE pu.product_id = p.id AND pu.unit_id = su.id);

-- 5) Harga jual di level default: perbarui yang ada, tambah yang belum ada.
UPDATE product_prices pp
JOIN products p ON p.id = pp.product_id
JOIN tmp_katalog t ON t.sku = p.sku
JOIN units su ON su.name = t.sell_unit AND su.id = pp.unit_id
SET pp.price = t.price
WHERE pp.price_level_id = @level_id AND pp.min_qty_base = 0;

INSERT INTO product_prices (id, product_id, unit_id, price_level_id, min_qty_base, price)
SELECT UUID(), p.id, su.id, @level_id, 0, t.price
FROM products p
JOIN tmp_katalog t ON t.sku = p.sku
JOIN units su ON su.name = t.sell_unit
WHERE @level_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM product_prices pp
    WHERE pp.product_id = p.id AND pp.unit_id = su.id AND pp.price_level_id = @level_id AND pp.min_qty_base = 0
  );

-- 6) Jasa yang biasa diberikan FREE di invoice (mis. "FREE konsultasi").
--    Produk JASA (tanpa stok, HPP 0), sengaja TANPA harga: di invoice
--    ditambahkan sebagai baris FREE -> tampil "Konsultasi (FREE)" / FREE, dan
--    tidak ikut tercetak di daftar harga. Kalau sudah ada, tidak disentuh.
--    Mau memberi nilai (mis. Rp 150.000 supaya tampil di kolom Harga)? Isi
--    harganya lewat halaman Produk.
INSERT INTO units (id, name) SELECT UUID(), 'kali' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM units WHERE name = 'kali');
INSERT INTO product_categories (id, name)
SELECT UUID(), 'Jasa' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM product_categories WHERE name = 'Jasa');
INSERT INTO products (id, category_id, base_unit_id, sku, name, bv_points, is_active, is_service)
SELECT UUID(),
       (SELECT id FROM product_categories WHERE name = 'Jasa' ORDER BY created_at LIMIT 1),
       (SELECT id FROM units WHERE name = 'kali' LIMIT 1),
       'KONSUL', 'Konsultasi', 0, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM products WHERE sku = 'KONSUL');
INSERT INTO product_units (id, product_id, unit_id, conversion_factor, is_base_unit)
SELECT UUID(), p.id, p.base_unit_id, 1, 1
FROM products p
WHERE p.sku = 'KONSUL'
  AND NOT EXISTS (SELECT 1 FROM product_units pu WHERE pu.product_id = p.id AND pu.unit_id = p.base_unit_id);

-- Ringkasan hasil (ditampilkan oleh client mysql).
SELECT COUNT(*) AS produk_di_katalog,
       SUM(EXISTS (SELECT 1 FROM products p WHERE p.sku = t.sku)) AS produk_ada_di_database
FROM tmp_katalog t;

DROP TEMPORARY TABLE IF EXISTS tmp_katalog;
COMMIT;

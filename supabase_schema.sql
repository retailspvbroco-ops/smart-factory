-- Supabase Migration Script for Smart Factory OS
-- Run this in Supabase SQL Editor

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Users table
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(20) DEFAULT 'Admin',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Settings table
CREATE TABLE settings (
    key VARCHAR(100) PRIMARY KEY,
    value TEXT
);

-- Barang (Products) table
CREATE TABLE barang (
    id SERIAL PRIMARY KEY,
    kode_barang VARCHAR(50) UNIQUE NOT NULL,
    nama VARCHAR(255) NOT NULL,
    jenis VARCHAR(50) NOT NULL,
    satuan VARCHAR(20) NOT NULL,
    lead_time INTEGER DEFAULT 1,
    kapasitas_harian INTEGER DEFAULT 0,
    kapasitas_gudang INTEGER DEFAULT 0,
    min_buffer_days INTEGER DEFAULT 3
);

-- Daily snapshots
CREATE TABLE daily_snapshots (
    id SERIAL PRIMARY KEY,
    barang_id INTEGER REFERENCES barang(id),
    tanggal_report DATE NOT NULL,
    tanggal_sumber DATE NOT NULL,
    stok_pagi INTEGER DEFAULT 0,
    pengeluaran_kemarin INTEGER DEFAULT 0,
    kiriman_kemarin INTEGER DEFAULT 0,
    penjualan_kemarin INTEGER DEFAULT 0,
    order_kemarin INTEGER DEFAULT 0,
    produksi_kemarin INTEGER DEFAULT 0,
    catatan TEXT,
    imported_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(barang_id, tanggal_report)
);

-- Anomaly followups
CREATE TABLE anomaly_followups (
    id SERIAL PRIMARY KEY,
    barang_id INTEGER REFERENCES barang(id),
    tanggal_report DATE NOT NULL,
    status VARCHAR(20) DEFAULT 'open',
    pic VARCHAR(100),
    catatan TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(barang_id, tanggal_report)
);

-- Admin tasks
CREATE TABLE admin_tasks (
    id SERIAL PRIMARY KEY,
    tanggal DATE NOT NULL,
    task_key VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    is_done INTEGER DEFAULT 0,
    note TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(tanggal, task_key)
);

-- Order backlog
CREATE TABLE order_backlog (
    id SERIAL PRIMARY KEY,
    barang_id INTEGER REFERENCES barang(id),
    qty INTEGER NOT NULL,
    tanggal_order DATE NOT NULL,
    tanggal_sumber DATE,
    sisa_qty INTEGER NOT NULL,
    status VARCHAR(20) DEFAULT 'pending',
    sumber VARCHAR(20) DEFAULT 'excel',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Sales orders
CREATE TABLE sales_orders (
    id SERIAL PRIMARY KEY,
    barang_id INTEGER REFERENCES barang(id),
    qty INTEGER NOT NULL,
    tanggal_order DATE NOT NULL,
    tanggal_input DATE NOT NULL,
    no_do VARCHAR(50),
    customer VARCHAR(255),
    status VARCHAR(20) DEFAULT 'pending',
    keterangan TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Initial pending DO
CREATE TABLE initial_pending_do (
    id SERIAL PRIMARY KEY,
    barang_id INTEGER REFERENCES barang(id) UNIQUE,
    qty INTEGER NOT NULL,
    keterangan TEXT,
    input_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Kemasan (Packaging)
CREATE TABLE kemasan (
    id SERIAL PRIMARY KEY,
    nama VARCHAR(255) NOT NULL,
    satuan VARCHAR(20) DEFAULT 'pcs',
    min_stock INTEGER DEFAULT 1000,
    supplier VARCHAR(255),
    aktif INTEGER DEFAULT 1
);

CREATE TABLE kemasan_stock (
    id SERIAL PRIMARY KEY,
    kemasan_id INTEGER REFERENCES kemasan(id) UNIQUE,
    qty INTEGER DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE kemasan_po (
    id SERIAL PRIMARY KEY,
    kemasan_id INTEGER REFERENCES kemasan(id),
    qty INTEGER NOT NULL,
    tanggal_order DATE NOT NULL,
    tanggal_terima DATE,
    status VARCHAR(20) DEFAULT 'ordered',
    supplier VARCHAR(255),
    no_po VARCHAR(50),
    catatan TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE kemasan_log (
    id SERIAL PRIMARY KEY,
    kemasan_id INTEGER REFERENCES kemasan(id),
    tipe VARCHAR(10) NOT NULL,
    qty INTEGER NOT NULL,
    tanggal DATE NOT NULL,
    keterangan TEXT,
    source_type VARCHAR(50),
    source_id VARCHAR(50)
);

CREATE TABLE produk_kemasan_mapping (
    id SERIAL PRIMARY KEY,
    barang_id INTEGER REFERENCES barang(id),
    kemasan_id INTEGER REFERENCES kemasan(id),
    qty_per_unit REAL DEFAULT 1,
    UNIQUE(barang_id, kemasan_id)
);

-- Stock log (activity)
CREATE TABLE stock_log (
    id SERIAL PRIMARY KEY,
    barang_id INTEGER REFERENCES barang(id),
    tipe VARCHAR(10) NOT NULL,
    qty INTEGER NOT NULL,
    tanggal DATE NOT NULL,
    keterangan TEXT
);

-- Seed default data
INSERT INTO users (username, password, role) VALUES ('admin', 'admin123', 'Admin') ON CONFLICT(username) DO NOTHING;

INSERT INTO settings (key, value) VALUES 
    ('kapasitas_global', '10000'),
    ('kapasitas_gudang_global', '60000'),
    ('kapasitas_per_jam_global', '250')
ON CONFLICT(key) DO NOTHING;

INSERT INTO barang (kode_barang, nama, jenis, satuan, lead_time, kapasitas_harian, kapasitas_gudang, min_buffer_days) VALUES
    ('MTR-A', 'Mortar Tipe A', 'Mortar', 'sak', 2, 500, 10000, 3),
    ('MTR-B', 'Mortar Tipe B', 'Mortar', 'sak', 2, 400, 8000, 3),
    ('MTR-C', 'Mortar Tipe C', 'Mortar', 'sak', 2, 300, 6000, 3),
    ('AAC-75', 'Bata Ringan 7.5 cm', 'Bata Ringan', 'm3', 3, 120, 0, 5),
    ('AAC-10', 'Bata Ringan 10 cm', 'Bata Ringan', 'm3', 3, 100, 0, 5)
ON CONFLICT(kode_barang) DO NOTHING;

-- Row Level Security (RLS) - Enable for production
-- ALTER TABLE users ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE barang ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE daily_snapshots ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE anomaly_followups ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE admin_tasks ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE order_backlog ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE sales_orders ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE kemasan ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE kemasan_stock ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE kemasan_po ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE kemasan_log ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE produk_kemasan_mapping ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE stock_log ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE initial_pending_do ENABLE ROW LEVEL SECURITY;

-- Create indexes for better performance
CREATE INDEX idx_daily_snapshots_tanggal ON daily_snapshots(tanggal_report);
CREATE INDEX idx_daily_snapshots_barang ON daily_snapshots(barang_id);
CREATE INDEX idx_stock_log_tanggal ON stock_log(tanggal);
CREATE INDEX idx_stock_log_barang ON stock_log(barang_id);
CREATE INDEX idx_sales_orders_barang ON sales_orders(barang_id);
CREATE INDEX idx_order_backlog_barang ON order_backlog(barang_id);
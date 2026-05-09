const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./factory.db');

function dbAll(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => { if (err) reject(err); else resolve(rows); });
    });
}
function dbGet(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => { if (err) reject(err); else resolve(row); });
    });
}
function dbRun(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.run(sql, params, function(err) { if (err) reject(err); else resolve({ id: this.lastID, changes: this.changes }); });
    });
}

function toNumber(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function formatDateLocal(d) {
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function toDateInput(v) {
    if (!v) return formatDateLocal(new Date());
    const num = Number(v);
    if (!isNaN(num) && num > 0 && num < 100000) {
        const excelEpoch = new Date(1900, 0, 1);
        excelEpoch.setDate(excelEpoch.getDate() + num - 2);
        return formatDateLocal(excelEpoch);
    }
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? formatDateLocal(new Date()) : formatDateLocal(d);
}

async function initDatabase() {
    await dbRun(`CREATE TABLE IF NOT EXISTS barang (
        id INTEGER PRIMARY KEY AUTOINCREMENT, kode_barang TEXT UNIQUE NOT NULL,
        nama TEXT NOT NULL, jenis TEXT NOT NULL, satuan TEXT NOT NULL,
        lead_time INTEGER DEFAULT 1, kapasitas_harian INTEGER DEFAULT 0,
        kapasitas_gudang INTEGER DEFAULT 0, min_buffer_days INTEGER DEFAULT 3
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL, role TEXT DEFAULT 'Admin'
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS daily_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT, barang_id INTEGER NOT NULL,
        tanggal_report TEXT NOT NULL, tanggal_sumber TEXT NOT NULL,
        stok_pagi INTEGER DEFAULT 0, pengeluaran_kemarin INTEGER DEFAULT 0,
        kiriman_kemarin INTEGER DEFAULT 0, penjualan_kemarin INTEGER DEFAULT 0,
        order_kemarin INTEGER DEFAULT 0, produksi_kemarin INTEGER DEFAULT 0,
        catatan TEXT, imported_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (barang_id, tanggal_report)
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS anomaly_followups (
        id INTEGER PRIMARY KEY AUTOINCREMENT, barang_id INTEGER NOT NULL,
        tanggal_report TEXT NOT NULL, status TEXT DEFAULT 'open', pic TEXT,
        catatan TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (barang_id, tanggal_report)
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS admin_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tanggal TEXT NOT NULL,
        task_key TEXT NOT NULL, title TEXT NOT NULL, is_done INTEGER DEFAULT 0,
        note TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (tanggal, task_key)
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS order_backlog (
        id INTEGER PRIMARY KEY AUTOINCREMENT, barang_id INTEGER NOT NULL,
        qty INTEGER NOT NULL, tanggal_order TEXT NOT NULL, tanggal_sumber TEXT,
        sisa_qty INTEGER NOT NULL, status TEXT DEFAULT 'pending',
        sumber TEXT DEFAULT 'excel', created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS sales_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT, barang_id INTEGER NOT NULL,
        qty INTEGER NOT NULL, tanggal_order TEXT NOT NULL, tanggal_input TEXT NOT NULL,
        no_do TEXT, customer TEXT, status TEXT DEFAULT 'pending',
        keterangan TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS initial_pending_do (
        id INTEGER PRIMARY KEY AUTOINCREMENT, barang_id INTEGER NOT NULL UNIQUE,
        qty INTEGER NOT NULL, keterangan TEXT, input_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS kemasan (
        id INTEGER PRIMARY KEY AUTOINCREMENT, nama TEXT NOT NULL,
        satuan TEXT NOT NULL DEFAULT 'pcs', min_stock INTEGER DEFAULT 1000,
        supplier TEXT, aktif INTEGER DEFAULT 1
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS kemasan_stock (
        id INTEGER PRIMARY KEY AUTOINCREMENT, kemasan_id INTEGER NOT NULL UNIQUE,
        qty INTEGER DEFAULT 0, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS kemasan_po (
        id INTEGER PRIMARY KEY AUTOINCREMENT, kemasan_id INTEGER NOT NULL,
        qty INTEGER NOT NULL, tanggal_order TEXT NOT NULL, tanggal_terima TEXT,
        status TEXT DEFAULT 'ordered', supplier TEXT, no_po TEXT, catatan TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS kemasan_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT, kemasan_id INTEGER NOT NULL,
        tipe TEXT NOT NULL, qty INTEGER NOT NULL, tanggal TEXT NOT NULL,
        keterangan TEXT, source_type TEXT, source_id TEXT
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS produk_kemasan_mapping (
        id INTEGER PRIMARY KEY AUTOINCREMENT, barang_id INTEGER NOT NULL,
        kemasan_id INTEGER NOT NULL, qty_per_unit REAL NOT NULL DEFAULT 1,
        UNIQUE (barang_id, kemasan_id)
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS stock_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT, barang_id INTEGER, tipe TEXT NOT NULL,
        qty INTEGER NOT NULL, tanggal TEXT NOT NULL, keterangan TEXT
    )`);

    const defaults = [
        ['kapasitas_global', '10000'], ['kapasitas_gudang_global', '60000'],
        ['kapasitas_per_jam_global', '250']
    ];
    for (const [key, value] of defaults) {
        await dbRun(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING`, [key, value]);
    }
    await dbRun(`INSERT INTO users (username, password, role) VALUES ('admin', 'admin123', 'Admin') ON CONFLICT(username) DO NOTHING`);

    const countBarang = await dbGet('SELECT COUNT(*) as c FROM barang');
    if (countBarang.c === 0) {
        const samples = [
            ['MTR-A', 'Mortar Tipe A', 'Mortar', 'sak', 2, 500, 10000, 3],
            ['MTR-B', 'Mortar Tipe B', 'Mortar', 'sak', 2, 400, 8000, 3],
            ['MTR-C', 'Mortar Tipe C', 'Mortar', 'sak', 2, 300, 6000, 3],
            ['AAC-75', 'Bata Ringan 7.5 cm', 'Bata Ringan', 'm3', 3, 120, 0, 5],
            ['AAC-10', 'Bata Ringan 10 cm', 'Bata Ringan', 'm3', 3, 100, 0, 5],
        ];
        for (const [kb, nm, jn, sat, lt, kh, kg, mb] of samples) {
            await dbRun(`INSERT OR IGNORE INTO barang (kode_barang,nama,jenis,satuan,lead_time,kapasitas_harian,kapasitas_gudang,min_buffer_days) VALUES (?,?,?,?,?,?,?,?)`,
                [kb, nm, jn, sat, lt, kh, kg, mb]);
        }
    }

    const countKemasan = await dbGet('SELECT COUNT(*) as c FROM kemasan');
    if (countKemasan.c === 0) {
        const defaultKemasan = [
            ['Sak 40kg', 'pcs', 5000, 'Pabrik Kemasan Utama'],
            ['Sak 25kg', 'pcs', 3000, 'Pabrik Kemasan Utama'],
            ['Stretch Wrap', 'roll', 50, 'Supplier Plastik'],
            ['Label/Stiker', 'lembar', 10000, 'Supplier Label'],
        ];
        for (const [nama, satuan, minStock, supplier] of defaultKemasan) {
            const result = await dbRun(`INSERT INTO kemasan (nama, satuan, min_stock, supplier) VALUES (?, ?, ?, ?)`,
                [nama, satuan, minStock, supplier]);
            await dbRun(`INSERT INTO kemasan_stock (kemasan_id, qty) VALUES (?, 0)`, [result.id]);
        }
    }
}

initDatabase().catch(console.error);

module.exports = { db, dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput };
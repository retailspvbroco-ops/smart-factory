const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const XLSX = require('xlsx');

const app = express();
const upload = multer({ storage: multer.memoryStorage() });
const PORT = Number(process.env.PORT || 3002);
const SOURCE_DB_PATH = path.join(__dirname, 'factory.db');
const RUNTIME_DB_PATH = path.join(__dirname, 'factory.runtime.db');

function prepareDatabasePath() {
    if (!fs.existsSync(RUNTIME_DB_PATH)) {
        if (fs.existsSync(SOURCE_DB_PATH)) {
            fs.copyFileSync(SOURCE_DB_PATH, RUNTIME_DB_PATH);
        } else {
            fs.closeSync(fs.openSync(RUNTIME_DB_PATH, 'w'));
        }
    }
    return RUNTIME_DB_PATH;
}

const db = new sqlite3.Database(prepareDatabasePath());

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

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

async function initDatabase() {
    await dbRun(`CREATE TABLE IF NOT EXISTS barang (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kode_barang TEXT UNIQUE NOT NULL,
        nama TEXT NOT NULL,
        jenis TEXT NOT NULL,
        satuan TEXT NOT NULL,
        lead_time INTEGER DEFAULT 1,
        kapasitas_harian INTEGER DEFAULT 0,
        kapasitas_gudang INTEGER DEFAULT 0,
        min_buffer_days INTEGER DEFAULT 3
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT DEFAULT 'Admin'
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS stock_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barang_id INTEGER,
        tipe TEXT NOT NULL,
        qty INTEGER NOT NULL,
        tanggal TEXT NOT NULL,
        keterangan TEXT,
        FOREIGN KEY (barang_id) REFERENCES barang(id)
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS daily_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barang_id INTEGER NOT NULL,
        tanggal_report TEXT NOT NULL,
        tanggal_sumber TEXT NOT NULL,
        stok_pagi INTEGER DEFAULT 0,
        pengeluaran_kemarin INTEGER DEFAULT 0,
        kiriman_kemarin INTEGER DEFAULT 0,
        penjualan_kemarin INTEGER DEFAULT 0,
        order_kemarin INTEGER DEFAULT 0,
        produksi_kemarin INTEGER DEFAULT 0,
        catatan TEXT,
        imported_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (barang_id) REFERENCES barang(id),
        UNIQUE (barang_id, tanggal_report)
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS anomaly_followups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barang_id INTEGER NOT NULL,
        tanggal_report TEXT NOT NULL,
        status TEXT DEFAULT 'open',
        pic TEXT,
        catatan TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (barang_id) REFERENCES barang(id),
        UNIQUE (barang_id, tanggal_report)
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS daily_admin_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tanggal TEXT NOT NULL,
        task_key TEXT NOT NULL,
        title TEXT NOT NULL,
        is_done INTEGER DEFAULT 0,
        note TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (tanggal, task_key)
    )`);

    await dbRun(`CREATE TABLE IF NOT EXISTS order_backlog (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barang_id INTEGER NOT NULL,
        qty INTEGER NOT NULL,
        tanggal_order TEXT NOT NULL,
        tanggal_sumber TEXT,
        sisa_qty INTEGER NOT NULL,
        status TEXT DEFAULT 'pending',
        sumber TEXT DEFAULT 'excel',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (barang_id) REFERENCES barang(id)
    )`);

    // SALES ORDERS — input manual per tanggal oleh tim sales
    await dbRun(`CREATE TABLE IF NOT EXISTS sales_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barang_id INTEGER NOT NULL,
        qty INTEGER NOT NULL,
        tanggal_order TEXT NOT NULL,
        tanggal_input TEXT NOT NULL,
        no_do TEXT,
        customer TEXT,
        status TEXT DEFAULT 'pending',
        keterangan TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (barang_id) REFERENCES barang(id)
    )`);

    // INITIAL PENDING DO — data backlog awal sebelum sistem berjalan
    await dbRun(`CREATE TABLE IF NOT EXISTS initial_pending_do (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barang_id INTEGER NOT NULL UNIQUE,
        qty INTEGER NOT NULL,
        keterangan TEXT,
        input_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (barang_id) REFERENCES barang(id)
    )`);

    // KEMASAN (PACKAGING) TABLES
    await dbRun(`CREATE TABLE IF NOT EXISTS kemasan (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nama TEXT NOT NULL,
        satuan TEXT NOT NULL DEFAULT 'pcs',
        min_stock INTEGER DEFAULT 1000,
        supplier TEXT,
        aktif INTEGER DEFAULT 1
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS kemasan_stock (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kemasan_id INTEGER NOT NULL UNIQUE,
        qty INTEGER DEFAULT 0,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (kemasan_id) REFERENCES kemasan(id)
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS kemasan_po (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kemasan_id INTEGER NOT NULL,
        qty INTEGER NOT NULL,
        tanggal_order TEXT NOT NULL,
        tanggal_terima TEXT,
        status TEXT DEFAULT 'ordered',
        supplier TEXT,
        no_po TEXT,
        catatan TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (kemasan_id) REFERENCES kemasan(id)
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS kemasan_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kemasan_id INTEGER NOT NULL,
        tipe TEXT NOT NULL,
        qty INTEGER NOT NULL,
        tanggal TEXT NOT NULL,
        keterangan TEXT,
        source_type TEXT,
        source_id TEXT,
        FOREIGN KEY (kemasan_id) REFERENCES kemasan(id)
    )`);
    await dbRun(`CREATE TABLE IF NOT EXISTS produk_kemasan_mapping (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barang_id INTEGER NOT NULL,
        kemasan_id INTEGER NOT NULL,
        qty_per_unit REAL NOT NULL DEFAULT 1,
        UNIQUE (barang_id, kemasan_id),
        FOREIGN KEY (barang_id) REFERENCES barang(id),
        FOREIGN KEY (kemasan_id) REFERENCES kemasan(id)
    )`);

    // Add missing columns to existing tables (migration)
    try { await dbRun(`ALTER TABLE order_backlog ADD COLUMN sumber TEXT DEFAULT 'excel'`); } catch(e) { /* column exists */ }
    try { await dbRun(`ALTER TABLE order_backlog ADD COLUMN tanggal_sumber TEXT`); } catch(e) { /* column exists */ }

    // Seed default kemasan if empty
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

    const defaults = [
        ['kapasitas_global', '10000'],
        ['kapasitas_gudang_global', '60000'],
        ['kapasitas_per_jam_global', '250']
    ];
    for (const [key, value] of defaults) {
        await dbRun(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING`, [key, value]);
    }
    await dbRun(`INSERT INTO users (username, password, role) VALUES ('admin', 'admin123', 'Admin') ON CONFLICT(username) DO NOTHING`);

    // Sample barang jika kosong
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
}

function toNumber(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function formatDateLocal(d) {
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function toDateInput(v) {
    if (!v) return formatDateLocal(new Date());

    // Handle Excel serial date (number of days since 1900-01-01)
    const num = Number(v);
    if (!isNaN(num) && num > 0 && num < 100000) {
        // Excel serial date: days since 1900-01-01
        const excelEpoch = new Date(1900, 0, 1); // 1900-01-01
        excelEpoch.setDate(excelEpoch.getDate() + num - 2); // -2 because Excel considers 1900-02-29 as valid
        return formatDateLocal(excelEpoch);
    }

    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? formatDateLocal(new Date()) : formatDateLocal(d);
}
function shiftDate(txt, n) {
    const d = new Date(`${txt}T00:00:00`);
    d.setDate(d.getDate() + n);
    return formatDateLocal(d);
}
function classifySeverity(delta, expectedStok, orderKemarin) {
    const abs = Math.abs(delta);
    const base = Math.max(expectedStok, 1);
    const pct = abs / base;

    // Jika selisih bisa dijelaskan oleh order kemarin (order belum diambil/penyesuaian),
    // toleransi lebih tinggi. Order besar = wajar stok lebih besar/kecil dari expected.
    const orderTolerance = orderKemarin > 0 ? orderKemarin / base : 0;
    const effectivePct = pct - orderTolerance;

    if (effectivePct >= 0.50) return 'TINGGI';
    if (effectivePct >= 0.30) return 'SEDANG';
    if (effectivePct >= 0.20) return 'RENDAH';
    return null;
}
function statusFromBuffer(buffer, minBufferDays) {
    if (buffer <= Math.max(1, minBufferDays * 0.5)) return { status: 'BAHAYA', color: 'rose' };
    if (buffer <= minBufferDays) return { status: 'WASPADA', color: 'amber' };
    return { status: 'AMAN', color: 'emerald' };
}

async function getSettingsMap() {
    const rows = await dbAll('SELECT key, value FROM settings');
    return rows.reduce((acc, row) => { acc[row.key] = row.value; return acc; }, {});
}

async function ensureDailyTasks(tanggal) {
    const defaults = [
        ['import_laporan', 'Import laporan stok pagi + aktivitas kemarin'],
        ['validasi_anomali', 'Validasi anomali stok dan isi tindak lanjut'],
        ['cek_order_backlog', 'Cek order/backlog dan prioritas kiriman'],
        ['publish_report', 'Kirim report manajemen ke pimpinan']
    ];
    for (const [taskKey, title] of defaults) {
        await dbRun(
            `INSERT INTO daily_admin_tasks (tanggal, task_key, title, is_done, note) VALUES (?, ?, ?, 0, NULL) ON CONFLICT(tanggal, task_key) DO NOTHING`,
            [tanggal, taskKey, title]
        );
    }
}

async function getUsageAverages() {
    const rows = await dbAll(`
        SELECT barang_id,
            ROUND(AVG(pengeluaran_kemarin), 2) AS avg_pengeluaran,
            ROUND(AVG(order_kemarin), 2) AS avg_order,
            ROUND(AVG(produksi_kemarin), 2) AS avg_produksi,
            ROUND(AVG(stok_pagi), 2) AS avg_stok_pagi,
            COUNT(*) as total_records
        FROM daily_snapshots GROUP BY barang_id
    `);
    return rows.reduce((acc, row) => {
        acc[row.barang_id] = {
            avg_pengeluaran: toNumber(row.avg_pengeluaran),
            avg_order: toNumber(row.avg_order),
            avg_produksi: toNumber(row.avg_produksi),
            avg_stok_pagi: toNumber(row.avg_stok_pagi),
            avg_usage: toNumber(row.avg_pengeluaran),
            total_records: toNumber(row.total_records)
        };
        return acc;
    }, {});
}

async function getLatestSnapshotMap(beforeDate) {
    const rows = await dbAll(`
        SELECT ds.* FROM daily_snapshots ds
        INNER JOIN (
            SELECT barang_id, MAX(tanggal_report) AS max_tanggal
            FROM daily_snapshots WHERE tanggal_report < ? GROUP BY barang_id
        ) latest ON latest.barang_id = ds.barang_id AND latest.max_tanggal = ds.tanggal_report
    `, [beforeDate]);
    return rows.reduce((acc, row) => { acc[row.barang_id] = row; return acc; }, {});
}

async function getActiveBacklog() {
    const backlogRows = await dbAll(`
        SELECT barang_id, SUM(sisa_qty) as total_backlog
        FROM order_backlog
        WHERE status = 'pending' AND sisa_qty > 0
        GROUP BY barang_id
    `);
    const salesRows = await dbAll(`
        SELECT barang_id, SUM(qty) as total_sales_orders
        FROM sales_orders
        WHERE status = 'pending'
        GROUP BY barang_id
    `);
    const initialRows = await dbAll(`
        SELECT barang_id, qty as total_initial
        FROM initial_pending_do
        WHERE qty > 0
    `);
    const result = {};
    for (const row of backlogRows) {
        result[row.barang_id] = toNumber(row.total_backlog);
    }
    for (const row of salesRows) {
        result[row.barang_id] = toNumber(row.total_sales_orders) + (result[row.barang_id] || 0);
    }
    for (const row of initialRows) {
        result[row.barang_id] = toNumber(row.total_initial) + (result[row.barang_id] || 0);
    }
    return result;
}

async function addOrdersToBacklog(barangId, orderQty, tanggalOrder, tanggalSumber) {
    if (!barangId || orderQty <= 0) return;
    await dbRun(`
        INSERT INTO order_backlog (barang_id, qty, tanggal_order, tanggal_sumber, sisa_qty, status)
        VALUES (?, ?, ?, ?, ?, 'pending')
    `, [barangId, orderQty, tanggalOrder, tanggalSumber || tanggalOrder, orderQty]);
}

async function reduceBacklogFromPengeluaran(barangId, pengeluaranQty) {
    if (!barangId || pengeluaranQty <= 0) return;
    let remaining = pengeluaranQty;
    const pendingOrders = await dbAll(`
        SELECT id, sisa_qty FROM order_backlog
        WHERE barang_id = ? AND status = 'pending' AND sisa_qty > 0
        ORDER BY tanggal_order ASC
    `, [barangId]);
    for (const order of pendingOrders) {
        if (remaining <= 0) break;
        const reduce = Math.min(remaining, order.sisa_qty);
        await dbRun(`UPDATE order_backlog SET sisa_qty = sisa_qty - ?, status = CASE WHEN sisa_qty - ? <= 0 THEN 'fulfilled' ELSE status END WHERE id = ?`,
            [reduce, reduce, order.id]);
        remaining -= reduce;
    }
}

function buildCalculatedRow(barang, snapshot, previousSnapshot, usageInfo, backlogMap, settings) {
    const hasSnapshot = !!snapshot;
    const stokPagiRaw = snapshot ? toNumber(snapshot.stok_pagi) : 0;
    const stokKeluarKemarin = toNumber(snapshot?.pengeluaran_kemarin);
    const orderBaruKemarin = toNumber(snapshot?.order_kemarin);
    const produksiHariKemarin = toNumber(snapshot?.produksi_kemarin);

    // Expected dari hari sebelumnya (untuk anomaly detection)
    // Stok Pagi Kemarin + Produksi Kemarin - Keluar Kemarin = Stok Pagi Hari Ini (Expected)
    // "Produksi Kemarin" dan "Keluar Kemarin" diambil dari snapshot hari ini (karena datanya memang untuk kemarin)
    const expectedStokPagi = previousSnapshot
        ? toNumber(previousSnapshot.stok_pagi) + toNumber(snapshot?.produksi_kemarin) - toNumber(snapshot?.pengeluaran_kemarin)
        : 0;

    // Jika tidak ada laporan hari ini (hari libur/belum upload), pakai stok estimasi dari kemarin
    // Tidak ada anomali karena ini bukan data fisik
    const stokPagi = hasSnapshot ? stokPagiRaw : Math.max(0, expectedStokPagi);
    const anomali_stok = hasSnapshot ? Boolean(classifySeverity(stokPagi - expectedStokPagi, expectedStokPagi, orderBaruKemarin)) : false;
    const selisih = hasSnapshot ? stokPagi - expectedStokPagi : 0;
    const severity = hasSnapshot ? classifySeverity(selisih, expectedStokPagi, orderBaruKemarin) : null;

    const stokBerjalan = stokPagi;
    const avgPengeluaran = usageInfo?.avg_pengeluaran || stokKeluarKemarin || 0;
    const avgOrder = usageInfo?.avg_order || orderBaruKemarin || 0;
    const usage = Math.max(1, Math.round(avgPengeluaran));
    const bufferRaw = stokBerjalan / Math.max(usage, 1);
    const buffer = Number(bufferRaw.toFixed(1));
    const minimumTarget = usage * Math.max(1, toNumber(barang.min_buffer_days, 3));
    const backlog = Math.max(0, backlogMap[barang.id] || 0);
    const rencanaProduksi = Math.max(0, Math.ceil(minimumTarget - stokBerjalan + backlog));
    const estimasiKeluarHariIni = avgPengeluaran > 0 ? Math.round(avgPengeluaran) : usage;
    const rencanaStokAkhir = stokBerjalan + rencanaProduksi - estimasiKeluarHariIni;
    const kapasitasHarian = Math.max(1, toNumber(settings.kapasitas_global, 10000));
    const kapasitasPerJam = Math.max(1, toNumber(settings.kapasitas_per_jam_global, 250));
    const estimasiHari = rencanaProduksi > 0 ? rencanaProduksi / kapasitasHarian : 0;
    const estimasiJam = rencanaProduksi > 0 ? rencanaProduksi / kapasitasPerJam : 0;
    const estimasiHabis = bufferRaw <= 0 ? 'Hari ini' : `${Math.max(1, Math.round(bufferRaw))} hari lagi`;
    const state = statusFromBuffer(bufferRaw, toNumber(barang.min_buffer_days, 3));
    return {
        barang_id: barang.id, kode_barang: barang.kode_barang, nama: barang.nama,
        jenis: barang.jenis, satuan: barang.satuan,
        tanggal_transaksi: snapshot?.tanggal_report || null,
        tanggal_sumber: snapshot?.tanggal_sumber || shiftDate(snapshot?.tanggal_report || formatDateLocal(new Date()), -1),
        stok_pagi: stokPagi, expected_stok_pagi: expectedStokPagi,
        selisih, severity, anomali_stok,
        pengeluaran_kemarin: stokKeluarKemarin, produksi_kemarin: produksiHariKemarin,
        order_kemarin: orderBaruKemarin, stok_berjalan: stokBerjalan, stock: stokBerjalan,
        backlog_aktif: backlog, backlog, usage, buffer,
        avg_pengeluaran: avgPengeluaran, avg_order: avgOrder,
        rencana_produksi: rencanaProduksi, rencana_stok_akhir: rencanaStokAkhir,
        status: state.status, color: state.color, recommendation: rencanaProduksi,
        estimasi_hari: Number(estimasiHari.toFixed(1)),
        estimasi_jam: Number(estimasiJam.toFixed(1)), estimasi_habis: estimasiHabis,
        lead_time: toNumber(barang.lead_time),
        min_buffer_days: toNumber(barang.min_buffer_days, 3),
        kapasitas_harian: kapasitasHarian,
        kapasitas_gudang: toNumber(settings.kapasitas_gudang_global, 60000),
        no_report: !hasSnapshot
    };
}

async function getReportData(tanggal, barangId = null) {
    const settings = await getSettingsMap();
    const usageMap = await getUsageAverages();
    const backlogMap = await getActiveBacklog();
    const currentSnapshots = await dbAll(`SELECT * FROM daily_snapshots WHERE tanggal_report = ?`, [tanggal]);
    const currentSnapshotMap = currentSnapshots.reduce((acc, row) => { acc[row.barang_id] = row; return acc; }, {});
    const previousSnapshotMap = await getLatestSnapshotMap(tanggal);
    const barangRows = await dbAll(`SELECT * FROM barang ${barangId ? 'WHERE id = ?' : ''} ORDER BY nama`, barangId ? [barangId] : []);
    const rows = barangRows.map(b => buildCalculatedRow(b, currentSnapshotMap[b.id], previousSnapshotMap[b.id], usageMap[b.id], backlogMap, settings));
    const followups = await dbAll(`SELECT * FROM anomaly_followups WHERE tanggal_report = ?`, [tanggal]);
    const followupMap = followups.reduce((acc, row) => { acc[row.barang_id] = row; return acc; }, {});
    const anomalies = rows.filter(r => r.anomali_stok).map(r => ({
        ...r,
        followup_status: followupMap[r.barang_id]?.status || 'open',
        followup_pic: followupMap[r.barang_id]?.pic || '',
        followup_catatan: followupMap[r.barang_id]?.catatan || ''
    }));
    const timeline = await dbAll(`
        SELECT sl.id, sl.tanggal, sl.tipe, sl.qty, sl.keterangan, b.nama, b.kode_barang
        FROM stock_log sl INNER JOIN barang b ON b.id = sl.barang_id
        WHERE sl.tanggal = ? ${barangId ? 'AND sl.barang_id = ?' : ''} ORDER BY sl.id DESC LIMIT 50
    `, barangId ? [tanggal, barangId] : [tanggal]);
    const kpi = {
        total_produk: rows.length,
        total_stok_pagi: rows.reduce((a, r) => a + r.stok_pagi, 0),
        total_keluar_kemarin: rows.reduce((a, r) => a + r.pengeluaran_kemarin, 0),
        total_order_kemarin: rows.reduce((a, r) => a + r.order_kemarin, 0),
        total_stok_berjalan: rows.reduce((a, r) => a + r.stok_berjalan, 0),
        anomali_tinggi: anomalies.filter(r => r.severity === 'TINGGI').length,
        anomali_sedang: anomalies.filter(r => r.severity === 'SEDANG').length,
        anomali_rendah: anomalies.filter(r => r.severity === 'RENDAH').length,
        followup_open: anomalies.filter(r => r.followup_status === 'open').length,
        followup_investigating: anomalies.filter(r => r.followup_status === 'investigating').length,
        followup_resolved: anomalies.filter(r => r.followup_status === 'resolved').length
    };
    return { tanggal, tanggal_sumber: tanggal ? shiftDate(tanggal, -1) : formatDateLocal(new Date()), settings, data: rows, anomalies, timeline, kpi };
}

function normalizeImportRow(row) {
    const n = {};
    Object.entries(row).forEach(([k, v]) => { n[String(k).trim().toUpperCase()] = v; });
    return n;
}

async function upsertDailySnapshot(payload) {
    await dbRun(`
        INSERT INTO daily_snapshots (barang_id, tanggal_report, tanggal_sumber, stok_pagi,
            pengeluaran_kemarin, kiriman_kemarin, penjualan_kemarin, order_kemarin, produksi_kemarin, catatan)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(barang_id, tanggal_report) DO UPDATE SET
            tanggal_sumber=excluded.tanggal_sumber, stok_pagi=excluded.stok_pagi,
            pengeluaran_kemarin=excluded.pengeluaran_kemarin, kiriman_kemarin=excluded.kiriman_kemarin,
            penjualan_kemarin=excluded.penjualan_kemarin, order_kemarin=excluded.order_kemarin,
            produksi_kemarin=excluded.produksi_kemarin, catatan=excluded.catatan,
            imported_at=CURRENT_TIMESTAMP
    `, [payload.barang_id, payload.tanggal_report, payload.tanggal_sumber, payload.stok_pagi,
        payload.pengeluaran_kemarin, payload.kiriman_kemarin, payload.penjualan_kemarin,
        payload.order_kemarin, payload.produksi_kemarin, payload.catatan]);
}

async function autoDeductPackaging(barangId, qtyProduced, tanggal, keterangan = '') {
    if (!barangId || qtyProduced <= 0) return;
    const mappings = await dbAll(
        `SELECT pk.kemasan_id, pk.qty_per_unit, k.nama
         FROM produk_kemasan_mapping pk
         JOIN kemasan k ON k.id = pk.kemasan_id
         WHERE pk.barang_id = ?`, [barangId]
    );
    for (const m of mappings) {
        const totalDeduct = Math.ceil(m.qty_per_unit * qtyProduced);
        if (totalDeduct <= 0) continue;
        await dbRun(`UPDATE kemasan_stock SET qty = MAX(0, qty - ?), updated_at = CURRENT_TIMESTAMP WHERE kemasan_id = ?`,
            [totalDeduct, m.kemasan_id]);
        await dbRun(`INSERT INTO kemasan_log (kemasan_id, tipe, qty, tanggal, keterangan, source_type, source_id)
            VALUES (?, 'OUT', ?, ?, ?, 'produksi', ?)`,
            [m.kemasan_id, totalDeduct, tanggal, `Auto: ${keterangan || 'Produksi barang ' + barangId}`, String(barangId)]);
    }
}

// ================================================================
// ROUTES
// ================================================================

app.get('/health', (req, res) => res.json({ success: true, status: 'OK' }));

// LOGIN
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body || {};
        const user = await dbGet('SELECT id, username, role FROM users WHERE username = ? AND password = ?', [username, password]);
        if (!user) return res.status(401).json({ success: false, message: 'Username atau password salah.' });
        return res.json({ success: true, token: `local-token-${user.id}`, user });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// BARANG
app.get('/api/barang', async (req, res) => {
    try {
        const rows = await dbAll('SELECT * FROM barang ORDER BY nama');
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.post('/api/barang', async (req, res) => {
    try {
        const p = {
            id: req.body?.id ? toNumber(req.body.id) : null,
            kode_barang: String(req.body?.kode_barang || '').trim(),
            nama: String(req.body?.nama || '').trim(),
            jenis: String(req.body?.jenis || 'Mortar').trim(),
            satuan: String(req.body?.satuan || '').trim(),
            lead_time: toNumber(req.body?.lead_time, 1),
            min_buffer_days: toNumber(req.body?.min_buffer_days, 3),
            kapasitas_harian: toNumber(req.body?.kapasitas_harian, 500),
            kapasitas_gudang: toNumber(req.body?.kapasitas_gudang, 5000)
        };
        if (!p.kode_barang || !p.nama || !p.satuan) {
            return res.status(400).json({ success: false, message: 'Kode barang, nama, dan satuan wajib diisi.' });
        }
        if (p.id) {
            await dbRun(
                `UPDATE barang SET kode_barang=?,nama=?,jenis=?,satuan=?,lead_time=?,min_buffer_days=?,kapasitas_harian=?,kapasitas_gudang=? WHERE id=?`,
                [p.kode_barang, p.nama, p.jenis, p.satuan, p.lead_time, p.min_buffer_days, p.kapasitas_harian, p.kapasitas_gudang, p.id]
            );
        } else {
            await dbRun(
                `INSERT INTO barang (kode_barang,nama,jenis,satuan,lead_time,min_buffer_days,kapasitas_harian,kapasitas_gudang) VALUES (?,?,?,?,?,?,?,?)`,
                [p.kode_barang, p.nama, p.jenis, p.satuan, p.lead_time, p.min_buffer_days, p.kapasitas_harian, p.kapasitas_gudang]
            );
        }
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// REPORT (unified endpoint for dashboard/stok/produksi)
app.get('/api/report', async (req, res) => {
    try {
        const tanggal = toDateInput(req.query?.tanggal);
        const barangId = req.query?.barang_id ? toNumber(req.query.barang_id) : null;
        const report = await getReportData(tanggal, barangId);
        res.json({ success: true, ...report });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ANOMALY FOLLOWUP
app.post('/api/anomaly-followup', async (req, res) => {
    try {
        const p = {
            barang_id: toNumber(req.body?.barang_id),
            tanggal_report: toDateInput(req.body?.tanggal_report),
            status: String(req.body?.status || 'open').trim(),
            pic: String(req.body?.pic || '').trim(),
            catatan: String(req.body?.catatan || '').trim()
        };
        await dbRun(`
            INSERT INTO anomaly_followups (barang_id, tanggal_report, status, pic, catatan)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(barang_id, tanggal_report) DO UPDATE SET
                status=excluded.status, pic=excluded.pic, catatan=excluded.catatan, updated_at=CURRENT_TIMESTAMP
        `, [p.barang_id, p.tanggal_report, p.status, p.pic, p.catatan]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// STOCK LOG (input transaksi manual)
app.post('/api/stock-log', async (req, res) => {
    try {
        const p = {
            barang_id: toNumber(req.body?.barang_id),
            tipe: String(req.body?.tipe || 'IN'),
            qty: toNumber(req.body?.qty),
            tanggal: toDateInput(req.body?.tanggal),
            keterangan: String(req.body?.keterangan || '').trim()
        };
        if (!p.barang_id || !p.qty) return res.status(400).json({ success: false, message: 'Barang dan qty wajib diisi.' });
        await dbRun(`INSERT INTO stock_log (barang_id, tipe, qty, tanggal, keterangan) VALUES (?, ?, ?, ?, ?)`,
            [p.barang_id, p.tipe, p.qty, p.tanggal, p.keterangan]);

        // Auto-deduct packaging if production (IN)
        if (p.tipe === 'IN') {
            await autoDeductPackaging(p.barang_id, p.qty, p.tanggal, p.keterangan);
        }

        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ADMIN TASKS
app.get('/api/admin-tasks', async (req, res) => {
    try {
        const tanggal = toDateInput(req.query?.tanggal);
        await ensureDailyTasks(tanggal);
        const rows = await dbAll(`SELECT * FROM daily_admin_tasks WHERE tanggal = ? ORDER BY id`, [tanggal]);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.post('/api/admin-tasks', async (req, res) => {
    try {
        const p = {
            tanggal: toDateInput(req.body?.tanggal),
            task_key: String(req.body?.task_key || '').trim(),
            title: String(req.body?.title || '').trim(),
            is_done: req.body?.is_done ? 1 : 0,
            note: String(req.body?.note || '').trim()
        };
        await dbRun(`
            INSERT INTO daily_admin_tasks (tanggal, task_key, title, is_done, note) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(tanggal, task_key) DO UPDATE SET
                title=excluded.title, is_done=excluded.is_done, note=excluded.note, updated_at=CURRENT_TIMESTAMP
        `, [p.tanggal, p.task_key, p.title, p.is_done, p.note]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// FORECAST
app.get('/api/forecast/:id', async (req, res) => {
    try {
        const barangId = toNumber(req.params.id);
        const settings = await getSettingsMap();
        const usageMap = await getUsageAverages();
        const latestSnapshot = await dbGet(
            `SELECT * FROM daily_snapshots WHERE barang_id = ? ORDER BY tanggal_report DESC LIMIT 1`, [barangId]
        );
        const barang = await dbGet('SELECT * FROM barang WHERE id = ?', [barangId]);
        if (!barang) return res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });

        const info = usageMap[barangId] || {};
        const latestStock = latestSnapshot ? toNumber(latestSnapshot.stok_pagi) : 0;

        const avgProduksi = info.avg_produksi || 0;
        const avgPengeluaran = info.avg_pengeluaran || 0;
        const avgOrder = info.avg_order || 0;
        const backlogMap = await getActiveBacklog();
        const backlog = Math.max(0, backlogMap[barangId] || 0);

        const kapasitasHarian = Math.max(1, toNumber(barang.kapasitas_harian) || toNumber(settings.kapasitas_global, 10000));
        const targetStock = (avgPengeluaran > 0 ? avgPengeluaran : 1) * Math.max(1, toNumber(barang.min_buffer_days, 3));

        let currentStock = latestStock;
        const startDate = latestSnapshot?.tanggal_report || toDateInput();
        const forecast = [];
        for (let day = 1; day <= 14; day++) {
            const hari = shiftDate(startDate, day);
            const shortage = Math.max(0, targetStock - currentStock + backlog);
            const masuk = Math.min(kapasitasHarian, Math.max(avgProduksi, shortage > 0 ? shortage : 0));
            const keluar = avgPengeluaran > 0 ? avgPengeluaran : 1;
            const stokAkhir = currentStock + masuk - keluar;
            forecast.push({
                hari,
                stok_awal: Math.round(currentStock * 100) / 100,
                masuk: Math.round(masuk * 100) / 100,
                keluar: Math.round(keluar * 100) / 100,
                stok_akhir: Math.round(stokAkhir * 100) / 100,
                is_defisit: stokAkhir < 0
            });
            currentStock = stokAkhir;
        }
        res.json({
            success: true,
            data: forecast,
            summary: {
                avg_produksi: avgProduksi,
                avg_pengeluaran: avgPengeluaran,
                avg_order: avgOrder,
                avg_stok_pagi: info.avg_stok_pagi || 0,
                total_records: info.total_records || 0,
                latest_stock: latestStock,
                backlog,
                target_stock: targetStock
            }
        });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// SNAPSHOTS (for reporting)
app.get('/api/snapshots', async (req, res) => {
    try {
        const limit = toNumber(req.query?.limit, 100);
        const rows = await dbAll(`
            SELECT ds.*, b.nama, b.kode_barang, b.jenis
            FROM daily_snapshots ds
            LEFT JOIN barang b ON b.id = ds.barang_id
            ORDER BY ds.tanggal_report DESC, b.nama
            LIMIT ?
        `, [limit]);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Get distinct import dates with summary
app.get('/api/snapshots/dates', async (req, res) => {
    try {
        const rows = await dbAll(`
            SELECT tanggal_report, COUNT(*) as total_items,
                SUM(stok_pagi) as total_stok,
                SUM(produksi_kemarin) as total_produksi,
                SUM(pengeluaran_kemarin) as total_keluar,
                SUM(order_kemarin) as total_order
            FROM daily_snapshots
            GROUP BY tanggal_report
            ORDER BY tanggal_report DESC
        `);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Delete all snapshots for a specific date
app.delete('/api/snapshots/date/:tanggal', async (req, res) => {
    try {
        const tanggal = req.params.tanggal;
        const result = await dbRun('DELETE FROM daily_snapshots WHERE tanggal_report = ?', [tanggal]);
        await dbRun('DELETE FROM stock_log WHERE tanggal = ?', [tanggal]);
        res.json({ success: true, deleted: result.changes, message: `Data tanggal ${tanggal} berhasil dihapus.` });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// IMPORT EXCEL
app.post('/api/import/daily', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ success: false, message: 'File Excel belum dipilih.' });
        const tanggalDefault = toDateInput(req.body?.tanggal);
        const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        const headerRows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
        const headerRow = headerRows[0] || [];
        const normalizedHeaders = headerRow.map(cell => String(cell).trim().toUpperCase());
        const hasTanggalReport = normalizedHeaders.includes('TANGGAL_REPORT');
        const hasTanggalSumber = normalizedHeaders.includes('TANGGAL_SUMBER');
        const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });
        let processed = 0;
        let explicitTanggalCount = 0;
        for (const rawRow of rows) {
            const row = normalizeImportRow(rawRow);
            const kodeBarang = String(row.KODE || row.KODE_BARANG || '').trim();
            if (!kodeBarang) continue;
            const barang = await dbGet('SELECT * FROM barang WHERE kode_barang = ?', [kodeBarang]);
            if (!barang) continue;
            const tanggalReportValue = String(row.TANGGAL_REPORT || '').trim();
            const tanggalSumberValue = String(row.TANGGAL_SUMBER || '').trim();
            if (tanggalReportValue) explicitTanggalCount++;
            const tanggalReport = toDateInput(tanggalReportValue || tanggalDefault);
            const tanggalSumber = toDateInput(tanggalSumberValue || shiftDate(tanggalReport, -1));
            const stokPagi = toNumber(row.STOK_PAGI || row.STOK_AWAL);
            const produksiKemarin = toNumber(row.PRODUKSI_KEMARIN || row.PRODUKSI);
            const stokKeluarKemarin = toNumber(row.STOK_KELUAR_KEMARIN || row.KELUAR_KEMARIN || row.PENGELUARAN_KEMARIN || row.KELUAR);
            const orderKemarin = toNumber(row.ORDER_KEMARIN || row.ORDERAN_BARU_KEMARIN || row.ORDER_BARU_KEMARIN || row.ORDER);
            const catatan = String(row.CATATAN || '').trim();

            const payload = {
                barang_id: barang.id,
                tanggal_report: tanggalReport,
                tanggal_sumber: tanggalSumber,
                stok_pagi: stokPagi,
                pengeluaran_kemarin: stokKeluarKemarin,
                kiriman_kemarin: toNumber(row.KIRIMAN_KEMARIN || row.KIRIMAN || 0),
                penjualan_kemarin: toNumber(row.PENJUALAN_KEMARIN || row.PENJUALAN || 0),
                order_kemarin: orderKemarin,
                produksi_kemarin: produksiKemarin,
                catatan
            };
            await upsertDailySnapshot(payload);

            // Order kemarin → masuk backlog
            if (orderKemarin > 0) {
                await addOrdersToBacklog(barang.id, orderKemarin, tanggalReport, tanggalSumber);
            }
            // Stok keluar → kurangi backlog (FIFO)
            if (stokKeluarKemarin > 0) {
                await reduceBacklogFromPengeluaran(barang.id, stokKeluarKemarin);
            }
            // Produksi kemarin → kurangi stok kemasan otomatis
            if (produksiKemarin > 0) {
                await autoDeductPackaging(barang.id, produksiKemarin, tanggalReport, `Import Excel: ${kodeBarang}`);
            }

            processed++;
        }
        let message = `Import selesai. ${processed} baris berhasil diproses.`;
        const warnings = [];
        if (processed > 0) {
            if (!hasTanggalReport) warnings.push(`Kolom TANGGAL_REPORT tidak ditemukan. Menggunakan tanggal default ${tanggalDefault}.`);
            if (!hasTanggalSumber) warnings.push(`Kolom TANGGAL_SUMBER tidak ditemukan. Otomatis = TANGGAL_REPORT - 1 hari.`);
            else if (explicitTanggalCount < processed) warnings.push(`${processed - explicitTanggalCount} baris tanpa TANGGAL_REPORT, pakai default.`);
        }
        res.json({ success: true, message, warnings });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// BACKFILL HISTORICAL DATA (generate dummy data for past N days)
app.post('/api/backfill', async (req, res) => {
    try {
        const days = toNumber(req.body?.days, 30);
        const startDate = req.body?.start_date;

        const lastImport = await dbGet('SELECT MAX(tanggal_report) as last_date FROM daily_snapshots');
        if (!lastImport?.last_date && !startDate) {
            return res.status(400).json({ success: false, message: 'Belum ada data import. Import data dulu sebelum backfill.' });
        }

        let currentDate = startDate || shiftDate(lastImport.last_date, -1);
        const barangList = await dbAll('SELECT * FROM barang ORDER BY id');
        let totalRows = 0;

        for (let d = 0; d < days; d++) {
            const tanggalReport = shiftDate(currentDate, -d);
            const tanggalSumber = shiftDate(tanggalReport, -1);

            for (const barang of barangList) {
                const prevSnapshot = await dbGet(
                    'SELECT * FROM daily_snapshots WHERE barang_id = ? AND tanggal_report = ? ORDER BY tanggal_report DESC LIMIT 1',
                    [barang.id, shiftDate(tanggalReport, -1)]
                );
                const stokPagi = prevSnapshot
                    ? Math.max(0, toNumber(prevSnapshot.stok_pagi) + toNumber(prevSnapshot.produksi_kemarin) - toNumber(prevSnapshot.pengeluaran_kemarin))
                    : Math.round(Math.random() * 3000 + 800);

                const pengeluaran = Math.max(0, Math.round(stokPagi * (0.1 + Math.random() * 0.25)));
                const order = Math.max(0, Math.round(pengeluaran * (0.5 + Math.random() * 1.0)));
                const produksi = Math.max(0, Math.round(pengeluaran * (0.6 + Math.random() * 0.6)));

                const payload = {
                    barang_id: barang.id,
                    tanggal_report: tanggalReport,
                    tanggal_sumber: tanggalSumber,
                    stok_pagi: stokPagi,
                    pengeluaran_kemarin: pengeluaran,
                    kiriman_kemarin: 0,
                    penjualan_kemarin: 0,
                    order_kemarin: order,
                    produksi_kemarin: produksi,
                    catatan: 'Auto-generated backfill'
                };
                await upsertDailySnapshot(payload);

                if (order > 0) {
                    await addOrdersToBacklog(barang.id, order, tanggalReport, tanggalSumber);
                }
                if (pengeluaran > 0) {
                    await reduceBacklogFromPengeluaran(barang.id, pengeluaran);
                }

                totalRows++;
            }
        }

        res.json({ success: true, message: `Backfill selesai. ${totalRows} baris data historis (${days} hari) berhasil dibuat.`, days, total_rows: totalRows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// TEMPLATE EXCEL DOWNLOAD
app.get('/api/template/excel', async (req, res) => {
    try {
        const barangList = await dbAll('SELECT kode_barang, nama FROM barang ORDER BY nama');
        // Auto-continue: find last import date, use next day as new report date
        const lastImport = await dbGet('SELECT MAX(tanggal_report) as last_date FROM daily_snapshots');
        let tanggalReport, tanggalSumber;
        if (lastImport?.last_date) {
            tanggalReport = shiftDate(lastImport.last_date, 1);
            tanggalSumber = lastImport.last_date;
        } else {
            tanggalReport = formatDateLocal(new Date());
            tanggalSumber = shiftDate(tanggalReport, -1);
        }
        const wb = XLSX.utils.book_new();
        const wsData = [
            ['TANGGAL_REPORT', 'TANGGAL_SUMBER', 'KODE', 'STOK_PAGI', 'PRODUKSI_KEMARIN', 'STOK_KELUAR_KEMARIN', 'ORDER_KEMARIN', 'CATATAN'],
            ...barangList.map(b => [tanggalReport, tanggalSumber, b.kode_barang, 0, 0, 0, 0, ''])
        ];
        const ws = XLSX.utils.aoa_to_sheet(wsData);
        ws['!cols'] = [{wch:14},{wch:14},{wch:12},{wch:12},{wch:18},{wch:22},{wch:14},{wch:25}];
        XLSX.utils.book_append_sheet(wb, ws, 'Laporan Harian');
        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Disposition', `attachment; filename=template_${tanggalReport}.xlsx`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buf);
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// AI REPORT — narrative dari data real
app.get('/api/ai-report', async (req, res) => {
    try {
        const tanggal = toDateInput(req.query?.tanggal);
        const report = await getReportData(tanggal);
        const topRisks = [...report.data]
            .filter(r => r.status !== 'AMAN' || r.recommendation > 0)
            .sort((a, b) => (b.recommendation + b.backlog_aktif) - (a.recommendation + a.backlog_aktif))
            .slice(0, 5);

        // Coba Claude API jika ada key
        let narrative = null;
        const anthropicKey = process.env.ANTHROPIC_API_KEY;
        if (anthropicKey) {
            try {
                const dataStr = report.data.map(r =>
                    `${r.nama}: stok=${r.stok_berjalan} ${r.satuan}, buffer=${r.buffer} hari, status=${r.status}, rekomendasi produksi=${r.recommendation} ${r.satuan}`
                ).join('\n');
                const prompt = `Kamu adalah analis produksi pabrik semen mortar dan bata ringan AAC.
Data stok hari ini (${tanggal}):
${dataStr}

Anomali: ${report.anomalies.length} produk
Total stok berjalan: ${report.kpi.total_stok_berjalan}
Total order kemarin: ${report.kpi.total_order_kemarin}

Berikan analisis ringkas dalam Bahasa Indonesia (max 200 kata):
1. Kondisi umum stok saat ini
2. Produk yang paling perlu perhatian
3. Rekomendasi tindakan hari ini`;

                const aiRes = await fetch('https://api.anthropic.com/v1/messages', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-api-key': anthropicKey,
                        'anthropic-version': '2023-06-01'
                    },
                    body: JSON.stringify({
                        model: 'claude-sonnet-4-20250514',
                        max_tokens: 500,
                        messages: [{ role: 'user', content: prompt }]
                    })
                });
                if (aiRes.ok) {
                    const aiData = await aiRes.json();
                    narrative = aiData.content?.[0]?.text;
                }
            } catch (aiErr) { console.error('AI error:', aiErr.message); }
        }

        if (!narrative) {
            // Fallback narrative berbasis data
            const riskItems = report.data.filter(r => r.status === 'BAHAYA');
            const waspItems = report.data.filter(r => r.status === 'WASPADA');
            const lines = [
                `📊 Ringkasan Stok — ${new Date(tanggal+'T00:00:00').toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}`,
                '',
                `Total stok berjalan: ${report.kpi.total_stok_berjalan.toLocaleString('id-ID')} unit dari ${report.data.length} produk aktif.`,
                `Order masuk kemarin: ${report.kpi.total_order_kemarin.toLocaleString('id-ID')} unit.`,
                report.anomalies.length > 0
                    ? `⚠ Terdeteksi ${report.anomalies.length} anomali stok yang perlu ditindaklanjuti.`
                    : '✅ Tidak ada anomali stok terdeteksi hari ini.',
                '',
            ];
            if (riskItems.length) {
                lines.push(`[BAHAYA] Produk BAHAYA (${riskItems.length}):`);
                riskItems.forEach(r => lines.push(`  * ${r.nama}: ${r.stok_berjalan} ${r.satuan}, buffer ${r.buffer} hari - SEGERA PRODUKSI ${r.recommendation} ${r.satuan}`));
                lines.push('');
            }
            if (waspItems.length) {
                lines.push(`[WASPADA] Produk WASPADA (${waspItems.length}):`);
                waspItems.forEach(r => lines.push(`  * ${r.nama}: ${r.stok_berjalan} ${r.satuan}, buffer ${r.buffer} hari - Rekomendasi produksi ${r.recommendation} ${r.satuan}`));
                lines.push('');
            }
            if (!riskItems.length && !waspItems.length) {
                lines.push('[AMAN] Semua produk dalam kondisi AMAN. Lanjutkan produksi sesuai jadwal normal.');
            }
            narrative = lines.join('\n');
        }

        const recommendations = topRisks
            .filter(r => r.recommendation > 0)
            .map(r => `Prioritaskan produksi ${r.nama}: ${r.recommendation.toLocaleString('id-ID')} ${r.satuan} untuk menjaga buffer ${r.min_buffer_days} hari.`);

        if (report.kpi.followup_open > 0) {
            recommendations.push(`Selesaikan ${report.kpi.followup_open} follow-up anomali yang masih open.`);
        }

        res.json({ success: true, narrative, top_risks: topRisks, recommendations });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// AI ASK
app.post('/api/ai-ask', async (req, res) => {
    try {
        const question = String(req.body?.question || '').trim();
        const tanggal = toDateInput(req.body?.tanggal);
        if (!question) return res.status(400).json({ success: false, message: 'Pertanyaan kosong.' });
        const report = await getReportData(tanggal);
        const dataStr = report.data.map(r =>
            `${r.nama} (${r.jenis}): stok=${r.stok_berjalan} ${r.satuan}, buffer=${r.buffer} hari, status=${r.status}, produksi kemarin=${r.produksi_kemarin}, keluar kemarin=${r.pengeluaran_kemarin}, order=${r.order_kemarin}, rekomendasi=${r.recommendation}`
        ).join('\n');

        const anthropicKey = process.env.ANTHROPIC_API_KEY;
        let answer = null;
        if (anthropicKey) {
            try {
                const aiRes = await fetch('https://api.anthropic.com/v1/messages', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-api-key': anthropicKey,
                        'anthropic-version': '2023-06-01'
                    },
                    body: JSON.stringify({
                        model: 'claude-sonnet-4-20250514',
                        max_tokens: 800,
                        messages: [{
                            role: 'user',
                            content: `Kamu adalah AI advisor pabrik semen mortar dan bata ringan AAC.
Data stok terkini (${tanggal}):
${dataStr}

Pertanyaan dari manajemen: "${question}"

Jawab dalam Bahasa Indonesia, jelas, ringkas, dan berbasis data di atas.`
                        }]
                    })
                });
                if (aiRes.ok) {
                    const aiData = await aiRes.json();
                    answer = aiData.content?.[0]?.text;
                }
            } catch (aiErr) { console.error('AI error:', aiErr.message); }
        }

        if (!answer) {
            answer = `Berdasarkan data stok per ${tanggal}:\n\n`;
            if (question.toLowerCase().includes('habis') || question.toLowerCase().includes('stockout')) {
                const risks = report.data.filter(r => r.buffer < 5).sort((a, b) => a.buffer - b.buffer);
                if (risks.length) {
                    answer += risks.map(r => `• ${r.nama}: estimasi habis ${r.estimasi_habis} (buffer ${r.buffer} hari)`).join('\n');
                } else {
                    answer += 'Tidak ada produk yang berisiko stockout dalam waktu dekat.';
                }
            } else if (question.toLowerCase().includes('produksi')) {
                const needProd = report.data.filter(r => r.recommendation > 0);
                if (needProd.length) {
                    answer += 'Produk yang perlu diproduksi:\n' + needProd.map(r => `• ${r.nama}: ${r.recommendation.toLocaleString('id-ID')} ${r.satuan}`).join('\n');
                } else {
                    answer += 'Tidak ada kebutuhan produksi mendesak saat ini.';
                }
            } else {
                answer += `Total stok berjalan: ${report.kpi.total_stok_berjalan.toLocaleString('id-ID')} unit.\n`;
                answer += `Produk BAHAYA: ${report.kpi.anomali_tinggi}. Produk WASPADA: ${report.kpi.anomali_sedang}.`;
            }
        }

        res.json({ success: true, answer });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// SETTINGS
app.get('/api/settings', async (req, res) => {
    try {
        const s = await getSettingsMap();
        res.json({ success: true, data: s });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.post('/api/settings', async (req, res) => {
    try {
        const updates = req.body || {};
        for (const [key, value] of Object.entries(updates)) {
            await dbRun(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, [key, String(value)]);
        }
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ================================================================
// ORDER BACKLOG ROUTES
// ================================================================

// Get all active backlog per product (comprehensive: import + sales + initial)
app.get('/api/backlog', async (req, res) => {
    try {
        const importRows = await dbAll(`
            SELECT ob.id, ob.barang_id, b.kode_barang, b.nama, b.satuan,
                ob.qty as qty_order, ob.tanggal_order, ob.sisa_qty, ob.status, ob.sumber
            FROM order_backlog ob
            JOIN barang b ON b.id = ob.barang_id
            WHERE ob.status = 'pending' AND ob.sisa_qty > 0
            ORDER BY ob.tanggal_order ASC
        `);
        const salesRows = await dbAll(`
            SELECT so.id, so.barang_id, b.kode_barang, b.nama, b.satuan,
                so.qty as qty_order, so.tanggal_order, so.qty as sisa_qty, so.status, 'sales' as sumber,
                so.no_do, so.customer, so.keterangan
            FROM sales_orders so
            JOIN barang b ON b.id = so.barang_id
            WHERE so.status = 'pending'
            ORDER BY so.tanggal_order ASC
        `);
        const initialRows = await dbAll(`
            SELECT ipd.id, ipd.barang_id, b.kode_barang, b.nama, b.satuan,
                ipd.qty as qty_order, '-' as tanggal_order, ipd.qty as sisa_qty, 'pending' as status, 'initial' as sumber,
                ipd.keterangan
            FROM initial_pending_do ipd
            JOIN barang b ON b.id = ipd.barang_id
            WHERE ipd.qty > 0
        `);
        const summary = await dbAll(`
            SELECT b.id, b.kode_barang, b.nama, b.satuan,
                COALESCE(SUM(ob.sisa_qty), 0) as backlog_import,
                COALESCE(SUM(CASE WHEN so.status = 'pending' THEN so.qty ELSE 0 END), 0) as backlog_sales,
                COALESCE(ipd.qty, 0) as backlog_initial,
                COALESCE(SUM(ob.sisa_qty), 0) + COALESCE(SUM(CASE WHEN so.status = 'pending' THEN so.qty ELSE 0 END), 0) + COALESCE(ipd.qty, 0) as total_backlog
            FROM barang b
            LEFT JOIN order_backlog ob ON ob.barang_id = b.id AND ob.status = 'pending' AND ob.sisa_qty > 0
            LEFT JOIN sales_orders so ON so.barang_id = b.id AND so.status = 'pending'
            LEFT JOIN initial_pending_do ipd ON ipd.barang_id = b.id
            GROUP BY b.id
            HAVING total_backlog > 0
            ORDER BY total_backlog DESC
        `);
        res.json({ success: true, import_backlog: importRows, sales_backlog: salesRows, initial_backlog: initialRows, summary });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Manually adjust backlog (cancel or add order)
app.post('/api/backlog/adjust', async (req, res) => {
    try {
        const p = {
            barang_id: toNumber(req.body?.barang_id),
            qty: toNumber(req.body?.qty),
            tipe: String(req.body?.tipe || 'add').trim(),
            sumber: String(req.body?.sumber || 'excel').trim(),
            keterangan: String(req.body?.keterangan || '').trim()
        };
        if (!p.barang_id || !p.qty) return res.status(400).json({ success: false, message: 'Barang dan qty wajib diisi.' });
        const tanggal = toDateInput(req.body?.tanggal);
        if (p.tipe === 'add') {
            if (p.sumber === 'sales') {
                // Add as sales order
                await dbRun(`INSERT INTO sales_orders (barang_id, qty, tanggal_order, tanggal_input, no_do, customer, keterangan)
                    VALUES (?, ?, ?, ?, NULL, NULL, ?)`,
                    [p.barang_id, p.qty, tanggal, formatDateLocal(new Date()), p.keterangan || 'Manual adjust']);
            } else {
                await addOrdersToBacklog(p.barang_id, p.qty, tanggal, tanggal);
            }
        } else {
            // Reduce from import backlog first, then sales orders
            await reduceBacklogFromPengeluaran(p.barang_id, p.qty);
        }
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Clear old fulfilled backlogs
app.post('/api/backlog/clean', async (req, res) => {
    try {
        const result = await dbRun(`DELETE FROM order_backlog WHERE status = 'fulfilled' AND tanggal_order < ?`,
            [shiftDate(formatDateLocal(new Date()), -30)]);
        res.json({ success: true, cleaned: result.changes });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ================================================================
// SALES ORDER ROUTES — Input manual order per tanggal
// ================================================================

// Get all sales orders
app.get('/api/sales-orders', async (req, res) => {
    try {
        const status = req.query?.status || 'all';
        const tanggal = req.query?.tanggal || null;
        let sql = `SELECT so.*, b.kode_barang, b.nama as barang_nama, b.satuan
                   FROM sales_orders so JOIN barang b ON b.id = so.barang_id WHERE 1=1`;
        const params = [];
        if (status !== 'all') { sql += ` AND so.status = ?`; params.push(status); }
        if (tanggal) { sql += ` AND so.tanggal_order = ?`; params.push(tanggal); }
        sql += ` ORDER BY so.tanggal_order DESC, so.id DESC`;
        const rows = await dbAll(sql, params);
        const summary = await dbAll(`
            SELECT b.id, b.kode_barang, b.nama, b.satuan,
                COALESCE(SUM(so.qty), 0) as total_pending_orders,
                COALESCE(ipd.qty, 0) as initial_pending_do
            FROM barang b
            LEFT JOIN sales_orders so ON so.barang_id = b.id AND so.status = 'pending'
            LEFT JOIN initial_pending_do ipd ON ipd.barang_id = b.id
            GROUP BY b.id
            HAVING total_pending_orders > 0 OR initial_pending_do > 0
            ORDER BY total_pending_orders + initial_pending_do DESC
        `);
        res.json({ success: true, data: rows, summary });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Create sales order
app.post('/api/sales-orders', async (req, res) => {
    try {
        const p = {
            barang_id: toNumber(req.body?.barang_id),
            qty: toNumber(req.body?.qty),
            tanggal_order: toDateInput(req.body?.tanggal_order),
            no_do: String(req.body?.no_do || '').trim(),
            customer: String(req.body?.customer || '').trim(),
            keterangan: String(req.body?.keterangan || '').trim()
        };
        if (!p.barang_id || !p.qty) return res.status(400).json({ success: false, message: 'Produk dan qty wajib diisi.' });
        await dbRun(`INSERT INTO sales_orders (barang_id, qty, tanggal_order, tanggal_input, no_do, customer, keterangan)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [p.barang_id, p.qty, p.tanggal_order, formatDateLocal(new Date()), p.no_do, p.customer, p.keterangan]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Update sales order status (fulfill/cancel)
app.post('/api/sales-orders/:id/status', async (req, res) => {
    try {
        const id = toNumber(req.params.id);
        const status = String(req.body?.status || 'pending').trim();
        await dbRun(`UPDATE sales_orders SET status = ? WHERE id = ?`, [status, id]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Delete sales order
app.delete('/api/sales-orders/:id', async (req, res) => {
    try {
        await dbRun(`DELETE FROM sales_orders WHERE id = ?`, [toNumber(req.params.id)]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ================================================================
// INITIAL PENDING DO ROUTES — Data backlog awal sebelum sistem
// ================================================================

// Get initial pending DO
app.get('/api/initial-pending-do', async (req, res) => {
    try {
        const rows = await dbAll(`
            SELECT ipd.*, b.kode_barang, b.nama as barang_nama, b.satuan
            FROM initial_pending_do ipd
            JOIN barang b ON b.id = ipd.barang_id
            ORDER BY b.nama
        `);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Set/update initial pending DO
app.post('/api/initial-pending-do', async (req, res) => {
    try {
        const p = {
            barang_id: toNumber(req.body?.barang_id),
            qty: toNumber(req.body?.qty),
            keterangan: String(req.body?.keterangan || '').trim()
        };
        if (!p.barang_id) return res.status(400).json({ success: false, message: 'Produk wajib diisi.' });
        await dbRun(`
            INSERT INTO initial_pending_do (barang_id, qty, keterangan)
            VALUES (?, ?, ?)
            ON CONFLICT(barang_id) DO UPDATE SET qty = excluded.qty, keterangan = excluded.keterangan, input_at = CURRENT_TIMESTAMP
        `, [p.barang_id, p.qty, p.keterangan]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ================================================================
// DATA MANAGEMENT ROUTES — Delete, Edit, Reset
// ================================================================

// Delete a single snapshot
app.delete('/api/snapshot/:id', async (req, res) => {
    try {
        const id = toNumber(req.params.id);
        const snapshot = await dbGet('SELECT * FROM daily_snapshots WHERE id = ?', [id]);
        if (!snapshot) return res.status(404).json({ success: false, message: 'Snapshot tidak ditemukan.' });
        await dbRun('DELETE FROM daily_snapshots WHERE id = ?', [id]);
        res.json({ success: true, message: 'Snapshot berhasil dihapus.' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Edit a single snapshot
app.put('/api/snapshot/:id', async (req, res) => {
    try {
        const id = toNumber(req.params.id);
        const snapshot = await dbGet('SELECT * FROM daily_snapshots WHERE id = ?', [id]);
        if (!snapshot) return res.status(404).json({ success: false, message: 'Snapshot tidak ditemukan.' });
        const p = {
            stok_pagi: toNumber(req.body?.stok_pagi),
            produksi_kemarin: toNumber(req.body?.produksi_kemarin),
            pengeluaran_kemarin: toNumber(req.body?.pengeluaran_kemarin),
            order_kemarin: toNumber(req.body?.order_kemarin),
            catatan: String(req.body?.catatan || snapshot.catatan || '').trim()
        };
        await dbRun(`UPDATE daily_snapshots SET stok_pagi=?, produksi_kemarin=?, pengeluaran_kemarin=?, order_kemarin=?, catatan=? WHERE id=?`,
            [p.stok_pagi, p.produksi_kemarin, p.pengeluaran_kemarin, p.order_kemarin, p.catatan, id]);
        res.json({ success: true, message: 'Snapshot berhasil diupdate.' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Reset ALL data (with confirmation!)
app.post('/api/reset-all', async (req, res) => {
    try {
        const { confirm, keep_master } = req.body || {};
        if (confirm !== 'RESET_SEMUA_DATA') {
            return res.status(400).json({ success: false, message: 'Konfirmasi diperlukan. Kirim { confirm: "RESET_SEMUA_DATA" }.' });
        }
        // Delete all transactional data
        await dbRun('DELETE FROM daily_snapshots');
        await dbRun('DELETE FROM stock_log');
        await dbRun('DELETE FROM anomaly_followups');
        await dbRun('DELETE FROM daily_admin_tasks');
        await dbRun('DELETE FROM order_backlog');
        await dbRun('DELETE FROM sales_orders');
        await dbRun('DELETE FROM initial_pending_do');
        // Optionally keep master data (barang, kemasan, settings)
        if (!keep_master) {
            await dbRun('DELETE FROM barang');
            await dbRun('DELETE FROM kemasan_stock');
            await dbRun('DELETE FROM kemasan');
            await dbRun('DELETE FROM kemasan_po');
            await dbRun('DELETE FROM kemasan_log');
            await dbRun('DELETE FROM produk_kemasan_mapping');
        }
        res.json({ success: true, message: 'Semua data berhasil direset.' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Delete single product (and all related data)
app.delete('/api/barang/:id', async (req, res) => {
    try {
        const id = toNumber(req.params.id);
        await dbRun('DELETE FROM daily_snapshots WHERE barang_id = ?', [id]);
        await dbRun('DELETE FROM stock_log WHERE barang_id = ?', [id]);
        await dbRun('DELETE FROM anomaly_followups WHERE barang_id = ?', [id]);
        await dbRun('DELETE FROM order_backlog WHERE barang_id = ?', [id]);
        await dbRun('DELETE FROM sales_orders WHERE barang_id = ?', [id]);
        await dbRun('DELETE FROM initial_pending_do WHERE barang_id = ?', [id]);
        await dbRun('DELETE FROM produk_kemasan_mapping WHERE barang_id = ?', [id]);
        await dbRun('DELETE FROM barang WHERE id = ?', [id]);
        res.json({ success: true, message: 'Produk berhasil dihapus.' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Delete sales order
app.delete('/api/sales-orders/:id', async (req, res) => {
    try {
        await dbRun(`DELETE FROM sales_orders WHERE id = ?`, [toNumber(req.params.id)]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Delete initial pending DO
app.delete('/api/initial-pending-do/:id', async (req, res) => {
    try {
        await dbRun(`DELETE FROM initial_pending_do WHERE id = ?`, [toNumber(req.params.id)]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ================================================================
// PRINT / PDF REPORT ROUTES
// ================================================================

app.get('/api/print/produksi', async (req, res) => {
    try {
        const tanggal = toDateInput(req.query?.tanggal);
        const report = await getReportData(tanggal);

        // Separate by urgency
        const bahaya = report.data.filter(r => r.status === 'BAHAYA').sort((a, b) => a.buffer - b.buffer);
        const waspada = report.data.filter(r => r.status === 'WASPADA').sort((a, b) => a.buffer - b.buffer);
        const aman = report.data.filter(r => r.status === 'AMAN');
        const needsProduction = report.data.filter(r => r.rencana_produksi > 0).sort((a, b) => b.rencana_produksi - a.rencana_produksi);

        res.json({
            success: true,
            tanggal,
            generated_at: new Date().toLocaleString('id-ID'),
            summary: {
                total_produk: report.data.length,
                total_stok: report.kpi.total_stok_berjalan,
                total_backlog: report.data.reduce((s, r) => s + r.backlog, 0),
                bahaya_count: bahaya.length,
                waspada_count: waspada.length,
                aman_count: aman.length,
                perlu_produksi: needsProduction.length
            },
            bahaya,
            waspada,
            aman,
            needs_production: needsProduction,
            all_data: report.data
        });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ================================================================
// KEMASAN (PACKAGING) ROUTES
// ================================================================

// Get all kemasan types with stock
app.get('/api/kemasan', async (req, res) => {
    try {
        const rows = await dbAll(`
            SELECT k.*, ks.qty as current_stock
            FROM kemasan k
            LEFT JOIN kemasan_stock ks ON ks.kemasan_id = k.id
            WHERE k.aktif = 1
            ORDER BY k.nama
        `);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Create/update kemasan
app.post('/api/kemasan', async (req, res) => {
    try {
        const p = {
            id: req.body?.id ? toNumber(req.body.id) : null,
            nama: String(req.body?.nama || '').trim(),
            satuan: String(req.body?.satuan || 'pcs').trim(),
            min_stock: toNumber(req.body?.min_stock, 1000),
            supplier: String(req.body?.supplier || '').trim(),
            aktif: req.body?.aktif !== undefined ? (req.body.aktif ? 1 : 0) : 1
        };
        if (!p.nama) return res.status(400).json({ success: false, message: 'Nama kemasan wajib diisi.' });
        if (p.id) {
            await dbRun(`UPDATE kemasan SET nama=?,satuan=?,min_stock=?,supplier=?,aktif=? WHERE id=?`,
                [p.nama, p.satuan, p.min_stock, p.supplier, p.aktif, p.id]);
        } else {
            const result = await dbRun(`INSERT INTO kemasan (nama,satuan,min_stock,supplier) VALUES (?,?,?,?)`,
                [p.nama, p.satuan, p.min_stock, p.supplier]);
            await dbRun(`INSERT INTO kemasan_stock (kemasan_id, qty) VALUES (?, 0)`, [result.id]);
        }
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Get kemasan stock overview
app.get('/api/kemasan/stock', async (req, res) => {
    try {
        const rows = await dbAll(`
            SELECT k.id, k.nama, k.satuan, k.min_stock, k.supplier, ks.qty as current_stock,
                CASE WHEN ks.qty <= 0 THEN 'HABIS'
                     WHEN ks.qty <= k.min_stock * 0.5 THEN 'KRITIS'
                     WHEN ks.qty <= k.min_stock THEN 'RENDAH'
                     ELSE 'AMAN' END as status
            FROM kemasan k
            LEFT JOIN kemasan_stock ks ON ks.kemasan_id = k.id
            WHERE k.aktif = 1
            ORDER BY k.nama
        `);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Adjust stock manually (IN = add, OUT = deduct)
app.post('/api/kemasan/stock-adjust', async (req, res) => {
    try {
        const p = {
            kemasan_id: toNumber(req.body?.kemasan_id),
            tipe: String(req.body?.tipe || 'IN').trim(),
            qty: toNumber(req.body?.qty),
            tanggal: toDateInput(req.body?.tanggal),
            keterangan: String(req.body?.keterangan || '').trim()
        };
        if (!p.kemasan_id || !p.qty) return res.status(400).json({ success: false, message: 'Kemasan dan qty wajib diisi.' });
        if (p.tipe === 'IN') {
            await dbRun(`UPDATE kemasan_stock SET qty = qty + ?, updated_at = CURRENT_TIMESTAMP WHERE kemasan_id = ?`,
                [p.qty, p.kemasan_id]);
        } else {
            await dbRun(`UPDATE kemasan_stock SET qty = MAX(0, qty - ?), updated_at = CURRENT_TIMESTAMP WHERE kemasan_id = ?`,
                [p.qty, p.kemasan_id]);
        }
        await dbRun(`INSERT INTO kemasan_log (kemasan_id, tipe, qty, tanggal, keterangan, source_type)
            VALUES (?, ?, ?, ?, ?, 'manual')`,
            [p.kemasan_id, p.tipe, p.qty, p.tanggal, p.keterangan]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// PO routes
app.get('/api/kemasan/po', async (req, res) => {
    try {
        const status = req.query?.status || 'all';
        let sql = `
            SELECT po.*, k.nama as kemasan_nama, k.satuan
            FROM kemasan_po po
            JOIN kemasan k ON k.id = po.kemasan_id
            WHERE 1=1
        `;
        const params = [];
        if (status !== 'all') { sql += ` AND po.status = ?`; params.push(status); }
        sql += ` ORDER BY po.created_at DESC`;
        const rows = await dbAll(sql, params);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.post('/api/kemasan/po', async (req, res) => {
    try {
        const p = {
            kemasan_id: toNumber(req.body?.kemasan_id),
            qty: toNumber(req.body?.qty),
            tanggal_order: toDateInput(req.body?.tanggal_order),
            supplier: String(req.body?.supplier || '').trim(),
            no_po: String(req.body?.no_po || '').trim(),
            catatan: String(req.body?.catatan || '').trim()
        };
        if (!p.kemasan_id || !p.qty) return res.status(400).json({ success: false, message: 'Kemasan dan qty wajib diisi.' });
        await dbRun(`INSERT INTO kemasan_po (kemasan_id, qty, tanggal_order, supplier, no_po, catatan)
            VALUES (?, ?, ?, ?, ?, ?)`,
            [p.kemasan_id, p.qty, p.tanggal_order, p.supplier, p.no_po, p.catatan]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.post('/api/kemasan/po/:id/receive', async (req, res) => {
    try {
        const poId = toNumber(req.params.id);
        const tanggalTerima = toDateInput(req.body?.tanggal_terima);
        const po = await dbGet('SELECT * FROM kemasan_po WHERE id = ?', [poId]);
        if (!po) return res.status(404).json({ success: false, message: 'PO tidak ditemukan.' });
        if (po.status === 'received') return res.status(400).json({ success: false, message: 'PO sudah diterima.' });

        await dbRun(`UPDATE kemasan_po SET status = 'received', tanggal_terima = ? WHERE id = ?`,
            [tanggalTerima, poId]);
        await dbRun(`UPDATE kemasan_stock SET qty = qty + ?, updated_at = CURRENT_TIMESTAMP WHERE kemasan_id = ?`,
            [po.qty, po.kemasan_id]);
        await dbRun(`INSERT INTO kemasan_log (kemasan_id, tipe, qty, tanggal, keterangan, source_type, source_id)
            VALUES (?, 'IN', ?, ?, ?, 'po', ?)`,
            [po.kemasan_id, po.qty, tanggalTerima, `PO diterima: ${po.no_po || 'No#' + poId}`, String(poId)]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Produk-Kemasan Mapping
app.get('/api/produk-kemasan-mapping', async (req, res) => {
    try {
        const rows = await dbAll(`
            SELECT pk.*, b.kode_barang, b.nama as barang_nama, k.nama as kemasan_nama, k.satuan as kemasan_satuan
            FROM produk_kemasan_mapping pk
            JOIN barang b ON b.id = pk.barang_id
            JOIN kemasan k ON k.id = pk.kemasan_id
            ORDER BY b.nama, k.nama
        `);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.post('/api/produk-kemasan-mapping', async (req, res) => {
    try {
        const p = {
            barang_id: toNumber(req.body?.barang_id),
            kemasan_id: toNumber(req.body?.kemasan_id),
            qty_per_unit: toNumber(req.body?.qty_per_unit, 1)
        };
        if (!p.barang_id || !p.kemasan_id) return res.status(400).json({ success: false, message: 'Barang dan kemasan wajib diisi.' });
        await dbRun(`
            INSERT INTO produk_kemasan_mapping (barang_id, kemasan_id, qty_per_unit)
            VALUES (?, ?, ?)
            ON CONFLICT(barang_id, kemasan_id) DO UPDATE SET qty_per_unit = excluded.qty_per_unit
        `, [p.barang_id, p.kemasan_id, p.qty_per_unit]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.delete('/api/produk-kemasan-mapping/:id', async (req, res) => {
    try {
        await dbRun('DELETE FROM produk_kemasan_mapping WHERE id = ?', [toNumber(req.params.id)]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Kemasan Log
app.get('/api/kemasan/log', async (req, res) => {
    try {
        const rows = await dbAll(`
            SELECT kl.*, k.nama as kemasan_nama, k.satuan
            FROM kemasan_log kl
            JOIN kemasan k ON k.id = kl.kemasan_id
            ORDER BY kl.tanggal DESC, kl.id DESC
            LIMIT 200
        `);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Users Management
app.get('/api/users', async (req, res) => {
    try {
        const rows = await dbAll('SELECT id, username, role, created_at FROM users ORDER BY id');
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.post('/api/users', async (req, res) => {
    try {
        const p = {
            id: req.body?.id ? toNumber(req.body.id) : null,
            username: String(req.body?.username || '').trim(),
            password: String(req.body?.password || '').trim(),
            role: String(req.body?.role || 'Admin').trim()
        };
        if (!p.username) return res.status(400).json({ success: false, message: 'Username wajib diisi.' });
        if (p.id) {
            if (p.password) {
                await dbRun(`UPDATE users SET username=?, password=?, role=? WHERE id=?`, [p.username, p.password, p.role, p.id]);
            } else {
                await dbRun(`UPDATE users SET username=?, role=? WHERE id=?`, [p.username, p.role, p.id]);
            }
        } else {
            if (!p.password) return res.status(400).json({ success: false, message: 'Password wajib diisi untuk user baru.' });
            await dbRun(`INSERT INTO users (username, password, role) VALUES (?, ?, ?)`, [p.username, p.password, p.role]);
        }
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Stock Log - GET (for activity page)
app.get('/api/stock-log', async (req, res) => {
    try {
        const limit = toNumber(req.query?.limit, 100);
        const rows = await dbAll(`
            SELECT sl.*, b.nama as barang_nama, b.satuan
            FROM stock_log sl
            LEFT JOIN barang b ON b.id = sl.barang_id
            ORDER BY sl.id DESC LIMIT ?
        `, [limit]);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Kemasan Log alias (for frontend compatibility)
app.get('/api/kemasan-log', async (req, res) => {
    try {
        const rows = await dbAll(`
            SELECT kl.*, k.nama as kemasan_nama, k.satuan
            FROM kemasan_log kl
            JOIN kemasan k ON k.id = kl.kemasan_id
            ORDER BY kl.tanggal DESC, kl.id DESC
            LIMIT 200
        `);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Catch-all
app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ success: false, message: 'Endpoint tidak ditemukan.' });
    return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

initDatabase()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`\n✅ Smart Factory Server running at http://localhost:${PORT}`);
            console.log(`   Database: ${RUNTIME_DB_PATH}`);
            console.log(`   Login: admin / admin123\n`);
        });
    })
    .catch(err => { console.error('Gagal init server:', err); process.exit(1); });

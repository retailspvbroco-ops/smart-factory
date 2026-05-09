const { dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput } = require('./db');

function shiftDate(txt, n) {
    const d = new Date(`${txt}T00:00:00`);
    d.setDate(d.getDate() + n);
    return formatDateLocal(d);
}

function classifySeverity(delta, expectedStok, orderKemarin) {
    const abs = Math.abs(delta);
    const base = Math.max(expectedStok, 1);
    const pct = abs / base;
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

async function getUsageAverages() {
    const rows = await dbAll(`SELECT barang_id, ROUND(AVG(pengeluaran_kemarin), 2) AS avg_pengeluaran,
        ROUND(AVG(order_kemarin), 2) AS avg_order, ROUND(AVG(produksi_kemarin), 2) AS avg_produksi,
        ROUND(AVG(stok_pagi), 2) AS avg_stok_pagi, COUNT(*) as total_records FROM daily_snapshots GROUP BY barang_id`);
    return rows.reduce((acc, row) => {
        acc[row.barang_id] = { avg_pengeluaran: toNumber(row.avg_pengeluaran), avg_order: toNumber(row.avg_order),
            avg_produksi: toNumber(row.avg_produksi), avg_stok_pagi: toNumber(row.avg_stok_pagi),
            avg_usage: toNumber(row.avg_pengeluaran), total_records: toNumber(row.total_records) };
        return acc;
    }, {});
}

async function getLatestSnapshotMap(beforeDate) {
    const rows = await dbAll(`SELECT ds.* FROM daily_snapshots ds
        INNER JOIN (SELECT barang_id, MAX(tanggal_report) AS max_tanggal FROM daily_snapshots WHERE tanggal_report < ? GROUP BY barang_id)
        latest ON latest.barang_id = ds.barang_id AND latest.max_tanggal = ds.tanggal_report`, [beforeDate]);
    return rows.reduce((acc, row) => { acc[row.barang_id] = row; return acc; }, {});
}

async function getActiveBacklog() {
    const backlogRows = await dbAll(`SELECT barang_id, SUM(sisa_qty) as total_backlog FROM order_backlog WHERE status = 'pending' AND sisa_qty > 0 GROUP BY barang_id`);
    const salesRows = await dbAll(`SELECT barang_id, SUM(qty) as total_sales FROM sales_orders WHERE status = 'pending' GROUP BY barang_id`);
    const result = {};
    for (const row of backlogRows) result[row.barang_id] = toNumber(row.total_backlog);
    for (const row of salesRows) result[row.barang_id] = (result[row.barang_id] || 0) + toNumber(row.total_sales);
    return result;
}

function buildCalculatedRow(barang, snapshot, previousSnapshot, usageInfo, backlogMap, settings) {
    const hasSnapshot = !!snapshot;
    const stokPagiRaw = snapshot ? toNumber(snapshot.stok_pagi) : 0;
    const stokKeluarKemarin = toNumber(snapshot?.pengeluaran_kemarin);
    const orderBaruKemarin = toNumber(snapshot?.order_kemarin);
    const produksiHariKemarin = toNumber(snapshot?.produksi_kemarin);

    const expectedStokPagi = previousSnapshot
        ? toNumber(previousSnapshot.stok_pagi) + toNumber(snapshot?.produksi_kemarin) - toNumber(snapshot?.pengeluaran_kemarin)
        : 0;

    const stokPagi = hasSnapshot ? stokPagiRaw : Math.max(0, expectedStokPagi);
    const selisih = hasSnapshot ? stokPagi - expectedStokPagi : 0;
    const severity = hasSnapshot ? classifySeverity(selisih, expectedStokPagi, orderBaruKemarin) : null;
    const anomali_stok = hasSnapshot ? !!severity : false;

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
    const estimasiHari = rencanaProduksi > 0 ? rencanaProduksi / kapasitasHarian : 0;
    const estimasiHabis = bufferRaw <= 0 ? 'Hari ini' : `${Math.max(1, Math.round(bufferRaw))} hari lagi`;
    const state = statusFromBuffer(bufferRaw, toNumber(barang.min_buffer_days, 3));

    return {
        barang_id: barang.id, kode_barang: barang.kode_barang, nama: barang.nama, jenis: barang.jenis, satuan: barang.satuan,
        tanggal_transaksi: snapshot?.tanggal_report || null,
        tanggal_sumber: snapshot?.tanggal_sumber || shiftDate(snapshot?.tanggal_report || formatDateLocal(new Date()), -1),
        stok_pagi: stokPagi, expected_stok_pagi: expectedStokPagi, selisih, severity, anomali_stok,
        pengeluaran_kemarin: stokKeluarKemarin, produksi_kemarin: produksiHariKemarin,
        order_kemarin: orderBaruKemarin, stok_berjalan: stokBerjalan, stock: stokBerjalan,
        backlog_aktif: backlog, backlog, usage, buffer,
        avg_pengeluaran: avgPengeluaran, avg_order: avgOrder,
        rencana_produksi: rencanaProduksi, rencana_stok_akhir: rencanaStokAkhir,
        status: state.status, color: state.color, recommendation: rencanaProduksi,
        estimasi_hari: Number(estimasiHari.toFixed(1)), estimasi_habis: estimasiHabis,
        lead_time: toNumber(barang.lead_time), min_buffer_days: toNumber(barang.min_buffer_days, 3),
        kapasitas_harian: kapasitasHarian, kapasitas_gudang: toNumber(settings.kapasitas_gudang_global, 60000),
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
        ...r, followup_status: followupMap[r.barang_id]?.status || 'open',
        followup_pic: followupMap[r.barang_id]?.pic || '',
        followup_catatan: followupMap[r.barang_id]?.catatan || ''
    }));
    const timeline = await dbAll(`SELECT sl.id, sl.tanggal, sl.tipe, sl.qty, sl.keterangan, b.nama, b.kode_barang
        FROM stock_log sl INNER JOIN barang b ON b.id = sl.barang_id WHERE sl.tanggal = ? ${barangId ? 'AND sl.barang_id = ?' : ''}
        ORDER BY sl.id DESC LIMIT 50`, barangId ? [tanggal, barangId] : [tanggal]);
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
    return { tanggal, settings, data: rows, anomalies, timeline, kpi };
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        const tanggal = toDateInput(req.query?.tanggal);
        const barangId = req.query?.barang_id ? toNumber(req.query.barang_id) : null;
        const report = await getReportData(tanggal, barangId);
        res.json({ success: true, ...report });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
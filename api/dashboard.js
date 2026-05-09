const { dbAll, dbGet, dbRun, toNumber } = require('./db');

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
            avg_produksi: toNumber(row.avg_produksi), avg_stok_pagi: toNumber(row.avg_stok_pagi), total_records: toNumber(row.total_records) };
        return acc;
    }, {});
}

async function getActiveBacklog() {
    const backlogRows = await dbAll(`SELECT barang_id, SUM(sisa_qty) as total FROM order_backlog WHERE status = 'pending' AND sisa_qty > 0 GROUP BY barang_id`);
    const salesRows = await dbAll(`SELECT barang_id, SUM(qty) as total FROM sales_orders WHERE status = 'pending' GROUP BY barang_id`);
    const result = {};
    for (const row of backlogRows) result[row.barang_id] = toNumber(row.total);
    for (const row of salesRows) result[row.barang_id] = (result[row.barang_id] || 0) + toNumber(row.total);
    return result;
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        const settings = await getSettingsMap();
        const usageMap = await getUsageAverages();
        const backlogMap = await getActiveBacklog();

        const barangRows = await dbAll(`SELECT * FROM barang ORDER BY nama`);
        const kapasitasGudang = toNumber(settings.kapasitas_gudang_global, 60000);

        let totalStokMortar = 0;
        const data = [];

        for (const barang of barangRows) {
            const latestSnapshot = await dbGet(`SELECT * FROM daily_snapshots WHERE barang_id = ? ORDER BY tanggal_report DESC LIMIT 1`, [barang.id]);
            const stokPagi = latestSnapshot ? toNumber(latestSnapshot.stok_pagi) : 0;
            const avgPengeluaran = usageMap[barang.id]?.avg_pengeluaran || 0;
            const usage = Math.max(1, Math.round(avgPengeluaran));
            const bufferRaw = stokPagi / Math.max(usage, 1);
            const buffer = Number(bufferRaw.toFixed(1));
            const minimumTarget = usage * Math.max(1, toNumber(barang.min_buffer_days, 3));
            const backlog = Math.max(0, backlogMap[barang.id] || 0);
            const rencanaProduksi = Math.max(0, Math.ceil(minimumTarget - stokPagi + backlog));

            let status = 'AMAN', color = 'emerald';
            if (buffer <= Math.max(1, toNumber(barang.min_buffer_days, 3) * 0.5)) { status = 'BAHAYA'; color = 'rose'; }
            else if (buffer <= toNumber(barang.min_buffer_days, 3)) { status = 'WASPADA'; color = 'amber'; }

            data.push({ ...barang, stok_pagi, buffer, status, color, backlog, recommendation: rencanaProduksi, usage });

            if (barang.jenis === 'Mortar') totalStokMortar += stokPagi;
        }

        res.json({ success: true, data, total_stok_mortar: totalStokMortar, kapasitas_gudang_global: kapasitasGudang });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
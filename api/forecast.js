const { dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput } = require('./db');

function shiftDate(txt, n) {
    const d = new Date(`${txt}T00:00:00`);
    d.setDate(d.getDate() + n);
    return formatDateLocal(d);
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
        const barangId = toNumber(req.query?.barang_id || req.params?.id);
        const settings = await getSettingsMap();
        const usageMap = await getUsageAverages();
        const latestSnapshot = await dbGet(`SELECT * FROM daily_snapshots WHERE barang_id = ? ORDER BY tanggal_report DESC LIMIT 1`, [barangId]);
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
                hari, stok_awal: Math.round(currentStock * 100) / 100,
                masuk: Math.round(masuk * 100) / 100, keluar: Math.round(keluar * 100) / 100,
                stok_akhir: Math.round(stokAkhir * 100) / 100, is_defisit: stokAkhir < 0
            });
            currentStock = stokAkhir;
        }

        res.json({
            success: true, data: forecast,
            summary: { avg_produksi: avgProduksi, avg_pengeluaran: avgPengeluaran, avg_order: avgOrder,
                avg_stok_pagi: info.avg_stok_pagi || 0, total_records: info.total_records || 0,
                latest_stock: latestStock, backlog, target_stock: targetStock }
        });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
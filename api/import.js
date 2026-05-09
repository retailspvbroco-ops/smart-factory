const { dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput } = require('./db');

function shiftDate(txt, n) {
    const d = new Date(`${txt}T00:00:00`);
    d.setDate(d.getDate() + n);
    return formatDateLocal(d);
}

async function upsertDailySnapshot(payload) {
    await dbRun(`INSERT INTO daily_snapshots (barang_id, tanggal_report, tanggal_sumber, stok_pagi,
        pengeluaran_kemarin, kiriman_kemarin, penjualan_kemarin, order_kemarin, produksi_kemarin, catatan)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(barang_id, tanggal_report) DO UPDATE SET
            tanggal_sumber=excluded.tanggal_sumber, stok_pagi=excluded.stok_pagi,
            pengeluaran_kemarin=excluded.pengeluaran_kemarin, kiriman_kemarin=excluded.kiriman_kemarin,
            penjualan_kemarin=excluded.penjualan_kemarin, order_kemarin=excluded.order_kemarin,
            produksi_kemarin=excluded.produksi_kemarin, catatan=excluded.catatan,
            imported_at=CURRENT_TIMESTAMP`,
        [payload.barang_id, payload.tanggal_report, payload.tanggal_sumber, payload.stok_pagi,
            payload.pengeluaran_kemarin, payload.kiriman_kemarin, payload.penjualan_kemarin,
            payload.order_kemarin, payload.produksi_kemarin, payload.catatan]);
}

async function addOrdersToBacklog(barangId, orderQty, tanggalOrder, tanggalSumber) {
    if (!barangId || orderQty <= 0) return;
    await dbRun(`INSERT INTO order_backlog (barang_id, qty, tanggal_order, tanggal_sumber, sisa_qty, status)
        VALUES (?, ?, ?, ?, ?, 'pending')`,
        [barangId, orderQty, tanggalOrder, tanggalSumber || tanggalOrder, orderQty]);
}

async function reduceBacklogFromPengeluaran(barangId, pengeluaranQty) {
    if (!barangId || pengeluaranQty <= 0) return;
    let remaining = pengeluaranQty;
    const pendingOrders = await dbAll(`SELECT id, sisa_qty FROM order_backlog
        WHERE barang_id = ? AND status = 'pending' AND sisa_qty > 0 ORDER BY tanggal_order ASC`, [barangId]);
    for (const order of pendingOrders) {
        if (remaining <= 0) break;
        const reduce = Math.min(remaining, order.sisa_qty);
        await dbRun(`UPDATE order_backlog SET sisa_qty = sisa_qty - ?,
            status = CASE WHEN sisa_qty - ? <= 0 THEN 'fulfilled' ELSE status END WHERE id = ?`,
            [reduce, reduce, order.id]);
        remaining -= reduce;
    }
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        if (!req.body || !req.body.data) {
            return res.status(400).json({ success: false, message: 'Data array diperlukan.' });
        }

        const items = Array.isArray(req.body.data) ? req.body.data : [req.body.data];
        let processed = 0;

        for (const item of items) {
            if (!item.barang_id || !item.tanggal_report) continue;

            const payload = {
                barang_id: toNumber(item.barang_id),
                tanggal_report: toDateInput(item.tanggal_report),
                tanggal_sumber: item.tanggal_sumber ? toDateInput(item.tanggal_sumber) : shiftDate(toDateInput(item.tanggal_report), -1),
                stok_pagi: toNumber(item.stok_pagi),
                pengeluaran_kemarin: toNumber(item.pengeluaran_kemarin),
                kiriman_kemarin: toNumber(item.kiriman_kemarin),
                penjualan_kemarin: toNumber(item.penjualan_kemarin),
                order_kemarin: toNumber(item.order_kemarin),
                produksi_kemarin: toNumber(item.produksi_kemarin),
                catatan: String(item.catatan || '').trim()
            };

            await upsertDailySnapshot(payload);

            if (payload.order_kemarin > 0) {
                await addOrdersToBacklog(payload.barang_id, payload.order_kemarin, payload.tanggal_report, payload.tanggal_sumber);
            }
            if (payload.pengeluaran_kemarin > 0) {
                await reduceBacklogFromPengeluaran(payload.barang_id, payload.pengeluaran_kemarin);
            }
            processed++;
        }

        res.json({ success: true, message: `Import selesai. ${processed} baris berhasil diproses.` });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
const { dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput } = require('./db');

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        if (req.method === 'POST') {
            const p = {
                barang_id: toNumber(req.body?.barang_id),
                tipe: String(req.body?.tipe || 'IN').trim(),
                qty: toNumber(req.body?.qty),
                keterangan: String(req.body?.keterangan || '').trim(),
                tanggal: toDateInput(req.body?.tanggal)
            };
            if (!p.barang_id || !p.qty) return res.status(400).json({ success: false, message: 'Barang dan qty wajib diisi.' });

            await dbRun(`INSERT INTO stock_log (barang_id, tipe, qty, tanggal, keterangan) VALUES (?, ?, ?, ?, ?)`,
                [p.barang_id, p.tipe, p.qty, p.tanggal, p.keterangan]);

            return res.json({ success: true });
        }

        const limit = toNumber(req.query?.limit, 100);
        const rows = await dbAll(`SELECT sl.*, b.nama as barang_nama, b.satuan FROM stock_log sl JOIN barang b ON b.id = sl.barang_id ORDER BY sl.id DESC LIMIT ?`, [limit]);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
const { dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput } = require('./db');

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        if (req.method === 'POST') {
            const p = {
                kemasan_id: toNumber(req.body?.kemasan_id),
                qty: toNumber(req.body?.qty),
                tipe: String(req.body?.tipe || 'IN').trim(),
                keterangan: String(req.body?.keterangan || '').trim(),
                tanggal: toDateInput(req.body?.tanggal)
            };
            if (!p.kemasan_id || !p.qty) return res.status(400).json({ success: false, message: 'Kemasan dan qty wajib diisi.' });

            await dbRun(`UPDATE kemasan_stock SET qty = qty ${p.tipe === 'IN' ? '+' : '-'} ?, updated_at = CURRENT_TIMESTAMP WHERE kemasan_id = ?`,
                [p.qty, p.kemasan_id]);
            await dbRun(`INSERT INTO kemasan_log (kemasan_id, tipe, qty, tanggal, keterangan) VALUES (?, ?, ?, ?, ?)`,
                [p.kemasan_id, p.tipe, p.qty, p.tanggal, p.keterangan]);

            return res.json({ success: true });
        }

        const rows = await dbAll(`SELECT kl.*, k.nama as kemasan_nama FROM kemasan_log kl JOIN kemasan k ON k.id = kl.kemasan_id ORDER BY kl.id DESC LIMIT 100`);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
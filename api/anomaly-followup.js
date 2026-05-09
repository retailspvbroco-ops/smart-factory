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
                tanggal_report: toDateInput(req.body?.tanggal_report),
                status: String(req.body?.status || 'open').trim(),
                pic: String(req.body?.pic || '').trim(),
                catatan: String(req.body?.catatan || '').trim()
            };
            if (!p.barang_id) return res.status(400).json({ success: false, message: 'Barang_id wajib diisi.' });

            await dbRun(`INSERT INTO anomaly_followups (barang_id, tanggal_report, status, pic, catatan)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(barang_id, tanggal_report) DO UPDATE SET
                    status=excluded.status, pic=excluded.pic, catatan=excluded.catatan, updated_at=CURRENT_TIMESTAMP`,
                [p.barang_id, p.tanggal_report, p.status, p.pic, p.catatan]);

            return res.json({ success: true });
        }

        const tanggal = toDateInput(req.query?.tanggal);
        const rows = await dbAll(`SELECT af.*, b.nama as barang_nama, b.kode_barang FROM anomaly_followups af JOIN barang b ON b.id = af.barang_id WHERE af.tanggal_report = ? ORDER BY af.updated_at DESC`, [tanggal]);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
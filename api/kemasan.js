const { dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput } = require('./db');

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        if (req.method === 'GET') {
            const rows = await dbAll(`SELECT k.*, ks.qty as stok from kemasan k LEFT JOIN kemasan_stock ks ON ks.kemasan_id = k.id WHERE k.aktif = 1 ORDER BY k.nama`);
            return res.json({ success: true, data: rows });
        }

        if (req.method === 'POST') {
            const p = {
                id: req.body?.id ? toNumber(req.body.id) : null,
                nama: String(req.body?.nama || '').trim(),
                satuan: String(req.body?.satuan || 'pcs').trim(),
                min_stock: toNumber(req.body?.min_stock, 1000),
                supplier: String(req.body?.supplier || '').trim()
            };
            if (!p.nama) return res.status(400).json({ success: false, message: 'Nama kemasan wajib diisi.' });

            if (p.id) {
                await dbRun(`UPDATE kemasan SET nama=?, satuan=?, min_stock=?, supplier=? WHERE id=?`,
                    [p.nama, p.satuan, p.min_stock, p.supplier, p.id]);
            } else {
                const result = await dbRun(`INSERT INTO kemasan (nama, satuan, min_stock, supplier) VALUES (?, ?, ?, ?)`,
                    [p.nama, p.satuan, p.min_stock, p.supplier]);
                await dbRun(`INSERT INTO kemasan_stock (kemasan_id, qty) VALUES (?, 0)`, [result.id]);
            }
            return res.json({ success: true });
        }

        if (req.method === 'DELETE') {
            const id = toNumber(req.query?.id);
            if (!id) return res.status(400).json({ success: false, message: 'ID diperlukan.' });
            await dbRun('UPDATE kemasan SET aktif = 0 WHERE id = ?', [id]);
            return res.json({ success: true });
        }

        res.status(405).json({ success: false, message: 'Method tidak diizinkan.' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
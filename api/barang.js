const { dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput } = require('./db');

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        if (req.method === 'GET') {
            const rows = await dbAll('SELECT * FROM barang ORDER BY nama');
            return res.json({ success: true, data: rows });
        }

        if (req.method === 'POST') {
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
                await dbRun(`UPDATE barang SET kode_barang=?,nama=?,jenis=?,satuan=?,lead_time=?,min_buffer_days=?,kapasitas_harian=?,kapasitas_gudang=? WHERE id=?`,
                    [p.kode_barang, p.nama, p.jenis, p.satuan, p.lead_time, p.min_buffer_days, p.kapasitas_harian, p.kapasitas_gudang, p.id]);
            } else {
                await dbRun(`INSERT INTO barang (kode_barang,nama,jenis,satuan,lead_time,min_buffer_days,kapasitas_harian,kapasitas_gudang) VALUES (?,?,?,?,?,?,?,?)`,
                    [p.kode_barang, p.nama, p.jenis, p.satuan, p.lead_time, p.min_buffer_days, p.kapasitas_harian, p.kapasitas_gudang]);
            }
            return res.json({ success: true });
        }

        if (req.method === 'DELETE') {
            const id = toNumber(req.query?.id);
            if (!id) return res.status(400).json({ success: false, message: 'ID diperlukan.' });
            await dbRun('DELETE FROM barang WHERE id = ?', [id]);
            return res.json({ success: true });
        }

        res.status(405).json({ success: false, message: 'Method tidak diizinkan.' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
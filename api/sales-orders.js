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
                qty: toNumber(req.body?.qty),
                no_do: String(req.body?.no_do || '').trim(),
                customer: String(req.body?.customer || '').trim(),
                keterangan: String(req.body?.keterangan || '').trim(),
                tanggal_order: toDateInput(req.body?.tanggal_order),
                tanggal_input: toDateInput(req.body?.tanggal_input || new Date())
            };
            if (!p.barang_id || !p.qty) return res.status(400).json({ success: false, message: 'Barang dan qty wajib diisi.' });

            await dbRun(`INSERT INTO sales_orders (barang_id, qty, tanggal_order, tanggal_input, no_do, customer, status, keterangan)
                VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
                [p.barang_id, p.qty, p.tanggal_order, p.tanggal_input, p.no_do, p.customer, p.keterangan]);

            return res.json({ success: true });
        }

        const rows = await dbAll(`SELECT so.*, b.nama as barang_nama, b.satuan FROM sales_orders so JOIN barang b ON b.id = so.barang_id ORDER BY so.id DESC`);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
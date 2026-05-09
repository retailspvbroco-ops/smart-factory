const { dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput } = require('./db');

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        if (req.method === 'POST') {
            const p = {
                barang_id: toNumber(req.body?.barang_id),
                tanggal: toDateInput(req.body?.tanggal),
                task_key: String(req.body?.task_key || '').trim(),
                title: String(req.body?.title || '').trim(),
                is_done: req.body?.is_done ? 1 : 0,
                note: String(req.body?.note || '').trim()
            };
            if (!p.tanggal || !p.task_key) return res.status(400).json({ success: false, message: 'Tanggal dan task_key wajib diisi.' });

            await dbRun(`INSERT INTO admin_tasks (tanggal, task_key, title, is_done, note)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(tanggal, task_key) DO UPDATE SET
                    title=excluded.title, is_done=excluded.is_done, note=excluded.note, updated_at=CURRENT_TIMESTAMP`,
                [p.tanggal, p.task_key, p.title, p.is_done, p.note]);

            return res.json({ success: true });
        }

        const tanggal = toDateInput(req.query?.tanggal);
        const defaults = [
            ['import_laporan', 'Import laporan stok pagi + aktivitas kemarin'],
            ['validasi_anomali', 'Validasi anomali stok dan isi tindak lanjut'],
            ['cek_order_backlog', 'Cek order/backlog dan prioritas kiriman'],
            ['publish_report', 'Kirim report manajemen ke pimpinan']
        ];
        for (const [taskKey, title] of defaults) {
            await dbRun(`INSERT INTO admin_tasks (tanggal, task_key, title, is_done, note) VALUES (?, ?, ?, 0, NULL) ON CONFLICT(tanggal, task_key) DO NOTHING`,
                [tanggal, taskKey, title]);
        }

        const rows = await dbAll(`SELECT * FROM admin_tasks WHERE tanggal = ? ORDER BY id`, [tanggal]);
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
const { dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput } = require('./db');

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        if (req.method === 'POST') {
            const p = {
                id: req.body?.id ? toNumber(req.body.id) : null,
                username: String(req.body?.username || '').trim(),
                password: String(req.body?.password || '').trim(),
                role: String(req.body?.role || 'Admin').trim()
            };
            if (!p.username) return res.status(400).json({ success: false, message: 'Username wajib diisi.' });

            if (p.id) {
                const pw = p.password ? `, password='${p.password}'` : '';
                await dbRun(`UPDATE users SET username=?, role=?${pw} WHERE id=?`, [p.username, p.role, p.id]);
            } else {
                if (!p.password) return res.status(400).json({ success: false, message: 'Password wajib diisi untuk user baru.' });
                await dbRun(`INSERT INTO users (username, password, role) VALUES (?, ?, ?)`, [p.username, p.password, p.role]);
            }
            return res.json({ success: true });
        }

        const rows = await dbAll('SELECT id, username, role, created_at FROM users ORDER BY id');
        res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
const { dbAll, dbGet, dbRun, toNumber, formatDateLocal, toDateInput } = require('./db');

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        const { username, password } = req.body || {};
        const user = await dbGet('SELECT id, username, role FROM users WHERE username = ? AND password = ?', [username, password]);
        if (!user) return res.status(401).json({ success: false, message: 'Username atau password salah.' });
        res.json({ success: true, token: `local-token-${user.id}`, user });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};
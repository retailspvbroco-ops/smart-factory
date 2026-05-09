# Smart Factory OS

Sistem manajemen pabrik mortar dan bata ringan AAC berbasis cloud dengan real-time monitoring, forecasting, dan analytics.

## Fitur Utama

- **Dashboard**: Monitoring stok real-time, visualisasi tren 7 hari, KPI produksi
- **Master Barang**: Kelola produk (kode, nama, jenis, satuan, buffer days)
- **Laporan Harian**: Import Excel harian, anomaly detection, follow-up system
- **Simulasi Forecast**: Proyeksi stok 14 hari dengan recommendation produksi
- **Sales Orders**: Kelola pesanan customer dan tracking DO
- **Packaging**: Manajemen stok sak, label, dan material packaging
- **Activity Log**: Riwayat transaksi dan aktivitas sistem
- **User Management**: Multi-role access (Admin, Manager, Operator)

## Tech Stack

- **Frontend**: HTML5, Tailwind CSS, Chart.js, Lucide Icons
- **Backend**: Node.js, Express.js
- **Database**: SQLite (local) / Supabase PostgreSQL (cloud)
- **Deployment**: Vercel (frontend + serverless API)
- **Cloud DB**: Supabase (optional)

## Deployment ke Vercel

### Prerequisites
1. GitHub account
2. Vercel account (sign up with GitHub)

### Steps

1. **Push ke GitHub**
```bash
cd "C:\smart factory"
git init
git add .
git commit -m "Initial Smart Factory OS"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/smart-factory.git
git push -u origin main
```

2. **Deploy di Vercel**
- Buka https://vercel.com
- Klik "Import Project"
- Pilih repository `smart-factory`
- Framework: "Other"
- Build Command: biarkan kosong
- Output Directory: "."
- Klik "Deploy"

3. **Environment Variables (Optional)**
Jika pakai Supabase, tambah di Vercel dashboard:
- `SUPABASE_URL`: your-supabase-project-url
- `SUPABASE_KEY`: your-anon-key
- `ANTHROPIC_API_KEY`: (optional, untuk AI report)

## Local Development

```bash
cd "C:\smart factory"
npm install
npm start
```
Buka http://localhost:3002

Default login: `admin` / `admin123`

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/login` | Login user |
| GET | `/api/barang` | List semua produk |
| POST | `/api/barang` | Tambah/update produk |
| GET | `/api/dashboard` | Data dashboard |
| GET | `/api/report` | Laporan harian |
| POST | `/api/import` | Import data harian |
| GET | `/api/forecast/:id` | Forecast produk |
| GET/POST | `/api/sales-orders` | Sales orders |
| GET/POST | `/api/kemasan` | Packaging management |
| GET/POST | `/api/users` | User management |
| GET/POST | `/api/stock-log` | Activity log |
| GET | `/api/settings` | Settings |

## Folder Structure

```
smart-factory/
├── api/                    # Vercel serverless functions
│   ├── db.js              # Database helper
│   ├── login.js
│   ├── barang.js
│   ├── dashboard.js
│   ├── report.js
│   ├── import.js
│   ├── forecast.js
│   ├── settings.js
│   ├── sales-orders.js
│   ├── kemasan.js
│   ├── kemasan-log.js
│   ├── users.js
│   ├── stock-log.js
│   ├── anomaly-followup.js
│   └── admin-tasks.js
├── public/                # Static files
├── vercel.json           # Vercel config
├── server.js             # Express (for local dev)
├── package.json
├── supabase_schema.sql   # Cloud DB schema
└── README.md
```

## Integrasi Supabase (Optional)

1. Buat project di https://supabase.com
2. Run `supabase_schema.sql` di SQL Editor
3. Update API credentials di Vercel env variables

## Catatan Deployment

- Database SQLite tidak persist di Vercel (serverless). Gunakan Supabase untuk production.
- Untuk development lokal, database SQLite sudah berjalan normal.
- Jika butuh persistent DB, bisa migrate ke Supabase atau Turso.

## License

MIT
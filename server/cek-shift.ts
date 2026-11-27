import { pool } from './src/core/db';

async function main() {
  const sql = `
    SELECT e.nik, e.nama, s.nama AS shift, s.jam_mulai, s.jam_selesai,
           l.nama AS lokasi, l.lat, l.lng, l.radius_m, a.check_in_at
    FROM rosters r
    JOIN employees e ON e.id = r.employee_id
    JOIN shifts s ON s.id = r.shift_id
    JOIN locations l ON l.id = r.location_id
    LEFT JOIN attendance a ON a.roster_id = r.id
    CROSS JOIN (SELECT UTC_TIMESTAMP() + INTERVAL 7 HOUR AS n) t
    WHERE r.shift_date >= DATE(t.n) - INTERVAL 1 DAY
      AND r.shift_date <= DATE(t.n)
      AND TIMESTAMP(r.shift_date, s.jam_mulai) <= t.n
      AND TIMESTAMP(r.shift_date + INTERVAL s.lintas_hari DAY, s.jam_selesai) > t.n
    ORDER BY a.check_in_at IS NOT NULL, e.nik`;
  const [rows] = await pool.query(sql);
  console.table(rows);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
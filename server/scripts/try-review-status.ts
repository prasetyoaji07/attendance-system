/**
 * Bukti status tinjauan HRD langsung dari TiDB. HANYA MEMBACA (tidak mengubah apa pun).
 * Jalankan dari folder server:
 *   npx tsx scripts/try-review-status.ts
 *   npx tsx scripts/try-review-status.ts --ids=481085,451085     (ganti daftar id absen)
 * Mencetak: review_status, reviewed_by, reviewed_at, risk_flags per absen, lalu 5 baris audit log
 * ATTENDANCE_REVIEW terbaru. Tidak membaca server/.env langsung (koneksi lewat core/db, seperti skrip lain).
 */
import type { RowDataPacket } from 'mysql2';
import { pool } from '../src/core/db';

const DEFAULT_IDS = [481085, 451085, 421085, 421086];

function parseIds(): number[] {
  const hit = process.argv.find((a) => a.startsWith('--ids='));
  if (!hit) return DEFAULT_IDS;
  const ids = hit
    .slice('--ids='.length)
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  return ids.length > 0 ? ids : DEFAULT_IDS;
}

const show = (v: unknown): string => {
  if (v === null || v === undefined) return '(NULL)';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

async function main() {
  const ids = parseIds();

  console.log(`== Status tinjauan absen (id ${ids.join(', ')}) ==`);
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT a.id AS id, e.nik AS nik, a.check_in_method AS inM, a.check_out_method AS outM,
            a.review_status AS rs, a.reviewed_by AS rb, a.reviewed_at AS ra, a.risk_flags AS flags
       FROM attendance a
       JOIN rosters r ON r.id = a.roster_id
       JOIN employees e ON e.id = r.employee_id
      WHERE a.id IN (?)
      ORDER BY a.id`,
    [ids],
  );
  const found = new Set(rows.map((r) => Number(r.id)));
  for (const r of rows) {
    console.log(
      `id ${r.id} | ${r.nik} | masuk ${show(r.inM)} | pulang ${show(r.outM)} | review_status ${show(r.rs)} | ` +
        `reviewed_by ${show(r.rb)} | reviewed_at ${show(r.ra)} | risk_flags ${show(r.flags)}`,
    );
  }
  for (const id of ids) if (!found.has(id)) console.log(`id ${id} | TIDAK DITEMUKAN di tabel attendance`);

  console.log('\n== 5 audit log ATTENDANCE_REVIEW terbaru ==');
  const [logs] = await pool.query<RowDataPacket[]>(
    `SELECT id, user_id AS userId, entity, entity_id AS entityId, before_json AS beforeJson, after_json AS afterJson
       FROM audit_logs
      WHERE action = 'ATTENDANCE_REVIEW'
      ORDER BY id DESC
      LIMIT 5`,
  );
  if (logs.length === 0) console.log('(tidak ada baris)');
  for (const l of logs) {
    console.log(
      `log ${l.id} | user_id ${show(l.userId)} | ${show(l.entity)} ${show(l.entityId)} | ` +
        `sebelum ${show(l.beforeJson)} | sesudah ${show(l.afterJson)}`,
    );
  }
}

main()
  .catch((err) => {
    console.error('Gagal membaca:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

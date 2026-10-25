/**
 * Siapkan data uji untuk layar Tinjauan HRD (/tinjauan): ubah review_status beberapa absen tanpa QR menjadi PENDING.
 * Alasan: undian 10% tidak bisa dipaksa, jadi sekarang antreannya kosong. Semua data adalah simulasi.
 *
 * Jalankan dari folder server (koneksi lewat core/config dan core/db, seperti skrip lain):
 *   npx tsx scripts/try-pending.ts                       LIHAT SAJA: daftar kandidat, tidak mengubah apa pun
 *   npx tsx scripts/try-pending.ts --apply               ubah kandidat jadi PENDING
 *   npx tsx scripts/try-pending.ts --revert=451085,123   kembalikan absen itu dari PENDING ke NOT_REQUIRED
 * Opsi: --limit=2 (jumlah kandidat, 1-10), --emp=SIM0014 (batasi ke satu karyawan)
 *
 * PERHATIAN:
 *  - Ini UPDATE langsung di database (tanpa audit log), hanya untuk uji. Hanya baris check_in_method NO_QR,
 *    review_status NOT_REQUIRED, dan punya foto selfie yang disentuh. Jam absen tidak diubah.
 *  - --revert hanya mengembalikan baris yang masih PENDING. Yang sudah ditinjau HRD tidak disentuh.
 */
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../src/core/db';

const args = process.argv.slice(2);
const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name: string) => args.includes(`--${name}`);

const EMP_NIK = opt('emp');
const rawLimit = Number(opt('limit') ?? '2');
const LIMIT = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 10 ? rawLimit : 2;

interface Candidate extends RowDataPacket {
  id: number;
  nik: string;
  nama: string;
  shiftDate: string;
  checkInAt: Date | null;
  checkOutMethod: string | null;
  selfieCount: number;
}

async function pendingCount(): Promise<number> {
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM attendance WHERE review_status = 'PENDING'`);
  return Number(rows[0]?.n ?? 0);
}

async function modeRevert(raw: string) {
  const ids = raw
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) {
    console.log('Daftar id kosong atau tidak valid. Contoh: --revert=451085,123');
    process.exitCode = 1;
    return;
  }
  const marks = ids.map(() => '?').join(',');
  const [res] = await pool.execute<ResultSetHeader>(
    `UPDATE attendance SET review_status = 'NOT_REQUIRED', reviewed_by = NULL, reviewed_at = NULL
      WHERE id IN (${marks}) AND review_status = 'PENDING'`,
    ids,
  );
  console.log(`UPDATE langsung di DB: ${res.affectedRows} dari ${ids.length} absen dikembalikan ke NOT_REQUIRED.`);
  console.log('(Yang sudah ditinjau HRD, atau bukan PENDING, tidak disentuh.)');
  console.log(`Absen PENDING sekarang: ${await pendingCount()}`);
}

async function main() {
  const revert = opt('revert');
  if (revert !== undefined) return modeRevert(revert);

  const [rows] = await pool.execute<Candidate[]>(
    `SELECT a.id AS id, e.nik AS nik, e.nama AS nama, r.shift_date AS shiftDate,
            a.check_in_at AS checkInAt, a.check_out_method AS checkOutMethod,
            (SELECT COUNT(*) FROM attendance_selfies s WHERE s.attendance_id = a.id) AS selfieCount
       FROM attendance a
       JOIN rosters r ON r.id = a.roster_id
       JOIN employees e ON e.id = r.employee_id
      WHERE a.check_in_method = 'NO_QR'
        AND a.review_status = 'NOT_REQUIRED'
        AND EXISTS (SELECT 1 FROM attendance_selfies s2 WHERE s2.attendance_id = a.id)
      ORDER BY a.check_in_at DESC`,
  );
  const all = EMP_NIK ? rows.filter((c) => c.nik === EMP_NIK) : rows;
  const picked = all.slice(0, LIMIT);

  console.log(`Absen PENDING sekarang: ${await pendingCount()}`);
  console.log(`Kandidat (NO_QR, NOT_REQUIRED, punya selfie)${EMP_NIK ? ` milik ${EMP_NIK}` : ''}: ${all.length}. Dipilih ${picked.length} (maks ${LIMIT}).`);
  for (const c of picked) {
    console.log(
      `  id ${c.id} | ${c.nik} ${c.nama} | shift ${String(c.shiftDate).slice(0, 10)} | masuk ${c.checkInAt ? new Date(c.checkInAt).toISOString() : '-'} | pulang ${c.checkOutMethod ?? 'belum'} | selfie ${c.selfieCount}`,
    );
  }
  if (picked.length === 0) {
    console.log('Tidak ada kandidat. Tidak ada yang diubah.');
    return;
  }

  if (!flag('apply')) {
    console.log('\nMode LIHAT SAJA: belum ada yang diubah. Tambahkan --apply untuk menjadikannya PENDING.');
    return;
  }

  const ids = picked.map((c) => c.id);
  const marks = ids.map(() => '?').join(',');
  const [res] = await pool.execute<ResultSetHeader>(
    `UPDATE attendance SET review_status = 'PENDING', reviewed_by = NULL, reviewed_at = NULL
      WHERE id IN (${marks}) AND review_status = 'NOT_REQUIRED'`,
    ids,
  );
  console.log(`\nUPDATE langsung di DB: ${res.affectedRows} absen sekarang PENDING (id ${ids.join(', ')}).`);
  console.log(`Absen PENDING sekarang: ${await pendingCount()}`);
  console.log(`Buka /tinjauan sebagai HRD. Untuk mengembalikan: npx tsx scripts/try-pending.ts --revert=${ids.join(',')}`);
}

main()
  .catch((e) => {
    console.error('Skrip gagal jalan.', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

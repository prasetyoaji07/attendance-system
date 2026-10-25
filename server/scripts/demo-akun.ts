/**
 * Akun DEMO untuk interview: 5 akun yang bisa absen masuk dan pulang kapan saja. Semua data adalah simulasi.
 * Tidak mengubah aturan absen di server: yang dibuat hanya DATA (divisi, shift, akun, roster).
 *
 * Cara kerja: shift khusus "DEMO 24 Jam" jam mulai 02:00 dan selesai 22:00, toleransi 1440 menit. Jendela absen =
 * [mulai - 2 jam, selesai + 2 jam] = 00:00 sampai 24:00, jadi absen bisa kapan saja dan tidak tercatat telat.
 * Roster dibuat tiap hari. Lima akun: DEMO01 sampai DEMO05.
 *
 * Jalankan dari folder server (koneksi lewat core/db, seperti skrip lain):
 *   npx tsx scripts/demo-akun.ts                       LIHAT SAJA: rencana, tidak mengubah apa pun
 *   npx tsx scripts/demo-akun.ts --apply               buat divisi, shift, akun, dan roster (aman diulang)
 *   npx tsx scripts/demo-akun.ts --reset               LIHAT SAJA: yang akan dihapus (absen, selfie, perangkat akun DEMO)
 *   npx tsx scripts/demo-akun.ts --reset --apply       hapus absen, selfie (termasuk file), dan perangkat akun DEMO
 * Opsi: --password=... (default simulasi123, minimal 8 karakter), --hari=365 (1-730), --lokasi="nama lokasi"
 *
 * PERHATIAN:
 *  - Mengisi database langsung (tanpa lewat API dan tanpa audit log), jadi pemeriksaan jeda istirahat antar shift
 *    tidak berlaku untuk roster akun DEMO.
 *  - Akun TIDAK terhapus sendiri. --reset hanya menghapus absen, selfie, dan perangkat, bukan akunnya.
 *  - Roster habis di akhir rentang --hari. Jalankan --apply lagi untuk memperpanjang (baris yang ada dilewati).
 *  - Pulang sebelum 22:00 tetap diminta alasan, dan batas check-out = 22:00 + 2 jam (00:00). Aturan itu tidak diubah.
 */
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool, withTransaction } from '../src/core/db';
import { hashPassword } from '../src/core/password';
import { selfieStorage } from '../src/modules/attendance/selfie-runtime';

const args = process.argv.slice(2);
const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name: string) => args.includes(`--${name}`);
const APPLY = flag('apply');

const DEPT = 'Demo';
const SHIFT = { nama: 'DEMO 24 Jam', jamMulai: '02:00', jamSelesai: '22:00', toleransiMenit: 1440 };
const ACCOUNTS = Array.from({ length: 5 }, (_, i) => ({ nik: `DEMO0${i + 1}`, nama: `Demo Tester ${i + 1}` }));
const NIKS = ACCOUNTS.map((a) => a.nik);

const PASSWORD = opt('password') ?? 'simulasi123';
const LOKASI = opt('lokasi') ?? 'Pabrik Simulasi - Gedung Produksi';
const rawHari = Number(opt('hari') ?? '365');
const HARI = Number.isInteger(rawHari) && rawHari >= 1 && rawHari <= 730 ? rawHari : 365;
const MUNDUR = 2; // roster mulai 2 hari lalu

const ph = (n: number) => Array.from({ length: n }, () => '?').join(',');
const wibToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
function addDays(iso: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

interface Emp {
  employeeId: number;
  userId: number | null;
  nik: string;
}

async function loadEmployees(): Promise<Emp[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT e.id AS employeeId, u.id AS userId, e.nik AS nik
       FROM employees e LEFT JOIN users u ON u.employee_id = e.id
      WHERE e.nik IN (${ph(NIKS.length)})`,
    NIKS,
  );
  return rows.map((r) => ({
    employeeId: Number(r.employeeId),
    userId: r.userId === null || r.userId === undefined ? null : Number(r.userId),
    nik: String(r.nik),
  }));
}

/* ------------------------------------------------------------------ reset */
async function modeReset() {
  const emps = (await loadEmployees()).filter((e) => e.userId !== null);
  if (emps.length === 0) {
    console.log('Belum ada akun DEMO. Tidak ada yang dihapus.');
    return;
  }
  const empIds = emps.map((e) => e.employeeId);
  const userIds = emps.map((e) => e.userId as number);

  const [selfies] = await pool.execute<RowDataPacket[]>(
    `SELECT s.file_ref AS fileRef
       FROM attendance_selfies s
       JOIN attendance a ON a.id = s.attendance_id
       JOIN rosters r ON r.id = a.roster_id
      WHERE r.employee_id IN (${ph(empIds.length)})`,
    empIds,
  );
  const [att] = await pool.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS n FROM attendance a JOIN rosters r ON r.id = a.roster_id WHERE r.employee_id IN (${ph(empIds.length)})`,
    empIds,
  );
  const [dev] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM devices WHERE user_id IN (${ph(userIds.length)})`, userIds);
  const nAtt = Number(att[0]?.n ?? 0);
  const nDev = Number(dev[0]?.n ?? 0);

  console.log(`Akun DEMO ditemukan: ${emps.map((e) => e.nik).join(', ')}`);
  console.log(`Yang akan dihapus: ${nAtt} absen, ${selfies.length} selfie (baris + file), ${nDev} perangkat. Akun dan roster TIDAK dihapus.`);
  if (!APPLY) {
    console.log('\nMode LIHAT SAJA: belum ada yang dihapus. Tambahkan --apply untuk menghapus.');
    return;
  }

  await pool.execute(
    `DELETE s FROM attendance_selfies s
       JOIN attendance a ON a.id = s.attendance_id
       JOIN rosters r ON r.id = a.roster_id
      WHERE r.employee_id IN (${ph(empIds.length)})`,
    empIds,
  );
  await pool.execute(`DELETE a FROM attendance a JOIN rosters r ON r.id = a.roster_id WHERE r.employee_id IN (${ph(empIds.length)})`, empIds);
  await pool.execute(`DELETE FROM devices WHERE user_id IN (${ph(userIds.length)})`, userIds);
  let fileGone = 0;
  for (const s of selfies) {
    await selfieStorage.remove(String(s.fileRef)).then(
      () => {
        fileGone++;
      },
      () => undefined,
    );
  }
  console.log(`\nDihapus langsung di DB: ${nAtt} absen, ${selfies.length} baris selfie, ${nDev} perangkat. File selfie terhapus: ${fileGone} dari ${selfies.length}.`);
  console.log('Perangkat apa pun yang login berikutnya akan langsung active (perangkat pertama akun).');
}

/* ------------------------------------------------------------------ rencana / apply */
async function modePlan() {
  if (PASSWORD.length < 8) {
    console.error('Password minimal 8 karakter.');
    process.exitCode = 1;
    return;
  }
  const today = wibToday();
  const from = addDays(today, -MUNDUR);
  const to = addDays(today, HARI);

  const [locRows] = await pool.execute<RowDataPacket[]>(`SELECT id, nama, lat, lng, radius_m AS radiusM FROM locations WHERE nama = ?`, [LOKASI]);
  const loc = locRows[0];
  if (!loc) {
    const [all] = await pool.execute<RowDataPacket[]>('SELECT nama FROM locations ORDER BY nama');
    console.error(`Lokasi "${LOKASI}" tidak ada di database. Lokasi yang ada: ${all.map((r) => String(r.nama)).join(' | ')}`);
    console.error('Pakai --lokasi="nama lokasi" dengan nama persis.');
    process.exitCode = 1;
    return;
  }
  const locationId = Number(loc.id);

  const [shiftRows] = await pool.execute<RowDataPacket[]>('SELECT id FROM shifts WHERE nama = ? LIMIT 1', [SHIFT.nama]);
  const [deptRows] = await pool.execute<RowDataPacket[]>('SELECT id FROM departments WHERE nama = ? LIMIT 1', [DEPT]);
  const emps = await loadEmployees();
  const byNik = new Map(emps.map((e) => [e.nik, e]));

  console.log(`Lokasi: ${String(loc.nama)} (lat ${Number(loc.lat)}, lng ${Number(loc.lng)}, radius ${Number(loc.radiusM)} m)`);
  console.log(`Divisi "${DEPT}": ${deptRows[0] ? 'sudah ada' : 'akan dibuat'}`);
  console.log(`Shift "${SHIFT.nama}" ${SHIFT.jamMulai}-${SHIFT.jamSelesai}, toleransi ${SHIFT.toleransiMenit} menit: ${shiftRows[0] ? 'sudah ada' : 'akan dibuat'}`);
  for (const a of ACCOUNTS) {
    const e = byNik.get(a.nik);
    const state = !e ? 'akan dibuat' : e.userId === null ? 'NIK ada tetapi BUKAN akun login: dilewati' : 'sudah ada';
    console.log(`  ${a.nik} ${a.nama}: ${state}`);
  }
  console.log(`Roster: ${from} sampai ${to} (${MUNDUR + HARI + 1} hari per akun), baris yang sudah ada dilewati.`);

  if (!APPLY) {
    console.log('\nMode LIHAT SAJA: belum ada yang diubah. Tambahkan --apply untuk menjalankannya.');
    return;
  }

  /* 1) divisi dan shift */
  await pool.execute('INSERT IGNORE INTO departments (nama) VALUES (?)', [DEPT]);
  const [d2] = await pool.execute<RowDataPacket[]>('SELECT id FROM departments WHERE nama = ? LIMIT 1', [DEPT]);
  const departmentId = Number(d2[0]?.id);
  if (!departmentId) throw new Error('Divisi Demo gagal dibuat');

  let shiftId = Number(shiftRows[0]?.id ?? 0);
  if (!shiftId) {
    const [ins] = await pool.execute<ResultSetHeader>(
      'INSERT INTO shifts (nama, jam_mulai, jam_selesai, lintas_hari, toleransi_menit) VALUES (?, ?, ?, ?, ?)',
      [SHIFT.nama, SHIFT.jamMulai, SHIFT.jamSelesai, 0, SHIFT.toleransiMenit],
    );
    shiftId = Number(ins.insertId);
  }

  /* 2) akun (karyawan + user dalam satu transaksi, sama seperti create-user.ts) */
  const passwordHash = await hashPassword(PASSWORD);
  let created = 0;
  for (const a of ACCOUNTS) {
    if (byNik.has(a.nik)) continue;
    await withTransaction(async (conn) => {
      const [emp] = await conn.execute(
        'INSERT INTO employees (nik, nama, department_id, tanggal_masuk) VALUES (?, ?, ?, CURDATE())',
        [a.nik, a.nama, departmentId],
      );
      const employeeId = (emp as { insertId: number }).insertId;
      await conn.execute('INSERT INTO users (employee_id, password_hash, role) VALUES (?, ?, ?)', [employeeId, passwordHash, 'EMPLOYEE']);
    });
    created++;
  }
  console.log(`\nAkun baru dibuat: ${created}`);

  /* 3) roster */
  const now = (await loadEmployees()).filter((e) => e.userId !== null);
  const empIds = now.map((e) => e.employeeId);
  const [have] = await pool.execute<RowDataPacket[]>(
    `SELECT employee_id AS employeeId, DATE_FORMAT(shift_date, '%Y-%m-%d') AS shiftDate
       FROM rosters WHERE employee_id IN (${ph(empIds.length)}) AND shift_date BETWEEN ? AND ?`,
    [...empIds, from, to],
  );
  const exists = new Set(have.map((r) => `${r.employeeId}|${r.shiftDate}`));
  const rows: (string | number)[][] = [];
  for (const id of empIds) {
    for (let i = -MUNDUR; i <= HARI; i++) {
      const date = addDays(today, i);
      if (!exists.has(`${id}|${date}`)) rows.push([id, date, shiftId, locationId]);
    }
  }
  for (let i = 0; i < rows.length; i += 300) {
    const chunk = rows.slice(i, i + 300);
    await pool.execute(
      `INSERT INTO rosters (employee_id, shift_date, shift_id, location_id) VALUES ${chunk.map(() => '(?, ?, ?, ?)').join(', ')}`,
      chunk.flat(),
    );
  }
  console.log(`Roster baru ditambahkan: ${rows.length} baris (sampai ${to}).`);

  console.log('\n=== Akun demo (data simulasi) ===');
  for (const a of ACCOUNTS) console.log(`  ${a.nik}  ${a.nama}  password: ${PASSWORD}`);
  console.log(`Jendela absen: 00:00 sampai 24:00 WIB tiap hari, lokasi ${String(loc.nama)}.`);
  console.log(`Di laptop, isi DevTools Sensors dengan lat ${Number(loc.lat)}, lng ${Number(loc.lng)}.`);
  console.log('Ulangi demo hari ini: npx tsx scripts/demo-akun.ts --reset --apply');
}

(flag('reset') ? modeReset() : modePlan())
  .catch((e) => {
    console.error('Skrip gagal jalan.', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

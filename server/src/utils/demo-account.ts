/**
 * Akun demo untuk portfolio (dibuat scripts/demo-akun.ts): NIK DEMO01, DEMO02, dst.
 * Aturan khusus akun demo (perangkat langsung aktif, lokasi tidak diperiksa) hanya berlaku bila
 * DEMO_MODE=true di environment server DAN NIK-nya berpola ini. Akun karyawan biasa tidak terpengaruh.
 */
export const DEMO_NIK_PATTERN = /^DEMO\d+$/i;

export const isDemoNik = (nik: string): boolean => DEMO_NIK_PATTERN.test(nik.trim());

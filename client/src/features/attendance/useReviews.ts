import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface ReviewSelfie {
  id: number;
  jenis: 'IN' | 'OUT';
  /** ISO UTC dari server */
  capturedAt: string;
}

/** Satu absen tanpa QR yang menunggu tinjauan (bentuk dari GET /attendance/reviews). */
export interface ReviewItem {
  attendanceId: number;
  nik: string;
  nama: string;
  /** Tanggal MULAI shift, YYYY-MM-DD */
  shiftDate: string;
  shiftNama: string;
  locationNama: string;
  /** ISO UTC, null bila belum ada */
  checkInAt: string | null;
  checkOutAt: string | null;
  /** 'QR' atau 'NO_QR' */
  checkInMethod: string;
  checkOutMethod: string | null;
  riskFlags: string[];
  /** Kode status absensi (design.md 2.4) */
  status: string;
  lateMinutes: number;
  selfies: ReviewSelfie[];
}

export type ReviewAction = 'SESUAI' | 'MENCURIGAKAN';

export const REVIEWS_KEY = ['attendance', 'reviews'] as const;

/** Antrean tinjauan (HRD/ADMIN): absen tanpa QR berstatus PENDING, terlama dulu. */
export function useReviews() {
  return useQuery({
    queryKey: REVIEWS_KEY,
    queryFn: async () => (await api<{ data: ReviewItem[] }>('/attendance/reviews')).data,
  });
}

/** Tandai satu absen. Antrean dimuat ulang setelah selesai, berhasil maupun gagal. Jam absen tidak berubah. */
export function useReviewDecision() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, keputusan }: { id: number; keputusan: ReviewAction }) =>
      (
        await api<{ data: { attendanceId: number; reviewStatus: ReviewAction } }>(`/attendance/${id}/review`, {
          method: 'POST',
          body: JSON.stringify({ keputusan }),
        })
      ).data,
    onSettled: () => qc.invalidateQueries({ queryKey: REVIEWS_KEY }),
  });
}

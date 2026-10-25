import {
  CircleAlert,
  CircleCheck,
  CircleX,
  ClipboardCheck,
  Clock,
  FileText,
  LogOut,
  Moon,
  Palmtree,
  Stethoscope,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Skeleton } from '@/components/ui/Skeleton';
import { timeWib } from '@/features/attendance/format';
import {
  useReviewDecision,
  useReviews,
  type ReviewAction,
  type ReviewItem,
  type ReviewSelfie,
} from '@/features/attendance/useReviews';
import { useSelfieImage } from '@/features/attendance/useSelfieImage';
import { ApiError } from '@/lib/api';
import { friendlyError } from '@/lib/api-errors';
import { dayjs } from '@/lib/date';

interface StatusStyle {
  label: string;
  icon: LucideIcon;
  bg: string;
  fg: string;
}

/** Peta status absensi (design.md 2.4): warna + ikon + teks. Teks memakai warna text supaya kontras aman; warna dibawa ikon dan latar tipis. */
const STATUS: Record<string, StatusStyle> = {
  HADIR: { label: 'Hadir', icon: CircleCheck, bg: 'bg-[var(--success-bg)]', fg: 'text-success' },
  TELAT: { label: 'Telat', icon: Clock, bg: 'bg-[var(--warning-bg)]', fg: 'text-warning' },
  PULANG_CEPAT: { label: 'Pulang cepat', icon: LogOut, bg: 'bg-[var(--warning-bg)]', fg: 'text-warning' },
  ALPA: { label: 'Alpa', icon: CircleX, bg: 'bg-[var(--danger-bg)]', fg: 'text-danger' },
  IZIN: { label: 'Izin', icon: FileText, bg: 'bg-[var(--info-bg)]', fg: 'text-info' },
  SAKIT: { label: 'Sakit', icon: Stethoscope, bg: 'bg-[var(--info-bg)]', fg: 'text-info' },
  CUTI: { label: 'Cuti', icon: Palmtree, bg: 'bg-[var(--violet-bg)]', fg: 'text-violet' },
  LEMBUR: { label: 'Lembur', icon: Zap, bg: 'bg-[var(--teal-bg)]', fg: 'text-teal' },
  LIBUR: { label: 'Libur', icon: Moon, bg: 'bg-[var(--slate-bg)]', fg: 'text-[var(--slate)]' },
};

function StatusBadge({ status }: { status: string }) {
  const s: StatusStyle = STATUS[status] ?? {
    label: status,
    icon: CircleAlert,
    bg: 'bg-[var(--slate-bg)]',
    fg: 'text-[var(--slate)]',
  };
  const Icon = s.icon;
  return (
    <span className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-caption font-semibold text-text ${s.bg}`}>
      <Icon size={14} strokeWidth={1.75} className={s.fg} aria-hidden="true" />
      {s.label}
    </span>
  );
}

const methodLabel = (m: string) => (m === 'NO_QR' ? 'Tanpa QR' : 'QR');
const FLAG_LABEL: Record<string, string> = { NO_QR: 'Tanpa QR' };
const JENIS_LABEL = { IN: 'Masuk', OUT: 'Pulang' } as const;

function SkeletonCards() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Memuat daftar tinjauan">
      {[0, 1, 2].map((i) => (
        <div key={i} className="rounded-lg border border-border bg-surface p-4 shadow-2 md:p-5" aria-hidden="true">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-32 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

function SelfieThumb({ selfie, nama }: { selfie: ReviewSelfie; nama: string }) {
  const img = useSelfieImage(selfie.id);
  const label = JENIS_LABEL[selfie.jenis];

  let body: ReactNode;
  if (img.error) {
    const status = img.error instanceof ApiError ? img.error.status : 0;
    const message =
      status === 404
        ? 'Foto tidak ditemukan di server.'
        : status === 410
          ? 'Foto sudah lewat masa simpan.'
          : friendlyError(img.error);
    const canRetry = status !== 404 && status !== 410;
    body = (
      <div className="flex min-h-32 flex-col items-center justify-center gap-2 p-3 text-center">
        <p className="text-caption text-muted">{message}</p>
        {canRetry && (
          <Button variant="secondary" size="sm" onClick={() => void img.refetch()}>
            Coba lagi
          </Button>
        )}
      </div>
    );
  } else if (img.url) {
    body = (
      <a href={img.url} target="_blank" rel="noreferrer" aria-label={`Buka foto ${label.toLowerCase()} ${nama} ukuran penuh`}>
        <img src={img.url} alt={`Selfie ${label.toLowerCase()} ${nama}`} className="block h-auto w-full" />
      </a>
    );
  } else {
    body = <Skeleton className="h-32 w-full rounded-none" />;
  }

  return (
    <figure className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-md border border-border bg-surface-2">{body}</div>
      <figcaption className="text-caption text-muted">
        {label} {'\u00B7'} {timeWib(selfie.capturedAt)}
      </figcaption>
    </figure>
  );
}

export default function Reviews() {
  const reviews = useReviews();
  const decision = useReviewDecision();
  const [target, setTarget] = useState<{ item: ReviewItem; action: ReviewAction } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function confirm() {
    if (!target) return;
    const { item, action } = target;
    setBusy(true);
    setProblem(null);
    setNotice(null);
    try {
      await decision.mutateAsync({ id: item.attendanceId, keputusan: action });
      setNotice(
        action === 'SESUAI'
          ? `Absen ${item.nama} ditandai sesuai.`
          : `Absen ${item.nama} ditandai mencurigakan. Jam absennya tidak berubah.`,
      );
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
        setProblem('Absen ini sudah ditinjau atau tidak ditemukan. Daftar sudah diperbarui.');
      } else {
        setProblem(friendlyError(err));
      }
    } finally {
      setBusy(false);
      setTarget(null);
    }
  }

  const items = reviews.data;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-h1">Tinjauan</h1>
        <p className="text-muted">
          Absen tanpa QR yang terpilih untuk dicek. Hasil tinjauan tidak mengubah jam absen.
        </p>
      </div>

      {notice && <Alert tone="success">{notice}</Alert>}
      {problem && <Alert tone="danger">{problem}</Alert>}

      {reviews.isLoading ? (
        <SkeletonCards />
      ) : reviews.isError ? (
        <Alert
          tone="danger"
          title="Daftar tinjauan gagal dimuat"
          action={
            <Button variant="secondary" onClick={() => void reviews.refetch()}>
              Coba lagi
            </Button>
          }
        >
          {friendlyError(reviews.error)}
        </Alert>
      ) : items && items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface p-8 text-center shadow-2">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-50 text-primary-600">
            <ClipboardCheck size={24} strokeWidth={1.75} aria-hidden="true" />
          </div>
          <h2 className="text-h3">Belum ada yang perlu ditinjau</h2>
          <p className="text-muted">Tenang, semua absen tanpa QR yang terpilih sudah beres.</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-4">
          {items?.map((item) => (
            <li key={item.attendanceId} className="rounded-lg border border-border bg-surface p-4 shadow-2 md:p-5">
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{item.nama}</p>
                    <p className="truncate text-caption text-muted">
                      {item.nik} {'\u00B7'} {item.shiftNama} {'\u00B7'}{' '}
                      {dayjs(item.shiftDate.slice(0, 10)).format('ddd, D MMM YYYY')}
                    </p>
                    <p className="truncate text-caption text-muted">{item.locationNama}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={item.status} />
                    {item.lateMinutes > 0 && (
                      <span className="text-caption text-muted">
                        Telat <span className="font-mono">{item.lateMinutes}</span> menit
                      </span>
                    )}
                    {item.riskFlags.map((flag) => (
                      <span
                        key={flag}
                        className="inline-flex h-6 items-center rounded-full bg-surface-2 px-2.5 text-caption font-semibold text-text"
                      >
                        {FLAG_LABEL[flag] ?? flag}
                      </span>
                    ))}
                  </div>
                  <p className="text-caption text-muted">
                    Masuk{' '}
                    <span className="font-mono">{item.checkInAt ? timeWib(item.checkInAt) : '-'}</span> (
                    {methodLabel(item.checkInMethod)}) {'\u00B7'} Pulang{' '}
                    <span className="font-mono">{item.checkOutAt ? timeWib(item.checkOutAt) : '-'}</span>
                    {item.checkOutMethod ? ` (${methodLabel(item.checkOutMethod)})` : ''}
                  </p>
                </div>

                {item.selfies.length > 0 ? (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {item.selfies.map((s) => (
                      <SelfieThumb key={s.id} selfie={s} nama={item.nama} />
                    ))}
                  </div>
                ) : (
                  <p className="text-caption text-muted">Absen ini tidak punya foto selfie.</p>
                )}

                <div className="flex flex-col gap-3 md:flex-row md:justify-end">
                  <Button
                    variant="danger"
                    className="w-full md:w-auto"
                    onClick={() => setTarget({ item, action: 'MENCURIGAKAN' })}
                  >
                    Mencurigakan
                  </Button>
                  <Button
                    variant="success"
                    className="w-full md:w-auto"
                    onClick={() => setTarget({ item, action: 'SESUAI' })}
                  >
                    Sesuai
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={target !== null}
        title={target?.action === 'SESUAI' ? 'Tandai absen ini sesuai?' : 'Tandai absen ini mencurigakan?'}
        confirmLabel={target?.action === 'SESUAI' ? 'Sesuai' : 'Mencurigakan'}
        confirmVariant={target?.action === 'SESUAI' ? 'success' : 'danger'}
        busy={busy}
        onConfirm={() => void confirm()}
        onCancel={() => setTarget(null)}
      >
        {target
          ? target.action === 'SESUAI'
            ? `Absen ${target.item.nama} (${target.item.nik}) ditandai sesuai. Jam absennya tidak berubah.`
            : `Absen ${target.item.nama} (${target.item.nik}) ditandai mencurigakan. Jam absennya tidak berubah; tindak lanjut lewat pengajuan koreksi.`
          : null}
      </ConfirmDialog>
    </div>
  );
}

import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import type { AuthUser } from '../core/middleware/auth';
import type { TxRunner } from '../core/service-deps';
import { createAuthService, type AccountRecord, type AuthRepository } from '../modules/auth/auth.service';
import { assertPresence, type PresenceLocation } from '../modules/attendance/presence';
import { createDevicesService, type DevicesRepository } from '../modules/devices/devices.service';
import { createRequireDevice } from '../modules/devices/require-device';
import { isDemoNik } from '../utils/demo-account';

const DEVICE = 'device-abcdef-0123456789';
const QR = { secret: 'rahasia-qr-untuk-tes-minimal-16', ttlSeconds: 60 };
const NOW = new Date('2026-11-27T02:00:00.000Z');
const OFFICE: PresenceLocation = { id: 1, nama: 'Pabrik Simulasi', lat: -6.255021, lng: 107.044762, radiusM: 100 };

describe('isDemoNik', () => {
  it('mengenali DEMO01 dan DEMO05 (huruf besar atau kecil)', () => {
    expect(isDemoNik('DEMO01')).toBe(true);
    expect(isDemoNik('demo05')).toBe(true);
    expect(isDemoNik('  DEMO02 ')).toBe(true);
  });

  it('menolak NIK karyawan biasa dan pola yang mirip', () => {
    expect(isDemoNik('SIM0001')).toBe(false);
    expect(isDemoNik('DEMO')).toBe(false);
    expect(isDemoNik('XDEMO01')).toBe(false);
    expect(isDemoNik('DEMO01X')).toBe(false);
    expect(isDemoNik('')).toBe(false);
  });
});

describe('assertPresence: akun demo (skipLocationCheck)', () => {
  // Jakarta ke Surabaya kira-kira 660 km; akurasi 500 m (laptop tanpa GPS).
  const farAway = { lat: -7.25, lng: 112.75, accuracyM: 500 };

  it('tanpa opsi: akurasi lemah ditolak (perilaku lama tidak berubah)', () => {
    expect(() => assertPresence(farAway, OFFICE, NOW, QR)).toThrowError(/GPS lemah/);
  });

  it('tanpa opsi: akurasi bagus tetapi di luar area ditolak OUT_OF_RADIUS', () => {
    try {
      assertPresence({ ...farAway, accuracyM: 10 }, OFFICE, NOW, QR);
      throw new Error('seharusnya melempar');
    } catch (err) {
      expect(err).toMatchObject({ status: 422, code: 'OUT_OF_RADIUS' });
    }
  });

  it('dengan opsi: lolos walau jauh dan akurasi lemah, jarak tetap dihitung', () => {
    const { distanceM } = assertPresence(farAway, OFFICE, NOW, QR, { skipLocationCheck: true });
    expect(distanceM).toBeGreaterThan(500_000);
    expect(distanceM).toBeLessThanOrEqual(999_999);
  });

  it('dengan opsi: jarak ekstrem dipangkas supaya muat di kolom DECIMAL(8,2)', () => {
    const { distanceM } = assertPresence({ lat: 60, lng: -150, accuracyM: 0 }, OFFICE, NOW, QR, { skipLocationCheck: true });
    expect(distanceM).toBe(999_999);
  });

  it('dengan opsi: QR yang dikirim tetapi tidak valid tetap ditolak', () => {
    try {
      assertPresence({ ...farAway, qr: 'bukan-qr-asli' }, OFFICE, NOW, QR, { skipLocationCheck: true });
      throw new Error('seharusnya melempar');
    } catch (err) {
      expect(err).toMatchObject({ status: 400, code: 'INVALID_QR' });
    }
  });
});

describe('devices.service: akun demo', () => {
  const demoUser: AuthUser = { userId: 9, employeeId: 90, role: 'EMPLOYEE', demo: true };
  const regularUser: AuthUser = { userId: 1, employeeId: 10, role: 'EMPLOYEE' };

  function setup() {
    let inserts = 0;
    const repo: DevicesRepository = {
      findByUser: async (userId) => (userId === 1 ? [{ id: 5, userId: 1, deviceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', status: 'active' }] : []),
      findById: async () => null,
      insert: async () => {
        inserts++;
        return 100;
      },
      remove: async () => {},
      activate: async () => {},
      listPending: async () => [],
    };
    const runInTransaction: TxRunner = (fn) => fn(undefined);
    const service = createDevicesService({ repo, audit: async () => {}, runInTransaction });
    return { service, inserts: () => inserts };
  }

  it('register: perangkat apa pun langsung active dan tidak menulis baris', async () => {
    const { service, inserts } = setup();
    const r = await service.register('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', demoUser);
    expect(r).toMatchObject({ status: 'active', created: false });
    expect(inserts()).toBe(0);
  });

  it('register: ID perangkat yang tidak valid tetap ditolak', async () => {
    const { service } = setup();
    await expect(service.register('pendek', demoUser)).rejects.toMatchObject({ status: 400 });
  });

  it('me: akun demo selalu active', async () => {
    const { service } = setup();
    expect(await service.me(DEVICE, demoUser)).toEqual({ current: 'active', devices: [] });
  });

  it('akun biasa tidak terpengaruh: perangkat kedua tetap pending', async () => {
    const { service } = setup();
    const r = await service.register('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', regularUser);
    expect(r).toMatchObject({ status: 'pending', created: true });
  });
});

describe('requireDevice: akun demo', () => {
  function run(user: AuthUser, deny: boolean) {
    const calls: unknown[][] = [];
    let guardCalled = false;
    const guard = {
      assertUsable: async () => {
        guardCalled = true;
        if (deny) throw new Error('ditolak');
      },
    };
    const next = ((...args: unknown[]) => void calls.push(args)) as NextFunction;
    const done = createRequireDevice(guard)({ user, headers: {} } as unknown as Request, {} as Response, next);
    return { done, calls, guardCalled: () => guardCalled };
  }

  it('akun demo melewati guard tanpa header perangkat', async () => {
    const { done, calls, guardCalled } = run({ userId: 9, employeeId: 90, role: 'EMPLOYEE', demo: true }, true);
    await done;
    expect(calls).toEqual([[]]);
    expect(guardCalled()).toBe(false);
  });

  it('akun biasa tetap melewati guard (dan ditolak bila guard menolak)', async () => {
    const { done, calls, guardCalled } = run({ userId: 1, employeeId: 10, role: 'EMPLOYEE' }, true);
    await done;
    expect(guardCalled()).toBe(true);
    expect(calls[0][0]).toBeInstanceOf(Error);
  });
});

describe('auth.login: penanda demo', () => {
  const demoAccount: AccountRecord = {
    userId: 9,
    employeeId: 90,
    passwordHash: 'hash:simulasi123',
    role: 'EMPLOYEE',
    nik: 'DEMO01',
    nama: 'Demo Tester 1',
    aktif: true,
    departmentId: 4,
    departmentNama: 'Demo',
    atasanId: null,
  };
  const repo: AuthRepository = {
    findByNik: async (nik) => (nik === 'DEMO01' ? demoAccount : null),
    findByUserId: async (id) => (id === 9 ? demoAccount : null),
  };
  const make = (isDemo?: (nik: string) => boolean) => {
    const signed: AuthUser[] = [];
    const service = createAuthService({
      repo,
      verifyPassword: async (plain, hash) => hash === `hash:${plain}`,
      signToken: (u) => {
        signed.push(u);
        return 'token';
      },
      ...(isDemo ? { isDemo } : {}),
    });
    return { service, signed };
  };

  it('DEMO_MODE aktif: token dan profil membawa demo = true', async () => {
    const { service, signed } = make((nik) => isDemoNik(nik));
    const r = await service.login('DEMO01', 'simulasi123');
    expect(signed[0]).toMatchObject({ userId: 9, demo: true });
    expect(r.user.demo).toBe(true);
    expect((await service.me(9)).demo).toBe(true);
  });

  it('DEMO_MODE mati (tanpa isDemo): tidak ada penanda demo sama sekali', async () => {
    const { service, signed } = make();
    const r = await service.login('DEMO01', 'simulasi123');
    expect('demo' in signed[0]!).toBe(false);
    expect('demo' in r.user).toBe(false);
  });
});

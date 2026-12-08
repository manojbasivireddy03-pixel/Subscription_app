import { describe, expect, it } from 'vitest';
import {
  allRoutes,
  ApiError,
  AppConfig,
  buildPath,
  buildQuery,
  calibrationProblem,
  ChangePasswordBody,
  completeImei,
  createApiClient,
  CreateStaffBody,
  CreateTicketBody,
  haversineMetres,
  isValidImei,
  litresFromRaw,
  pendingBanner,
  RepairAction,
  requiredPhotoSlots,
  resolveWorkflows,
  routes,
  STEP_INPUT,
  ticketStatusLabel,
  workflowStepKeys,
} from '../src';

describe('validation', () => {
  it('accepts IMEIs with a valid Luhn digit only', () => {
    const imei = completeImei('35999010000101');
    expect(isValidImei(imei)).toBe(true);
    const wrong = `${imei.slice(0, 14)}${(Number(imei[14]) + 1) % 10}`;
    expect(isValidImei(wrong)).toBe(false);
    expect(isValidImei('12345')).toBe(false);
  });

  it('normalises vehicle numbers and phones on ticket creation', () => {
    const parsed = CreateTicketBody.parse({
      type: 'INSTALLATION',
      plan: 'AIS',
      vehicleNumber: 'tn 09-bx 4521',
      foName: 'Test Owner',
      foPhone: '+91 98765 43210',
      appointmentFrom: '2026-01-10',
      appointmentTo: '2026-01-11',
      city: 'Chennai',
      state: 'Tamil Nadu',
    });
    expect(parsed.vehicleNumber).toBe('TN09BX4521');
    expect(parsed.foPhone).toBe('9876543210');
    expect(parsed.relayInstallation).toBe(false);
  });

  it('rejects an appointment that ends before it starts', () => {
    const result = CreateTicketBody.safeParse({
      type: 'SERVICE',
      plan: 'NON_AIS',
      vehicleNumber: 'KA01AB1234',
      foName: 'Test Owner',
      foPhone: '9876543210',
      appointmentFrom: '2026-01-12',
      appointmentTo: '2026-01-11',
      city: 'Bengaluru',
      state: 'Karnataka',
    });
    expect(result.success).toBe(false);
  });

  it('measures distance', () => {
    const d = haversineMetres({ lat: 13.0827, lng: 80.2707 }, { lat: 13.0837, lng: 80.2707 });
    expect(d).toBeGreaterThan(100);
    expect(d).toBeLessThan(120);
  });
});

describe('workflows', () => {
  it('resolves workflows from ticket type and plan', () => {
    expect(resolveWorkflows('INSTALLATION', 'NON_AIS')).toEqual(['GPS']);
    expect(resolveWorkflows('INSTALLATION', 'FUEL_SENSOR')).toEqual(['GPS', 'FUEL_SENSOR']);
    expect(resolveWorkflows('INSTALLATION', 'DASHCAM')).toEqual(['DASHCAM']);
    expect(resolveWorkflows('SERVICE', 'AIS')).toEqual(['SERVICE']);
    expect(resolveWorkflows('SERVICE', 'FUEL_SENSOR')).toEqual(['SERVICE', 'FUEL_SENSOR']);
  });

  it('lists the eight GPS installation steps in order', () => {
    expect(workflowStepKeys('GPS', 'AIS')).toEqual([
      'VEHICLE_TYPE',
      'IMEI',
      'CONNECTIVITY',
      'POWER_1',
      'POWER_2',
      'LOCATION',
      'RELAY',
      'PHOTOS',
    ]);
    expect(workflowStepKeys('SERVICE', 'NON_AIS')[0]).toBe('REPAIR_CHECK');
    expect(workflowStepKeys('SERVICE', 'DASHCAM')).toContain('CAMERA_CHECK');
  });

  it('every step has an input schema and every workflow ends with photos', () => {
    for (const wf of ['GPS', 'FUEL_SENSOR', 'DASHCAM', 'SERVICE'] as const) {
      const keys = workflowStepKeys(wf, 'FUEL_SENSOR');
      expect(keys.at(-1)).toBe('PHOTOS');
      for (const key of keys) expect(STEP_INPUT[key]).toBeDefined();
      expect(requiredPhotoSlots(wf, 'FUEL_SENSOR').length).toBeGreaterThan(0);
    }
  });

  it('takes each repair action at most once, and no more than there are actions', () => {
    const repair = (actions: unknown[]) =>
      STEP_INPUT.REPAIR_CHECK.safeParse({ issue: 'NO_DATA', actions });
    expect(repair(['REWIRED', 'FUSE_REPLACED']).success).toBe(true);
    expect(repair([...RepairAction.options]).success).toBe(true);
    expect(repair([]).success).toBe(false);

    const twice = repair(['REWIRED', 'REWIRED']);
    expect(twice.success).toBe(false);
    expect(twice.error?.issues[0]).toMatchObject({
      path: ['actions'],
      message: 'Select each action at most once',
    });

    const flood = repair(Array<string>(100_000).fill('REWIRED'));
    expect(flood.success).toBe(false);
    expect(flood.error?.issues[0]).toMatchObject({ path: ['actions'], code: 'too_big' });
  });

  it('interpolates fuel litres and validates calibration tables', () => {
    const points = [
      { litres: 0, raw: 100 },
      { litres: 160, raw: 2000 },
      { litres: 320, raw: 4000 },
    ];
    expect(litresFromRaw(points, 1050)).toBe(80);
    expect(litresFromRaw(points, 9999)).toBe(320);
    expect(calibrationProblem(points, 322)).toBeNull();
    expect(calibrationProblem(points, 300)).toMatch(/capacity/);
    expect(calibrationProblem([{ litres: 0, raw: 100 }], 322)).toMatch(/at least/);
    expect(
      calibrationProblem(
        [
          { litres: 0, raw: 500 },
          { litres: 100, raw: 400 },
        ],
        322,
      ),
    ).toMatch(/rise/);
  });
});

describe('presentation', () => {
  it('labels ticket status the way the cards show it', () => {
    expect(
      ticketStatusLabel({ type: 'INSTALLATION', plan: 'FUEL_SENSOR', status: 'IN_PROGRESS' }).label,
    ).toBe('Installation in progress (Fuel Sensor)');
    expect(ticketStatusLabel({ type: 'SERVICE', plan: 'NON_AIS', status: 'ASSIGNED' }).label).toBe(
      'Service',
    );
  });

  it('shows the pending banner only for stale, editable tickets', () => {
    const now = new Date('2026-12-04T00:00:00Z');
    const base = { type: 'INSTALLATION' as const, createdAt: '2026-10-11T00:00:00Z' };
    expect(pendingBanner({ ...base, status: 'IN_PROGRESS' }, now)).toMatchObject({
      days: 54,
      severity: 'critical',
      text: 'Installation pending since 54 days',
    });
    expect(pendingBanner({ ...base, status: 'CLOSED' }, now)).toBeNull();
    expect(
      pendingBanner({ ...base, status: 'ASSIGNED', createdAt: '2026-12-03T12:00:00Z' }, now),
    ).toBeNull();
  });
});

describe('accounts and config', () => {
  it('asks for a password of 10 to 72 characters when one is chosen', () => {
    const change = (newPassword: string) =>
      ChangePasswordBody.safeParse({ currentPassword: 'whatever it was', newPassword });
    expect(change('nine char').success).toBe(false);
    expect(change('ten chars!').success).toBe(true);
    expect(change('x'.repeat(73)).success).toBe(false);
    expect(
      ChangePasswordBody.safeParse({ currentPassword: '', newPassword: 'ten chars!' }),
    ).toMatchObject({ success: false });
  });

  it('creates staff with a console role only, and normalises the email', () => {
    const body = {
      name: '  Divya Nair ',
      email: ' Divya.Nair@Example.com ',
      role: 'SALES',
      password: 'first-password',
    };
    expect(CreateStaffBody.parse(body)).toEqual({
      name: 'Divya Nair',
      email: 'divya.nair@example.com',
      role: 'SALES',
      password: 'first-password',
    });
    expect(CreateStaffBody.safeParse({ ...body, role: 'TECHNICIAN' }).success).toBe(false);
    expect(CreateStaffBody.safeParse({ ...body, email: 'not-an-email' }).success).toBe(false);
    expect(CreateStaffBody.safeParse({ ...body, password: 'short' }).success).toBe(false);
  });

  it('tells clients who may use the simulator controls', () => {
    const config = { simulator: true, otpDevMode: false, version: '1.0.0' };
    for (const simulatorControls of ['all', 'staff', 'off']) {
      expect(AppConfig.safeParse({ ...config, simulatorControls }).success).toBe(true);
    }
    expect(AppConfig.safeParse({ ...config, simulatorControls: 'everyone' }).success).toBe(false);
    expect(AppConfig.safeParse(config).success).toBe(false);
  });
});

describe('routes', () => {
  it('keeps staff accounts with admins and password changes with staff', () => {
    expect(routes.staff.list.auth).toEqual(['ADMIN']);
    expect(routes.staff.create.auth).toEqual(['ADMIN']);
    expect(routes.auth.changePassword.auth).toEqual(['SALES', 'ADMIN']);
    // The simulator stays open to any signed-in user here; the API narrows it per device.
    expect(routes.simulator.get.auth).toBe('any');
    expect(routes.simulator.patch.auth).toBe('any');
  });

  it('has unique method + path pairs', () => {
    const seen = new Set<string>();
    for (const { def } of allRoutes()) {
      const key = `${def.method} ${def.path}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
    expect(seen.size).toBeGreaterThan(30);
  });

  it('ends the session on a refused token, not on a wrong password', async () => {
    const answer = (status: number, code: string) =>
      new Response(JSON.stringify({ error: { code, message: 'No' } }), { status });
    let reply = answer(401, 'UNAUTHENTICATED');
    let signedOut = 0;
    const client = createApiClient({
      getToken: () => 'a-token',
      onUnauthorized: () => {
        signedOut += 1;
      },
      fetch: async () => reply,
    });

    await expect(client.call(routes.auth.me)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(signedOut).toBe(1);

    reply = answer(401, 'INVALID_CREDENTIALS');
    const body = { currentPassword: 'wrong', newPassword: 'ten chars!' };
    await expect(client.call(routes.auth.changePassword, { body })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(signedOut).toBe(1);

    reply = answer(403, 'FORBIDDEN');
    await expect(client.call(routes.staff.list)).rejects.toMatchObject({ status: 403 });
    expect(signedOut).toBe(1);
  });

  it('builds paths and query strings', () => {
    expect(buildPath('/tickets/:id/photos/:photoId', { id: 7, photoId: 'a b' })).toBe(
      '/tickets/7/photos/a%20b',
    );
    expect(buildQuery({ q: 'TN04', page: 2, empty: '', none: undefined })).toBe('?q=TN04&page=2');
  });
});

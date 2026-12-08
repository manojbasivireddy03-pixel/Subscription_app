import bcrypt from 'bcryptjs';
import type { Ctx } from '../../core/context';
import { type UserRow, users } from '../schema';

export const DEMO_PASSWORD = 'demo1234';

export interface DemoPeople {
  sales: UserRow;
  admin: UserRow;
  /** In seed order: three in Chennai, then one in Bengaluru. */
  technicians: [UserRow, UserRow, UserRow, UserRow];
}

const STAFF = [
  // The sales contact has a phone so tickets show a callable "CRO contact".
  { role: 'SALES', name: 'Meera Krishnan', email: 'sales@example.com', phone: '9000000100' },
  { role: 'ADMIN', name: 'Anjali Menon', email: 'admin@example.com', phone: null },
] as const;

const TECHNICIANS = [
  { name: 'Arun Kumar', phone: '9000000001', city: 'Chennai' },
  { name: 'Karthik Raja', phone: '9000000002', city: 'Chennai' },
  { name: 'Imran Sheikh', phone: '9000000003', city: 'Chennai' },
  { name: 'Naveen Gowda', phone: '9000000004', city: 'Bengaluru' },
] as const;

function only(rows: UserRow[]): UserRow {
  const [row] = rows;
  if (!row) throw new Error('Demo data: user insert returned no row');
  return row;
}

/** Everyone starts online; the story takes the third technician offline at the end. */
export async function seedPeople(ctx: Ctx, passwordRounds: number): Promise<DemoPeople> {
  const createdAt = ctx.clock.now();
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, passwordRounds);

  const staff: UserRow[] = [];
  for (const person of STAFF) {
    staff.push(
      only(
        await ctx.db
          .insert(users)
          .values({ ...person, passwordHash, city: 'Chennai', createdAt })
          .returning(),
      ),
    );
  }
  const technicians: UserRow[] = [];
  for (const person of TECHNICIANS) {
    technicians.push(
      only(
        await ctx.db
          .insert(users)
          .values({ ...person, role: 'TECHNICIAN', isOnline: true, createdAt })
          .returning(),
      ),
    );
  }

  const [sales, admin] = staff as [UserRow, UserRow];
  return {
    sales,
    admin,
    technicians: technicians as [UserRow, UserRow, UserRow, UserRow],
  };
}

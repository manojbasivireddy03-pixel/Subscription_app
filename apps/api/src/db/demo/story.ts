import { CreateTicketBody, type Plan, type TicketDispatch, type TicketType } from '@fsm/contract';
import type { ManualClock } from '../../core/clock';
import type { Ctx } from '../../core/context';
import { businessDate } from '../../core/time';
import {
  assignTicket,
  declineOffer,
  listMyOffers,
  sweepExpiredOffers,
} from '../../modules/dispatch/service';
import { reportLost } from '../../modules/inventory/service';
import { reviewTicket } from '../../modules/review/service';
import { setAvailability } from '../../modules/technicians/service';
import { cancelTicket, createTicket } from '../../modules/tickets/service';
import { findDeviceByIdentifier } from '../../modules/workflow/devices';
import { submitTicket } from '../../modules/workflow/engine';
import { tickets, type UserRow } from '../schema';
import { kitIdentifier } from './devices';
import { acceptJob, type Kit, workJob } from './flows';
import type { DemoPeople } from './people';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

interface NewJob {
  type?: TicketType;
  plan: Plan;
  vehicleNumber: string;
  foName: string;
  foPhone: string;
  streetAddress: string;
  city?: string;
  state?: string;
  relay?: boolean;
  serviceCharge?: boolean;
  issue?: string;
  existingDevice?: string;
  /** Defaults to offering the job to the whole city. */
  dispatch?: TicketDispatch;
}

/**
 * Tells the demo's history in order, moving a manual clock as it goes, so tickets, offers,
 * steps and timelines carry believable timestamps. Everything is written through the same
 * services the API routes use. All names, numbers and addresses are invented.
 */
class Story {
  constructor(
    private readonly ctx: Ctx,
    private readonly clock: ManualClock,
    private readonly now: Date,
    private readonly people: DemoPeople,
  ) {}

  private get tech(): DemoPeople['technicians'] {
    return this.people.technicians;
  }

  /**
   * Jump to a moment before "now". Each ticket's own history moves forward in time; the
   * story as a whole is told one ticket after another, in the order the tickets were raised.
   */
  private at(daysAgo: number, hoursAgo = 0): void {
    this.clock.set(new Date(this.now.getTime() - daysAgo * DAY_MS - hoursAgo * HOUR_MS));
  }

  private async raise(job: NewJob): Promise<number> {
    const today = this.clock.now();
    const ticket = await createTicket(
      this.ctx,
      this.people.admin,
      CreateTicketBody.parse({
        type: job.type ?? 'INSTALLATION',
        plan: job.plan,
        vehicleNumber: job.vehicleNumber,
        foName: job.foName,
        foPhone: job.foPhone,
        appointmentFrom: businessDate(today, 1),
        appointmentTo: businessDate(today, 2),
        dueDate: businessDate(today, 3),
        city: job.city ?? 'Chennai',
        state: job.state ?? 'Tamil Nadu',
        streetAddress: job.streetAddress,
        relayInstallation: job.relay ?? false,
        serviceChargeApplicable: job.serviceCharge ?? false,
        issueDescription: job.issue,
        existingDeviceIdentifier: job.existingDevice,
        dispatch: job.dispatch,
      }),
    );
    return ticket.id;
  }

  /** Raise a job and have a technician accept its offer ten minutes later. */
  private async raiseAndAccept(job: NewJob, technician: UserRow): Promise<number> {
    const ticketId = await this.raise(job);
    this.clock.advanceMinutes(10);
    await acceptJob(this.ctx, technician, ticketId);
    return ticketId;
  }

  private async workAndSubmit(technician: UserRow, ticketId: number, kit: Kit): Promise<void> {
    await workJob(this.ctx, technician, ticketId, kit);
    this.clock.advanceMinutes(5);
    await submitTicket(this.ctx, technician, ticketId);
  }

  private async approve(ticketId: number): Promise<void> {
    await reviewTicket(this.ctx, this.people.admin, ticketId, { decision: 'APPROVE' });
  }

  /** A complete job from raise to activation, spread over a day and a half. */
  private async closedJob(
    job: NewJob,
    technician: UserRow,
    kit: Kit,
    startedDaysAgo: number,
  ): Promise<number> {
    this.at(startedDaysAgo);
    const ticketId = await this.raiseAndAccept(job, technician);
    this.at(startedDaysAgo - 1);
    await this.workAndSubmit(technician, ticketId, kit);
    this.at(startedDaysAgo - 1.5);
    await this.approve(ticketId);
    return ticketId;
  }

  async tell(): Promise<void> {
    await this.oldInstallThatLaterFails();
    await this.closedRelayInstall();
    await this.staleServiceTicket();
    await this.closedFuelInstall();
    await this.cancelledJob();
    await this.lostDevice();
    await this.closedDashcamInstall();
    await this.closedBengaluruInstall();
    await this.fuelInstallInProgress();
    await this.assignedInstall();
    await this.manuallyAssignedFuelService();
    await this.reworkInstall();
    await this.installInReview();
    await this.installClosedToday();
    await this.replacementInReview();
    await this.unclaimedWithExpiredOffers();
    await this.freshOffers();
    await this.rejectedByTechnician();
  }

  private async oldInstallThatLaterFails(): Promise<void> {
    await this.closedJob(
      {
        plan: 'NON_AIS',
        vehicleNumber: 'TN11BX6606',
        foName: 'Kaveri Carriers',
        foPhone: '9840000011',
        streetAddress: '14 Tank Bund Road, Ambattur Industrial Estate',
      },
      this.tech[2],
      { imei: kitIdentifier('oldInstallNowFaulty'), vehicleType: 'TRUCK' },
      95,
    );
  }

  private async closedRelayInstall(): Promise<void> {
    await this.closedJob(
      {
        plan: 'AIS',
        relay: true,
        vehicleNumber: 'TN09CA4101',
        foName: 'Sri Murugan Roadways',
        foPhone: '9840000012',
        streetAddress: '7 Harbour Link Road, Royapuram',
      },
      this.tech[0],
      { imei: kitIdentifier('closedRelayInstall'), vehicleType: 'TRAILER' },
      47,
    );
  }

  /** The tracker fitted 95 days ago went quiet; the visit to fix it has been pending for weeks. */
  private async staleServiceTicket(): Promise<void> {
    const failedTracker = kitIdentifier('oldInstallNowFaulty');
    this.at(43);
    await this.ctx.simulator?.patch(failedTracker, { online: false });
    this.at(41);
    await this.raiseAndAccept(
      {
        type: 'SERVICE',
        plan: 'NON_AIS',
        serviceCharge: true,
        vehicleNumber: 'TN11BX6606',
        foName: 'Kaveri Carriers',
        foPhone: '9840000011',
        streetAddress: '14 Tank Bund Road, Ambattur Industrial Estate',
        issue: 'Vehicle stopped showing on the map. Driver says the device light is off.',
        existingDevice: failedTracker,
      },
      this.tech[0],
    );
  }

  private async closedFuelInstall(): Promise<void> {
    await this.closedJob(
      {
        plan: 'FUEL_SENSOR',
        vehicleNumber: 'TN22DK7302',
        foName: 'Blue Hills Freight',
        foPhone: '9840000013',
        streetAddress: '221 GST Road, Tambaram',
      },
      this.tech[1],
      {
        imei: kitIdentifier('closedFuelInstallTracker'),
        sensorSerial: kitIdentifier('closedFuelInstallSensor'),
        vehicleType: 'TANKER',
      },
      22,
    );
  }

  private async cancelledJob(): Promise<void> {
    this.at(7);
    const ticketId = await this.raiseAndAccept(
      {
        plan: 'AIS',
        vehicleNumber: 'TN05AH9108',
        foName: 'Lotus Cargo Movers',
        foPhone: '9840000014',
        streetAddress: '3 Market Street, Perambur',
      },
      this.tech[2],
    );
    this.at(5);
    await cancelTicket(this.ctx, this.people.sales, ticketId, {
      reason: 'Customer sold the vehicle before the appointment',
    });
  }

  private async lostDevice(): Promise<void> {
    this.at(6);
    const device = await findDeviceByIdentifier(this.ctx.db, kitIdentifier('reportedLost'));
    if (device) await reportLost(this.ctx, this.tech[0], device.id);
  }

  private async closedDashcamInstall(): Promise<void> {
    await this.closedJob(
      {
        plan: 'DASHCAM',
        vehicleNumber: 'TN10AB5503',
        foName: 'Marina School Transport',
        foPhone: '9840000015',
        streetAddress: '58 Beach Road, Besant Nagar',
      },
      this.tech[0],
      { imei: kitIdentifier('closedDashcamInstall'), vehicleType: 'BUS' },
      4.5,
    );
  }

  private async closedBengaluruInstall(): Promise<void> {
    await this.closedJob(
      {
        plan: 'NON_AIS',
        vehicleNumber: 'KA05MN2204',
        foName: 'Nandi Hills Logistics',
        foPhone: '9840000016',
        city: 'Bengaluru',
        state: 'Karnataka',
        streetAddress: '9 Tumkur Road, Peenya Industrial Area',
      },
      this.tech[3],
      { imei: kitIdentifier('closedBengaluruInstall'), vehicleType: 'LCV' },
      3,
    );
  }

  /** Fuel-sensor plan with GPS steps 1 and 2 done: the next thing to do is the connectivity check. */
  private async fuelInstallInProgress(): Promise<void> {
    this.at(2);
    const ticketId = await this.raiseAndAccept(
      {
        plan: 'FUEL_SENSOR',
        vehicleNumber: 'TN18CF3409',
        foName: 'Coromandel Bulk Carriers',
        foPhone: '9840000017',
        streetAddress: '40 Ennore Express Road, Manali',
      },
      this.tech[0],
    );
    this.at(0, 3);
    await workJob(
      this.ctx,
      this.tech[0],
      ticketId,
      { imei: kitIdentifier('fuelInstallInProgress'), vehicleType: 'TANKER' },
      { workflow: 'GPS', step: 'CONNECTIVITY' },
    );
  }

  private async assignedInstall(): Promise<void> {
    this.at(1);
    await this.raiseAndAccept(
      {
        plan: 'NON_AIS',
        vehicleNumber: 'TN14DP2710',
        foName: 'Adyar Fresh Produce',
        foPhone: '9840000018',
        streetAddress: '16 Canal Bank Road, Adyar',
      },
      this.tech[0],
    );
  }

  /** A fuel-plan service visit nobody picked up, so the admin gave it to a technician. */
  private async manuallyAssignedFuelService(): Promise<void> {
    this.at(0, 22);
    const ticketId = await this.raise({
      type: 'SERVICE',
      plan: 'FUEL_SENSOR',
      serviceCharge: true,
      vehicleNumber: 'TN22DK7302',
      foName: 'Blue Hills Freight',
      foPhone: '9840000013',
      streetAddress: '221 GST Road, Tambaram',
      issue: 'Fuel level on the dashboard jumps between readings after refuelling.',
      existingDevice: kitIdentifier('closedFuelInstallTracker'),
    });
    this.clock.advanceMinutes(45);
    await assignTicket(this.ctx, this.people.admin, ticketId, this.tech[1].id);
    this.clock.advanceMinutes(12);
    await acceptJob(this.ctx, this.tech[1], ticketId);
  }

  /** The admin chose a technician, who rejected it: the job waits for the admin again. */
  private async rejectedByTechnician(): Promise<void> {
    // Raised last, so it is the newest ticket; the clock stays at "now" throughout.
    this.at(0);
    const ticketId = await this.raise({
      plan: 'AIS',
      vehicleNumber: 'TN09CK2207',
      foName: 'Marina Cold Chain',
      foPhone: '9840000024',
      streetAddress: '14 Harbour Approach Road, Royapuram',
      dispatch: { mode: 'LATER' },
    });
    await assignTicket(this.ctx, this.people.admin, ticketId, this.tech[0].id);
    const offer = (await listMyOffers(this.ctx, this.tech[0])).items.find(
      (item) => item.ticketId === ticketId,
    );
    if (!offer) throw new Error('Demo data: the rejected job needs its offer');
    await declineOffer(
      this.ctx,
      this.tech[0],
      offer.id,
      'Already booked at Ambattur all day on these dates',
    );
  }

  private async reworkInstall(): Promise<void> {
    this.at(0, 21);
    const ticketId = await this.raiseAndAccept(
      {
        plan: 'NON_AIS',
        vehicleNumber: 'TN12BZ4411',
        foName: 'Velan Packers and Movers',
        foPhone: '9840000019',
        streetAddress: '27 Poonamallee High Road, Koyambedu',
      },
      this.tech[0],
    );
    this.at(0, 8);
    await this.workAndSubmit(this.tech[0], ticketId, {
      imei: kitIdentifier('reworkInstall'),
      vehicleType: 'LCV',
    });
    this.at(0, 5);
    await reviewTicket(this.ctx, this.people.admin, ticketId, {
      decision: 'REJECT',
      note: 'The earthing connection photo is blurred and the IMEI label cannot be read. Retake both photos.',
    });
  }

  private async installInReview(): Promise<void> {
    this.at(0, 20);
    const ticketId = await this.raiseAndAccept(
      {
        plan: 'AIS_4G',
        relay: true,
        vehicleNumber: 'TN21AK6612',
        foName: 'Pallavan Express Cargo',
        foPhone: '9840000020',
        streetAddress: '5 Bypass Road, Sriperumbudur',
      },
      this.tech[1],
    );
    this.at(0, 2.5);
    await this.workAndSubmit(this.tech[1], ticketId, {
      imei: kitIdentifier('inReviewInstall'),
      vehicleType: 'TRUCK',
    });
  }

  private async installClosedToday(): Promise<void> {
    this.at(0, 10);
    const ticketId = await this.raiseAndAccept(
      {
        plan: 'NON_AIS',
        vehicleNumber: 'TN07CQ8805',
        foName: 'Guindy Courier Services',
        foPhone: '9840000021',
        streetAddress: '88 Mount Road, Guindy',
      },
      this.tech[1],
    );
    this.at(0, 4);
    await this.workAndSubmit(this.tech[1], ticketId, {
      imei: kitIdentifier('closedTodayInstall'),
      vehicleType: 'LCV',
    });
    this.at(0, 2);
    await this.approve(ticketId);
  }

  /** A service visit where the tracker was swapped. Approving it marks the old one faulty. */
  private async replacementInReview(): Promise<void> {
    this.at(0, 6);
    const ticketId = await this.raiseAndAccept(
      {
        type: 'SERVICE',
        plan: 'AIS',
        relay: true,
        serviceCharge: true,
        vehicleNumber: 'TN09CA4101',
        foName: 'Sri Murugan Roadways',
        foPhone: '9840000012',
        streetAddress: '7 Harbour Link Road, Royapuram',
        issue: 'Device casing burnt after a short circuit in the cabin wiring.',
        existingDevice: kitIdentifier('closedRelayInstall'),
      },
      this.tech[1],
    );
    this.at(0, 1);
    await this.workAndSubmit(this.tech[1], ticketId, {
      imei: kitIdentifier('inReviewReplacement'),
      repair: {
        issue: 'DEVICE_DAMAGED',
        actions: ['DEVICE_REPLACED', 'REWIRED'],
        notes: 'Old unit burnt. Fitted a new device and re-routed the power wire.',
      },
    });
  }

  /** Offered three hours ago and nobody took it: waiting for the console to re-broadcast. */
  private async unclaimedWithExpiredOffers(): Promise<void> {
    this.at(0, 3);
    await this.raise({
      plan: 'AIS_4G',
      vehicleNumber: 'TN06BT1513',
      foName: 'Red Hills Quarry Transport',
      foPhone: '9840000022',
      streetAddress: '61 Quarry Road, Red Hills',
    });
    this.at(0, 2);
    await sweepExpiredOffers(this.ctx);
  }

  /** Raised just now, so their offers are live when someone signs in. */
  private async freshOffers(): Promise<void> {
    this.at(0);
    await setAvailability(this.ctx, this.tech[2], false);
    await this.raise({
      plan: 'AIS',
      relay: true,
      vehicleNumber: 'TN09DE1207',
      foName: 'Anna Nagar Milk Dairy',
      foPhone: '9840000023',
      streetAddress: '102 Second Avenue, Anna Nagar',
    });
    await this.raise({
      plan: 'DASHCAM',
      vehicleNumber: 'KA03HX7714',
      foName: 'Garden City Staff Travels',
      foPhone: '9840000024',
      city: 'Bengaluru',
      state: 'Karnataka',
      streetAddress: '31 Outer Ring Road, Marathahalli',
    });
  }
}

export async function seedTickets(
  ctx: Ctx,
  clock: ManualClock,
  now: Date,
  people: DemoPeople,
): Promise<number> {
  await new Story(ctx, clock, now, people).tell();
  return ctx.db.$count(tickets);
}

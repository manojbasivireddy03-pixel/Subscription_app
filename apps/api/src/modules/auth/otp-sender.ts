import type { Log, OtpSender } from '../../core/context';
import { AppError } from '../../core/errors';

/**
 * Placeholder until an SMS provider is plugged in. With OTP dev mode off and no provider,
 * a code cannot reach the technician, so say so instead of pretending it was sent.
 * The code itself is never logged.
 */
export class UnconfiguredOtpSender implements OtpSender {
  constructor(private readonly log: Log) {}

  async send(phone: string): Promise<void> {
    this.log.warn(
      `OTP requested for a number ending ${phone.slice(-4)} but no SMS provider is configured`,
    );
    throw new AppError('INTERNAL', 'We could not send the login code. Please contact support.');
  }
}

import type { StepValidator } from './types';

/** The contract's input schema is the whole rule for these steps. */
export const validateRepairCheck: StepValidator<'REPAIR_CHECK'> = async ({ input }) => ({
  data: { ...input },
});

export const validateVehicleType: StepValidator<'VEHICLE_TYPE'> = async ({ input }) => ({
  data: { ...input },
});

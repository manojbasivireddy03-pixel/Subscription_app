import {
  ApiError,
  type Photo,
  type PhotoSlot,
  type RelayCommand,
  type StepInput,
  type StepKey,
  type TicketDetail,
  type WorkflowKey,
} from '@fsm/contract';
import { useIsFetching, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { downscaleImage } from '@/lib/image';
import { qk } from '@/lib/queryKeys';

const LIVE_REFRESH_MS = 5000;

/**
 * Live telemetry of the ticket's tracker. With `live`, it re-reads every 5 seconds so
 * the technician sees the device react to what they do at the vehicle.
 */
export function useDeviceHealth(ticketId: number, options: { live?: boolean } = {}) {
  return useQuery({
    queryKey: qk.tickets.health(ticketId),
    queryFn: () => api.call(routes.tickets.deviceHealth, { params: { id: ticketId } }),
    refetchInterval: options.live ? LIVE_REFRESH_MS : false,
    staleTime: 0,
    // "No device linked yet" will not fix itself on a retry.
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failureCount < 1,
  });
}

/** The header's Reload: re-read the ticket and its live device data now. */
export function useReloadTicket(ticketId: number) {
  const queryClient = useQueryClient();
  const reloading = useIsFetching({ queryKey: qk.tickets.one(ticketId) }) > 0;
  const reload = () => queryClient.invalidateQueries({ queryKey: qk.tickets.one(ticketId) });
  return { reload, reloading };
}

/**
 * Complete one step. The server validates (and for check steps, reads live telemetry)
 * and answers with the updated ticket.
 *
 * The answer is deliberately not written to the cache here: the caller does that with
 * `useStoreTicket` at the moment it moves on, so the step screen stays put (and its
 * button stays busy) until the app knows where to go next.
 */
export function useCompleteStep<K extends StepKey>(
  ticketId: number,
  workflow: WorkflowKey,
  step: K,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: StepInput<K>) => api.completeStep(ticketId, workflow, step, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.tickets.lists });
      void queryClient.invalidateQueries({ queryKey: qk.tickets.health(ticketId) });
      void queryClient.invalidateQueries({ queryKey: qk.stats });
      // Binding a device (IMEI, fuel basic details) changes what the inventory shows.
      void queryClient.invalidateQueries({ queryKey: qk.inventory.all });
    },
  });
}

/** Put a ticket the API just returned into the cache, replacing the older copy. */
export function useStoreTicket() {
  const queryClient = useQueryClient();
  return (ticket: TicketDetail) => {
    queryClient.setQueryData(qk.tickets.detail(ticket.id), ticket);
  };
}

/** Immobilise or restore the vehicle through the relay. Answers with fresh telemetry. */
export function useRelayCommand(ticketId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (command: RelayCommand) =>
      api.call(routes.tickets.relayCommand, { params: { id: ticketId }, body: { command } }),
    onSuccess: (health) => queryClient.setQueryData(qk.tickets.health(ticketId), health),
  });
}

/** Pair the fuel sensor with the tracker. Answers with fresh telemetry. */
export function usePairFuelSensor(ticketId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.call(routes.tickets.pairFuelSensor, { params: { id: ticketId } }),
    onSuccess: (health) => queryClient.setQueryData(qk.tickets.health(ticketId), health),
  });
}

function withPhoto(ticket: TicketDetail, photo: Photo): TicketDetail {
  const others = ticket.photos.filter(
    (p) => !(p.workflow === photo.workflow && p.slot === photo.slot),
  );
  return { ...ticket, photos: [...others, photo] };
}

export interface PhotoUpload {
  workflow: WorkflowKey;
  slot: PhotoSlot;
  file: Blob;
  /** Told when the photo has been shrunk and the upload itself begins. */
  onUploading?: (compressed: Blob) => void;
}

/** Shrink a camera photo to at most 1600 px, then upload it to its slot. */
export function useUploadPhoto(ticketId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ workflow, slot, file, onUploading }: PhotoUpload) => {
      const compressed = await downscaleImage(file, 1600);
      onUploading?.(compressed);
      return api.uploadPhoto(ticketId, { workflow, slot, file: compressed });
    },
    onSuccess: (photo) => {
      queryClient.setQueryData<TicketDetail>(qk.tickets.detail(ticketId), (ticket) =>
        ticket ? withPhoto(ticket, photo) : ticket,
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: qk.tickets.detail(ticketId) });
    },
  });
}

export function useDeletePhoto(ticketId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (photoId: string) =>
      api.call(routes.tickets.deletePhoto, { params: { id: ticketId, photoId } }),
    onSuccess: (_ok, photoId) => {
      queryClient.setQueryData<TicketDetail>(qk.tickets.detail(ticketId), (ticket) =>
        ticket ? { ...ticket, photos: ticket.photos.filter((p) => p.id !== photoId) } : ticket,
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: qk.tickets.detail(ticketId) });
    },
  });
}

/** A photo's signed URL, made absolute so an <img> can load it. */
export function photoSrc(photo: Photo): string {
  return api.absoluteUrl(photo.url);
}

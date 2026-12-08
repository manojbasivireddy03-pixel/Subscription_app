import { useMutation } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';

/**
 * Ask the API to text a login code to this phone. The answer is the same for any number,
 * registered or not. In development a registered technician's code comes back too.
 */
export function useRequestOtp() {
  return useMutation({
    mutationFn: (phone: string) => api.call(routes.auth.requestOtp, { body: { phone } }),
  });
}

/** Exchange phone + code for a session. */
export function useVerifyOtp() {
  return useMutation({
    mutationFn: (input: { phone: string; code: string }) =>
      api.call(routes.auth.verifyOtp, { body: input }),
  });
}

/** Email and password sign-in. */
export function usePasswordLogin() {
  return useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      api.call(routes.auth.login, { body }),
  });
}

/** Set a new password with the token from a password email. */
export function useResetPassword() {
  return useMutation({
    mutationFn: (body: { token: string; password: string }) =>
      api.call(routes.auth.resetPassword, { body }),
  });
}

/** Ask for a "set a new password" email. The answer is the same for any email. */
export function useForgotPassword() {
  return useMutation({
    mutationFn: (email: string) => api.call(routes.auth.forgotPassword, { body: { email } }),
  });
}

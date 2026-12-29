// Only a missing response or a temporary server outage permits the offline workflow.
export function serviceUnavailable(status: number) {
  return status === 0 || [502, 503, 504].includes(status);
}

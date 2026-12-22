/**
 * Chave do advisory lock transacional do booking (R4 do Nico / ressalva G4):
 * dois POSTs simultâneos p/ o mesmo host+dia serializam na transação, então
 * a checagem de conflito do segundo enxerga a Activity do primeiro e devolve
 * 409 em vez de duplicar. Hosts/dias/orgs diferentes não se bloqueiam.
 */
export function bookingLockKey(organizationId: string, hostUserId: string, date: string): string {
  return `booking:${organizationId}:${hostUserId}:${date}`;
}

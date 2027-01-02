export {
  type AdminAccessContext,
  type AdminAccessDecision,
  adminRouteGuard,
  evaluateAdminAccess,
  requiredRolesForFloor,
} from './adminRouteGuard.js';
export {
  ADMIN_ROUTE_SURFACES,
  type AdminGuardLocation,
  type AdminRouteProbe,
  type AdminRouteSurface,
  getAdminRouteSurface,
  listAdminRouteGaps,
  listAdminSurfacesWithoutContractProbe,
} from './adminRouteSurfaces.js';

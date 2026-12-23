export interface LocalCalendarMeeting {
  localId: string;
  externalGoogleEventId: string;
  status: 'SCHEDULED' | 'CANCELLED';
}

export interface RemoteGoogleCalendarEvent {
  id: string;
  status: 'confirmed' | 'tentative' | 'cancelled';
}

export function reconcileGoogleCalendarDeletedEvents(params: {
  localMeetings: readonly LocalCalendarMeeting[];
  remoteEvents: readonly RemoteGoogleCalendarEvent[];
  /**
   * FIX-CALENDARIO-REUNIOES-4: só trate ausência como cancelamento quando a lista remota for
   * um snapshot COMPLETO (syncToken/paginação esgotada). Com lista parcial (upcoming, janela),
   * ausência é só "fora da janela" — antes marcava reuniões válidas como canceladas.
   */
  completeSnapshot?: boolean;
}): {
  cancelledLocalIds: string[];
  activeLocalIds: string[];
} {
  const remoteById = new Map<string, RemoteGoogleCalendarEvent>();
  for (const ev of params.remoteEvents) {
    remoteById.set(ev.id, ev);
  }

  const cancelledLocalIds: string[] = [];
  const activeLocalIds: string[] = [];

  for (const local of params.localMeetings) {
    if (local.status === 'CANCELLED') {
      continue;
    }
    const remote = remoteById.get(local.externalGoogleEventId);
    // Se o evento sumiu do Google Calendar ou foi marcado como cancelled quando o webhook estava expirado
    if (remote?.status === 'cancelled' || (!remote && params.completeSnapshot)) {
      cancelledLocalIds.push(local.localId);
    } else {
      activeLocalIds.push(local.localId);
    }
  }

  return { cancelledLocalIds, activeLocalIds };
}

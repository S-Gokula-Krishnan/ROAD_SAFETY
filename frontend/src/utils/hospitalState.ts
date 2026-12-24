import { HospitalDispatchStatus, IncidentHospitalState } from '../types';

export type HospitalReplyState =
  | 'SENT'
  | 'ACCEPTED'
  | 'BUSY'
  | 'STAND_DOWN'
  | 'NO_RESPONSE';

export function normalizeHospitalReplyState(
  status: HospitalDispatchStatus
): HospitalReplyState {
  if (status === 'ACCEPTED' || status === 'PREPARING' || status === 'READY') {
    return 'ACCEPTED';
  }
  if (status === 'BUSY') return 'BUSY';
  if (status === 'NO_RESPONSE') return 'NO_RESPONSE';
  if (status === 'STAND_DOWN') return 'STAND_DOWN';
  if (status === 'SENT') return 'SENT';
  return 'STAND_DOWN';
}

export function normalizeIncidentHospitalStates(
  states: IncidentHospitalState[],
  targetHospitalId?: string | null
): IncidentHospitalState[] {
  const accepted = states.find((state) =>
    ['ACCEPTED', 'PREPARING', 'READY'].includes(state.status)
  );
  const targetId = targetHospitalId && states.some((state) => state.hospitalId === targetHospitalId)
    ? targetHospitalId
    : accepted?.hospitalId;

  let keptAccepted = false;
  return states.map((state) => {
    const reply = normalizeHospitalReplyState(state.status);
    if (reply === 'BUSY' || reply === 'NO_RESPONSE') return state;
    if (reply === 'ACCEPTED') {
      if (!keptAccepted && (!targetId || state.hospitalId === targetId)) {
        keptAccepted = true;
        return { ...state, status: 'ACCEPTED' };
      }
      return { ...state, status: 'STAND_DOWN' };
    }
    if (reply === 'SENT') return state;
    return { ...state, status: 'STAND_DOWN' };
  });
}

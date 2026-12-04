export function inspectReceivers(parts, arrivals) {
  return parts.filter(part => part.kind === 'receiver').map(part => {
    const visits = arrivals.get(part.id) ?? [];
    const amplitude = visits.reduce((sum, visit) => sum + visit.amplitude, 0);
    const intensity = amplitude * amplitude;
    const hasOppositeSigns = visits.some(visit => visit.amplitude > 0) && visits.some(visit => visit.amplitude < 0);
    const cancelled = hasOppositeSigns && amplitude === 0;
    const passes = part.target === 'bright' ? visits.length > 0 && intensity >= part.threshold : cancelled;
    const state = cancelled ? 'cancelled' : visits.length === 0 ? 'unfed' : 'lit';
    return {id:part.id,target:part.target,threshold:part.threshold,visits,amplitude,intensity,cancelled,passes,state};
  });
}

export function complete(receivers) {
  return receivers.length > 0 && receivers.every(receiver => receiver.passes);
}

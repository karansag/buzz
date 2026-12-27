// The newest message of an agent that its open chat shows right now. A message
// to the agent takes the id with it, so that the hub knows what the owner had
// read when they answered. No entry: not known, and the hub does not guess.
const shown = new Map(); // agent -> message id

export const showing = (agent, id) => { if (id) shown.set(agent, id); else shown.delete(agent); };
export const seenIn = agent => (shown.has(agent) && !document.hidden ? shown.get(agent) : null);

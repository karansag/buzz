// Cards of the overview whose answer box is in use. Such a card stays, with its
// message and its reply target, whatever the hub says meanwhile: the words in
// the box are an answer to what the owner read there, and to nothing else.
import { useEffect, useRef, useState } from "preact/hooks";
import { readJSON, writeJSON } from "./storage.js";

const KEY = "agent-swarm:overview-answers";
// Each question has its own draft.
export const answerDraftKey = card => `agent-swarm:draft:${card.user}:${card.key}`;
// A tap on a button takes the focus away before it counts as a click.
const LET_GO_MS = 1000;

const filled = draft => !!(draft?.text || draft?.images?.length || draft?.reply);

/** `outbox`: a card also stays while its answer, or a recording for its box,
 * waits there. Returns { held: the cards, busy: whether the owner is at one of
 * them now, use(card, {here, words, done}) }. `done`: sent or closed. */
export function useHeldCards(outbox) {
  // Kept with their message: after a reload the hub may not send it any more.
  const [cards, setCards] = useState(() => readJSON(KEY, []));
  const [here, setHereNow] = useState(null); // the card that the owner is at
  const at = useRef(null);
  const setHere = key => { at.current = key; setHereNow(key); };
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const waits = card => filled(readJSON(answerDraftKey(card))) || outbox.some(i => i.into === answerDraftKey(card)
    || (!i.into && i.recipient === card.user && i.answers === card.key));
  const held = cards.filter(c => c.key === here || waits(c));
  useEffect(() => {
    if (held.length === cards.length) return;
    // Those of another tab stay in the storage.
    const gone = new Set(cards.filter(c => !held.includes(c)).map(c => c.key));
    writeJSON(KEY, readJSON(KEY, []).filter(c => !gone.has(c.key)));
    setCards(held);
  });
  const use = (card, { here: isHere, words, done }) => {
    if (isHere || words) setCards(list => {
      if (list.some(c => c.key === card.key)) return list;
      const { agent, earlier, ...kept } = card; // the agent as it is now comes from the state
      writeJSON(KEY, [...readJSON(KEY, []).filter(c => c.key !== card.key), kept]);
      return [...list, kept];
    });
    if (!isHere && at.current !== card.key) return; // another card's timer
    clearTimeout(timer.current);
    if (isHere) setHere(card.key);
    else if (done) setHere(null);
    else timer.current = setTimeout(() => setHere(null), LET_GO_MS);
  };
  return { held, busy: here !== null, use };
}

/** `cards` in the order they had, new ones at the end: nothing moves the box
 * under the owner's hand. */
export function inOldOrder(cards, order) {
  const at = new Map(order.map((key, i) => [key, i]));
  return cards.map((c, i) => [c, at.get(c.key) ?? order.length + i]).sort((a, b) => a[1] - b[1]).map(([c]) => c);
}

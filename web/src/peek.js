// What an agent's screen shows now, for the terminal view and the short
// screen beside an agent that needs the owner.
import { useEffect, useState } from "preact/hooks";
import { api } from "./api.js";
import { useLowBandwidth } from "./low-bandwidth.js";
import { PEEK_MS } from "./shared.js";
import { usePoll } from "./use-poll.js";

// A capture every 2 s while `open`. Low-bandwidth mode takes one snapshot
// when it opens, then one per refresh() or per line sent (sent()).
export function usePeek(user, open = true) {
  const [data, setData] = useState(null);
  const [asked, setAsked] = useState(0);
  const low = useLowBandwidth();
  useEffect(() => { setData(null); }, [user, open]);
  const look = async signal => {
    const { body } = await api(`/api/peek/${encodeURIComponent(user)}`, { signal });
    if (!signal.aborted && body) setData(body);
  };
  usePoll(look, open && !low ? PEEK_MS : null, [user]);
  useEffect(() => {
    if (!open || !low) return;
    const controller = new AbortController();
    look(controller.signal);
    return () => controller.abort();
  }, [user, open, low, asked]);
  const refresh = () => setAsked(n => n + 1);
  return { data, low, refresh, sent: () => { if (low) setTimeout(refresh, 400); } };
}

/* Votes on recordings, shared by every page. A browser makes itself one random id; nothing about the person is sent. */
(function (root) {
"use strict";
const URL_ = "https://crimeacs--poseidon-votes.us-east.modal.run";
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
let voter = store.get("poseidon-voter");
if (!/^[a-f0-9]{32}$/.test(voter || "")) { voter = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join(""); store.set("poseidon-voter", voter); }
let mine = {}; try { mine = JSON.parse(store.get("poseidon-votes")) || {}; } catch {}
const key = id => String(id).toLowerCase();
async function cast(id, vote, blind) {
  const r = await fetch(URL_ + "/vote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clip: key(id), voter, vote, blind: !!blind }), signal: AbortSignal.timeout(20000) });
  const data = await r.json().catch(() => ({})); if (!r.ok) throw Error(data.error || "Your vote didn’t reach us. Try again.");
  if (vote === "clear") delete mine[key(id)]; else mine[key(id)] = vote; store.set("poseidon-votes", JSON.stringify(mine));
  return data.tally;
}
async function tallies() { const r = await fetch(URL_ + "/tallies", { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw Error(r.status); return (await r.json()).clips; }
function say(t) {
  const n = t ? t.whale + t.not + t.unsure : 0; if (!n) return "";
  if (n === 1) return "One vote so far, for " + (t.whale ? "whale." : t.not ? "not a whale." : "not sure.");
  return `${n} votes: ${t.whale} whale, ${t.not} not a whale` + (t.unsure ? `, ${t.unsure} not sure.` : ".");
}
root.Votes = { cast, tallies, say, mine: id => mine[key(id)] };
})(window);

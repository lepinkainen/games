// Shared high score list: const hs = highScores("snake"); hs.setBoard(b); hs.offer({score, time}); hs.dismiss().
// A result is {score} (higher is better), {score: moves, time} (fewer is better) or {time} (faster is better).
// offer() returns true when the form is shown; its onSave option is called once the result is stored. Renders a "High scores" section at the bottom of <main>. Games stay playable when the API is down.
function highScores(initialBoard) {
  const TOP = 10;
  let board = initialBoard, entries = null, state = "loading", seq = 0, mine = -1, current = null, pending = null;

  const make = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  };

  const list = make("ol", { className: "hs-list" });
  const note = make("p", { className: "hs-note" });
  const input = make("input", {
    id: "hs-name", name: "initials", maxLength: 3, autocomplete: "off", spellcheck: false,
    autocapitalize: "characters", enterKeyHint: "done",
  });
  const save = make("button", { type: "submit" }, "Save");
  const skip = make("button", { type: "button" }, "Skip");
  const form = make("form", { className: "hs-form", hidden: true, noValidate: true },
    make("label", { htmlFor: "hs-name" }, "New high score! Initials (3 letters or digits)"),
    make("div", { className: "hs-row" }, input, save, skip));
  const msg = make("p", { className: "hs-msg", tabIndex: -1 });
  msg.setAttribute("aria-live", "polite");
  const section = make("section", { className: "hs" }, make("h2", {}, "High scores"), list, note, form, msg);
  document.querySelector("main").append(section);

  // games have document-level key handlers (WASD, P, 1-3, space, arrows); typing here must not reach them
  form.addEventListener("keydown", (e) => e.stopPropagation());

  try { input.value = localStorage.getItem("hs-name") || ""; } catch (e) {}
  input.addEventListener("input", () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3); });
  skip.addEventListener("click", () => { dismiss(); });
  form.addEventListener("submit", (e) => { e.preventDefault(); submit(); });

  const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  function render() {
    list.replaceChildren(...(entries || []).map((s, i) => {
      const li = make("li", { className: i === mine ? "me" : "" },
        make("span", { className: "hs-rank" }, i + 1),
        make("span", { className: "hs-name" }, s.name),
        make("span", { className: "hs-score" }, s.time === undefined ? s.score : s.score === undefined ? "" : `${s.score} moves`),
        make("span", { className: "hs-time" }, s.time === undefined ? "" : clock(s.time)));
      if (i === mine) li.setAttribute("aria-current", "true");
      return li;
    }));
    note.hidden = state === "ok" && entries.length > 0;
    note.textContent = state === "loading" ? "Loading..." : state === "fail" ? "High scores unavailable" : "No scores yet";
  }

  async function load() {
    const mySeq = ++seq, myBoard = board;
    state = "loading";
    entries = null;
    render();
    let next = null;
    try {
      const res = await fetch("/api/scores?board=" + encodeURIComponent(myBoard));
      const data = await res.json();
      if (res.ok && Array.isArray(data.scores)) next = data.scores;
    } catch (e) {}
    if (mySeq !== seq) return; // the board changed while this was in flight
    entries = next;
    state = next ? "ok" : "fail";
    render();
    if (pending && state === "ok") { const p = pending; pending = null; offer(p.result, p.opts); }
  }

  const qualifies = (r) => {
    if (entries.length < TOP) return true;
    const last = entries[TOP - 1];
    // ties go to the earlier entry, so the new result must be strictly better
    if (r.score === undefined) return r.time < last.time;
    return r.time === undefined ? r.score > last.score : r.score < last.score || (r.score === last.score && r.time < last.time);
  };

  function hideForm(had = form.contains(document.activeElement)) {
    form.hidden = true;
    if (had) msg.focus(); // keep keyboard users anchored
  }

  function dismiss() {
    current = pending = null;
    mine = -1;
    msg.textContent = "";
    hideForm();
    render();
  }

  function offer(result, opts = {}) {
    dismiss();
    if (state === "loading") { pending = { result, opts }; return false; }
    if (state !== "ok" || !qualifies(result)) return false;
    current = { board, score: result.score, time: result.time, onSave: opts.onSave, busy: false, sent: false };
    msg.textContent = "";
    form.hidden = false;
    form.scrollIntoView({ block: "nearest" });
    if (opts.focus) { input.focus(); input.select(); }
    return true;
  }

  async function submit() {
    const o = current;
    if (!o || o.busy || o.sent) return;
    if (!/^[A-Z0-9]{3}$/.test(input.value)) {
      msg.textContent = "Enter exactly 3 letters or digits.";
      return input.focus();
    }
    const had = form.contains(document.activeElement); // a disabled button drops focus
    o.busy = save.disabled = true;
    msg.textContent = "Saving...";
    let data = null, ok = false;
    try {
      const body = { board: o.board, name: input.value, score: o.score, time: o.time }; // JSON drops whichever is undefined
      const res = await fetch("/api/scores", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      data = await res.json().catch(() => null);
      ok = res.ok && data && Array.isArray(data.scores);
    } catch (e) {}
    o.busy = save.disabled = false;
    if (!ok) {
      if (had) save.focus();
      msg.textContent = (data && typeof data.error === "string" && data.error) || "Could not save. Try again.";
      return;
    }
    o.sent = true;
    try { localStorage.setItem("hs-name", input.value); } catch (e) {}
    if (o.board !== board) return; // the player moved on to another board
    seq++; // supersede any list load still in flight
    entries = data.scores;
    state = "ok";
    if (current === o) {
      mine = data.rank ? data.rank - 1 : -1;
      msg.textContent = data.rank ? `Saved! You are number ${data.rank}.` : "Saved, but it did not make the top 10.";
      hideForm(had);
      o.onSave?.();
    }
    render();
  }

  function setBoard(b) {
    if (b === board && state !== "fail") return;
    dismiss();
    board = b;
    load();
  }

  load();
  return { setBoard, offer, dismiss };
}

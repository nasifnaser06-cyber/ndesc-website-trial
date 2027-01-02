/* One registration page for every event. Nothing here belongs to a particular event: name, colour, passes and questions
   come from that event's own sheet. Everything from a sheet or a visitor is put on the page as text, never as HTML.
   Address: ?e=<short name in events.json>  or  ?e=<web app id> (shown as a preview until it is in events.json). */
(() => {
  "use strict";
  const main = () => document.getElementById("main");
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (k === "class") n.className = v; else n.setAttribute(k, v === true ? "" : v);
    }
    n.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false && x !== ""));
    return n;
  };
  const digits = (s) => String(s).replace(/[\u09E6-\u09EF]/g, (c) => c.charCodeAt(0) - 0x09e6);
  const phone = (s) => { let d = digits(s).replace(/\D/g, ""); if (d.startsWith("880")) d = d.slice(2); if (d.length === 10 && d[0] === "1") d = "0" + d; return d; };
  const trx = (s) => digits(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const PHONE = /^01[3-9]\d{8}$/;
  const tk = (n) => `${n.toLocaleString("en-IN")} Tk`;
  const bangla = (s) => (/[\u0980-\u09FF]/.test(s) ? "bn" : null);
  const store = { get: (k) => { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };

  let api = "", E = null, KEY = "", listed = false;
  const call = async (body) => (await fetch(api, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) })).json();

  const light = (hex) => { const l = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };

  function problem(title, text, retry) {
    main().replaceChildren(el("h1", {}, title), el("p", {}, text), retry && el("button", { class: "btn", type: "button", onclick: start }, "Try again"));
  }

  async function start() {
    const asked = (new URLSearchParams(location.search).get("e") || "").trim();
    let list = {};
    try { list = await (await fetch("events.json")).json(); } catch { /* treated as not listed */ }
    const own = Object.prototype.hasOwnProperty.call(list, asked.toLowerCase()) ? list[asked.toLowerCase()] : "";
    const id = own || asked;
    if (!/^[\w-]{20,}$/.test(id)) return problem("No event here", "This link is incomplete. Please open the full link the organisers gave you.");
    listed = Object.values(list).includes(id);
    api = `https://script.google.com/macros/s/${id}/exec`; KEY = "reg-" + id.slice(-12);
    try { E = await (await fetch(api)).json(); if (!E.ok || !E.event) throw 0; } catch { return problem("We couldn't open this event", "Check your internet and try again. If it keeps happening, tell the organisers.", true); }
    const c = E.event.colour, L = light(c), root = document.documentElement.style, white = 1.05 / (L + 0.05);
    root.setProperty("--c", c); root.setProperty("--on-c", white >= (L + 0.05) / 0.0565 ? "#fff" : "#14171a"); root.setProperty("--link", white >= 5.2 ? c : "#1b2430");
    document.title = E.event.name ? `Register: ${E.event.name}` : "Event registration";
    const done = store.get(KEY);
    done && done.regId ? showDone(done) : showForm();
  }

  function page(...kids) {
    const v = E.event;
    document.getElementById("app").replaceChildren(
      el("header", { class: "top" }, el("div", {}, v.logo && el("img", { src: v.logo, alt: "", onerror: (e) => e.target.remove() }), el("p", {}, v.organiser), el("h1", { lang: bangla(v.name) }, v.name || "Event registration"), v.tagline && el("p", {}, v.tagline),
        el("p", { class: "when" }, v.dates), el("p", {}, v.venue))),
      el("main", { id: "main", class: "wrap" },
        !listed && !E.test && el("p", { class: "note" }, el("strong", {}, "Preview only. "), "This event hasn't been approved yet. Please don't send money."),
        E.test && el("p", { class: "note" }, el("strong", {}, "This is a test page. "), "Nothing here is a real registration. Please don't send money."),
        ...kids,
        el("footer", {}, el("p", { class: "small" }, `Your details go to ${v.organiser || "the organisers"} and are used only for this event.`),
          el("p", { class: "small" }, v.email && el("a", { href: "mailto:" + v.email }, "Email the organisers"), v.email && v.website && " or ", v.website && el("a", { href: v.website, rel: "noopener noreferrer" }, "visit the event website")))));
  }

  // ------------------------------------------------------------ the form
  let n = 0;
  function field(name, label, control, { help, optional } = {}) {
    const id = "f" + ++n;
    control.id = id; control.name = name;
    if (help) control.setAttribute("aria-describedby", id + "h");
    return el("div", { class: "field", "data-field": name }, el("label", { for: id }, label, optional && el("span", { class: "opt" }, " (optional)")), help && el("p", { class: "small", id: id + "h" }, help), control);
  }
  const text = (type, props = {}) => el("input", { type, ...props });
  function radios(name, label, options, { help, optional, value } = {}) {
    return el("div", { class: "field", "data-field": name, role: "radiogroup", "aria-label": label }, el("span", { class: "q" }, label, optional && el("span", { class: "opt" }, " (optional)")), help && el("p", { class: "small" }, help),
      el("div", { class: "radios" }, options.map(([v, t]) => { const i = el("input", { type: "radio", name, value: v }); i.checked = v === value; return el("label", {}, i, t); })));
  }
  function question(q) {
    const name = "q:" + q.q, o = { help: q.help, optional: !q.required };
    if (q.type === "Yes or no") return radios(name, q.q, [["Yes", "Yes"], ["No", "No"]], o);
    if (q.type === "Choice") return q.choices.length <= 4 ? radios(name, q.q, q.choices.map((c) => [c, c]), o) : field(name, q.q, el("select", {}, el("option", { value: "" }, "Choose one"), q.choices.map((c) => el("option", { value: c }, c))), o);
    if (q.type === "Long text") return field(name, q.q, el("textarea", { maxlength: 1000 }), o);
    return field(name, q.q, text(q.type === "Phone" ? "tel" : "text", { maxlength: 200, inputmode: q.type === "Number" ? "decimal" : null, placeholder: q.type === "Phone" ? "01712345678" : null }), o);
  }

  function showForm() {
    const open = E.passes.filter((p) => !p.shut || p.team > 1);
    if (!E.open) return page(el("h2", {}, E.ready ? "Registration is closed" : "This page isn't ready yet"), el("p", {}, E.ready ? "The organisers aren't taking registrations right now." : "The organisers are still setting it up. Please come back soon."), E.ready && find());
    const saved = store.get(KEY + "-draft") || {};
    let pass = E.passes.find((p) => p.name === saved.pass && open.includes(p)) || (open.length === 1 ? open[0] : null);

    const box = el("div", { tabindex: "-1" }), rest = el("div"), send = el("button", { class: "btn wide", type: "submit" }, "Register");
    const form = el("form", { novalidate: true });
    const values = () => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v).trim()]));
    const keep = () => store.set(KEY + "-draft", { ...store.get(KEY + "-draft"), ...values() });
    const restore = (root, from) => { for (const i of root.querySelectorAll("input,select,textarea")) { if (from[i.name] === undefined || i.name === "hp_field") continue; if (i.type === "radio") i.checked = i.value === from[i.name]; else i.value = from[i.name]; } };

    const ticket = (p) => {
      const i = el("input", { type: "radio", name: "pass", value: p.name, disabled: !open.includes(p) }); i.checked = p === pass;
      i.addEventListener("change", () => { keep(); pass = p; draw(); });
      const who = p.team > 1 ? (p.perTeam ? `One price for a team of up to ${p.team}` : `Alone, or in a team of up to ${p.team}`) : "";
      const shut = p.shut === "full" ? "Full" : p.shut === "ended" ? "Ended" : "";
      return el("label", { class: "ticket" }, i, el("span", {}, el("b", {}, p.name), p.includes && el("span", { class: "small" }, p.includes), who && el("span", { class: "small" }, el("br"), who),
        p.lastDay && !p.shut && el("span", { class: "small" }, el("br"), `Until ${new Date(p.lastDay + "T00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`), shut && open.includes(p) && el("span", { class: "small" }, el("br"), "You can still join a team that has registered")),
        el("span", { class: "stub" }, el("b", {}, shut || (p.price ? tk(p.price) : "Free")), !shut && p.price > 0 && el("span", { class: "small" }, p.perTeam ? "per team" : "per person")));
    };

    function draw() {
      const from = { ...saved, ...store.get(KEY + "-draft") };
      if (!pass) { rest.replaceChildren(); send.hidden = true; return; }
      send.hidden = false; send.textContent = pass.price ? "Register and confirm payment" : "Register";
      const parts = [el("fieldset", {}, el("legend", {}, "Your details"),
        field("name", "Full name", text("text", { autocomplete: "name", maxlength: 80 })), field("phone", "Mobile number", text("tel", { autocomplete: "tel", placeholder: "01712345678" })),
        field("email", "Email", text("email", { autocomplete: "email", maxlength: 120 }), { help: "A copy of your pass is sent here." }),
        E.questions.filter((q) => !q.passes.length || q.passes.includes(pass.name)).map(question))];
      if (pass.team > 1) {
        const join = from.teaming === "join" || pass.shut;
        parts.push(el("fieldset", {}, el("legend", {}, "Your team"), !pass.shut && radios("teaming", "Has a teammate already registered?", [["new", pass.perTeam ? "No, I'm the first" : "No, or I'm alone"], ["join", "Yes, I have a team code"]], { value: join ? "join" : "new" }), join ? field("teamCode", "Team code", text("text", { class: "up", maxlength: 6, autocomplete: "off", placeholder: "K7Q2MD" })) : el("p", { class: "small" }, "You'll get a team code after registering. Share it with your teammates, who each register too.")));
      }
      if (pass.price) {
        const wallet = E.nagad && from.wallet === "Nagad" ? "Nagad" : "bKash", joining = pass.team > 1 && (from.teaming === "join" || pass.shut);
        parts.push(el("fieldset", {}, el("legend", {}, "Payment"), E.nagad && radios("wallet", "How are you paying?", [["bKash", "bKash"], ["Nagad", "Nagad"]], { value: wallet }),
          el("div", { class: "pay" }, joining && el("p", {}, el("strong", {}, pass.perTeam ? "Your team pays once. Please don't pay again. " : "Did your teammate pay for you? Then don't pay again. "), "Type the TrxID and the number from their payment below."),
            !(joining && pass.perTeam) && [el("p", { class: "big" }, "Send ", el("strong", {}, tk(pass.price)), " to ", el("strong", {}, wallet === "Nagad" ? E.nagad : E.bkash), ` (${wallet})`),
              el("ol", {}, el("li", {}, `Open ${wallet} and choose Send Money.`), el("li", {}, "Send exactly this amount to this number."), el("li", {}, "You'll get an SMS with a TrxID. Type it below.")),
              pass.team > 1 && !pass.perTeam && el("p", { class: "small" }, `Paying for teammates too? Send ${tk(pass.price * 2)} for two${pass.team > 2 ? `, ${tk(pass.price * 3)} for three` : ""}${pass.team > 3 ? " and so on" : ""}. Everyone then types the same TrxID and team code.`)]),
          field("trxId", "TrxID", text("text", { class: "up", autocomplete: "off", placeholder: "DK481HDVPG" })), field("sender", "Number the payment came from", text("tel", { placeholder: "01712345678" }))));
      }
      rest.replaceChildren(...parts);
      restore(rest, from);
      for (const r of rest.querySelectorAll("[name=teaming],[name=wallet]")) r.addEventListener("change", () => { const at = r.name, v = r.value; keep(); draw(); const again = [...rest.querySelectorAll(`[name=${at}]`)].find((x) => x.value === v); again && again.focus(); });
    }

    function showErrors(list) { // [[field name or "", text]]
      for (const x of form.querySelectorAll(".err")) x.remove();
      for (const x of form.querySelectorAll("[aria-invalid]")) x.removeAttribute("aria-invalid");
      box.className = list.length ? "errors" : "";
      box.replaceChildren(...(list.length ? [el("strong", {}, list.length === 1 ? "Please fix this:" : "Please fix these:"), el("ul", {}, list.map(([f, t]) => {
        const holder = f && [...form.querySelectorAll("[data-field]")].find((x) => x.dataset.field === f), c = holder && holder.querySelector("input,select,textarea");
        if (!c) return el("li", {}, t);
        c.setAttribute("aria-invalid", "true"); holder.append(el("p", { class: "err" }, t));
        return el("li", {}, el("a", { href: "#" + (c.id || ""), onclick: (e) => { e.preventDefault(); c.focus(); } }, t));
      }))] : []));
      if (list.length) box.focus();
    }

    form.append(el("div", { class: "trap", "aria-hidden": "true" }, el("label", {}, "Leave this empty", el("input", { type: "text", name: "hp_field", tabindex: "-1", autocomplete: "off" }))),
      el("fieldset", {}, el("legend", {}, "Choose your pass"), el("div", { class: "tickets" }, E.passes.map(ticket))), rest, box, send);
    form.addEventListener("input", keep);
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); keep();
      const v = values(), errs = [], answers = {};
      if (!v.name) errs.push(["name", "Enter your full name."]);
      if (!PHONE.test(phone(v.phone || ""))) errs.push(["phone", "Enter your 11-digit mobile number, like 01712345678."]);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email || "")) errs.push(["email", "Enter a valid email address."]);
      for (const q of E.questions.filter((q) => !q.passes.length || q.passes.includes(pass.name))) {
        const a = v["q:" + q.q] || ""; answers[q.q] = a;
        if (!a && q.required) errs.push(["q:" + q.q, `${q.q}: please answer this.`]);
        else if (a && q.type === "Number" && !/^-?\d+(\.\d+)?$/.test(digits(a).replace(/,/g, ""))) errs.push(["q:" + q.q, `${q.q}: enter a number.`]);
        else if (a && q.type === "Phone" && !PHONE.test(phone(a))) errs.push(["q:" + q.q, `${q.q}: enter an 11-digit mobile number.`]);
      }
      const joining = pass.team > 1 && (v.teaming === "join" || pass.shut);
      if (joining && !/^[A-Z0-9]{6}$/.test(trx(v.teamCode || ""))) errs.push(["teamCode", "Enter the 6-letter team code your teammate got."]);
      if (pass.price) {
        if (!/^[A-Z0-9]{8,12}$/.test(trx(v.trxId || ""))) errs.push(["trxId", "Enter the TrxID from the payment SMS. It has 8 to 12 letters and numbers."]);
        if (!PHONE.test(phone(v.sender || ""))) errs.push(["sender", "Enter the 11-digit number the payment came from."]);
      }
      showErrors(errs);
      if (errs.length) return;
      send.disabled = true; const was = send.textContent; send.textContent = "Sending...";
      try {
        const d = await call({ action: "register", pass: pass.name, name: v.name, email: v.email, phone: phone(v.phone), answers, teamCode: joining ? trx(v.teamCode) : "",
          wallet: pass.price ? v.wallet || "bKash" : "", trxId: pass.price ? trx(v.trxId) : "", sender: pass.price ? phone(v.sender) : "", hp_field: v.hp_field || "" });
        if (d.ok) { const r = { regId: d.regId, phone: phone(v.phone), status: d.status, teamCode: d.teamCode, newTeam: d.newTeam }; store.set(KEY, r); store.set(KEY + "-draft", null); return showDone(r); }
        showErrors((d.errors || [d.error || "Something went wrong. Please try again."]).map((t) => ["", t]));
      } catch { showErrors([["", "We couldn't reach the registration system. Your answers are still here. Check your internet and press the button again. Don't pay again."]]); }
      send.disabled = false; send.textContent = was;
    });
    page(form, find());
    draw();
  }

  // ------------------------------------------------------------ after registering
  const WAITS = [3, 5, 8, 12, 15, 20, 30];
  function showDone(r) {
    let stop = false, status = r.status, passes = [], n = 0, started = Date.now(), timer;
    const head = el("div", { role: "status", "aria-live": "polite" }), cards = el("div"), again = el("button", { class: "btn", type: "button", onclick: () => { again.hidden = true; n = 0; started = Date.now(); ask().then(next); } }, "Look again"); again.hidden = true;
    const say = (t, ...p) => head.replaceChildren(el("h2", {}, t), ...p.map((x) => el("p", {}, x)));
    const draw = () => passes.length ? say("You're registered", "Here is your pass. Download it now and keep it on your phone. A copy is on its way by email.")
      : status === "Verified" ? say("You're registered", "Getting your pass ready.")
      : status === "Needs review" ? say("We're checking your payment", "We couldn't match it automatically, so a person will check it, usually within a day. You don't need to pay again. Your pass will come by email.")
      : again.hidden ? say("We have your registration", "We're matching your payment now. Keep this page open and your pass will appear here, usually within a few minutes. Please don't pay again.")
      : say("Your payment hasn't shown up yet", "Please don't pay again. Your pass will come by email as soon as it's matched, or press Look again.");
    async function ask() {
      try { const d = await call({ action: "status", regId: r.regId, phone: r.phone }); if (d.ok) { status = d.status; if (d.passes && d.passes.length && !passes.length) { passes = d.passes; cards.replaceChildren(...passes.map(card)); } } } catch { /* the next check tries again */ }
      draw();
    }
    const next = () => { if (stop || passes.length) return; if (Date.now() - started > 15 * 60000) { again.hidden = false; return draw(); } timer = setTimeout(async () => { if (!document.hidden) await ask(); next(); }, WAITS[Math.min(n++, WAITS.length - 1)] * 1000); };
    const back = () => { if (!document.hidden && !passes.length && !stop) ask(); }; // straight back from the bKash app
    document.addEventListener("visibilitychange", back);
    page(head, cards, again, el("p", {}, "Registration number: ", el("strong", {}, r.regId)),
      r.teamCode && el("div", {}, el("p", {}, "Your team code"), el("p", { class: "code" }, r.teamCode), r.newTeam && el("p", { class: "small" }, "Send this to your teammates. Each of them registers and types it in.")),
      el("div", { class: "row" }, el("button", { class: "btn plain", type: "button", onclick: () => { stop = true; clearTimeout(timer); document.removeEventListener("visibilitychange", back); store.set(KEY, null); start(); scrollTo(0, 0); } }, "Register another person")));
    scrollTo(0, 0); draw(); ask().then(next);
  }

  /** The whole pass as one picture, so what people see is what they download. */
  function drawPass(p) {
    const W = 1080, H = 1480, cv = el("canvas", { width: W, height: H }), g = cv.getContext("2d"), fam = getComputedStyle(document.body).fontFamily, css = getComputedStyle(document.documentElement);
    const line = (t, y, size, weight, color) => { let s = size; const f = () => { g.font = `${weight} ${s}px ${fam}`; }; f(); while (g.measureText(t).width > W - 120 && s > 22) { s -= 2; f(); } while (g.measureText(t).width > W - 120 && t.length > 4) t = t.slice(0, -2).replace(/…$/, "") + "…"; g.fillStyle = color; g.fillText(t, W / 2, y); };
    const c = css.getPropertyValue("--c").trim(), on = css.getPropertyValue("--on-c").trim();
    g.textAlign = "center"; g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.fillStyle = c; g.fillRect(0, 0, W, 210);
    line(E.event.name, 98, 60, 800, on); line(`${E.event.dates}, ${E.event.venue}`, 162, 34, 600, on);
    const m = qrMatrix(p.code), cell = 33, left = (W - cell * 21) / 2, top = 282; g.fillStyle = "#000";
    m.forEach((row, r) => row.forEach((x, k) => { if (x) g.fillRect(left + k * cell, top + r * cell, cell, cell); }));
    g.strokeStyle = "#8a93a0"; g.lineWidth = 4; g.setLineDash([14, 14]); g.beginPath(); g.moveTo(40, 1050); g.lineTo(W - 40, 1050); g.stroke();
    line(p.participantId, 1146, 80, 800, "#1b2430"); line(p.name, 1222, 50, 700, "#1b2430"); line(p.pass, 1280, 38, 600, "#525d6b");
    (p.details || []).slice(0, 2).forEach((d, i) => line(`${d[0].replace(/[?:]+$/, "")}: ${d[1]}`, 1332 + i * 46, 32, 500, "#525d6b"));
    line(E.test ? "TEST. This is not a real pass." : "Show this at the entrance", 1440, 32, 600, E.test ? "#a3231c" : "#525d6b");
    return cv.toDataURL("image/png");
  }
  function card(p) {
    let src = ""; try { src = drawPass(p); } catch { /* shown below */ }
    if (!src) return el("p", {}, `Your pass is ready, ${p.participantId}, but this browser couldn't draw it. Use the one in your email.`);
    return el("div", { class: "pass" }, el("img", { src, width: 1080, height: 1480, alt: `Entry pass for ${p.name}, ${p.participantId}, with a QR code` }), el("a", { class: "btn wide", href: src, download: p.participantId + ".png" }, "Download pass"),
      el("p", { class: "small" }, "If nothing downloads, press and hold the picture and choose Save image. This can happen inside Facebook or Messenger."));
  }

  // ------------------------------------------------------------ find my pass
  const SENT = { sent: "We've emailed it again. Check your spam folder too.", queued: "It's in the queue and will be emailed soon.", failed: "We couldn't email it. Please contact the organisers.", recent: "It was sent recently. Check your spam folder, or try later." };
  function find() {
    const msg = el("p", { role: "status", "aria-live": "polite" }), cards = el("div"), paid = E.passes.some((p) => p.price), free = E.passes.some((p) => !p.price), go = el("button", { class: "btn plain", type: "submit" }, "Find my pass");
    const again = el("input", { type: "checkbox", name: "again" });
    const form = el("form", { novalidate: true }, field("fphone", "Mobile number", text("tel", { placeholder: "01712345678" })), paid && field("ftrx", free ? "TrxID, if you paid" : "TrxID", text("text", { class: "up", autocomplete: "off" })), free && field("femail", paid ? "Email, if your pass was free" : "Email", text("email")), el("label", { class: "tick" }, again, "Email it to me again"), go);
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); const f = new FormData(form), get = (k) => String(f.get(k) || "").trim();
      go.disabled = true; cards.replaceChildren(); msg.textContent = "Looking...";
      try {
        const d = await call({ action: "status", phone: phone(get("fphone")), trxId: trx(get("ftrx")), email: get("femail"), resend: again.checked });
        if (!d.ok) msg.textContent = d.error || "Not found.";
        else if (d.status === "Verified") { msg.textContent = `You're registered: ${d.participantId}. ${d.passes.length ? "" : "Your pass is in your email. "}${SENT[d.emailStatus] || ""}`; cards.replaceChildren(...d.passes.map(card)); }
        else msg.textContent = d.status === "Needs review" ? "A person is checking your payment. You don't need to pay again." : "We're still waiting for your payment to be matched. Please don't pay again.";
      } catch { msg.textContent = "We couldn't reach the registration system. Try again in a minute."; }
      go.disabled = false;
    });
    return el("section", { class: "find" }, el("h2", {}, "Already registered?"), form, msg, cards);
  }

  document.addEventListener("touchstart", () => {}, { passive: true }); // lets :active show on iPhones
  start();
})();

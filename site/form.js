// Where the bye and suggest pages send their answers: one Google Form with two questions,
// "What" (short answer) and "Details" (paragraph). Fill these in from the form's
// "Get pre-filled link" (the numbers after entry.). Nothing else is sent: no cookies, no ids,
// no analytics. Until the form exists, the pages say so instead of sending.
window.RECEIPTS_FORM = {
  action: "https://docs.google.com/forms/d/e/1FAIpQLSfgQJ8s8PLb7L3GEcoz7sre_BxwqPtz0DduoPVOJXJsz04hrQ/formResponse",
  what: "entry.1506383335",
  details: "entry.123515742",
};

window.sendToForm = function (what, details) {
  var f = window.RECEIPTS_FORM;
  if (!f.action || !f.what) return false;
  var body = new URLSearchParams();
  body.append(f.what, what);
  if (details) body.append(f.details, details);
  var ok = false;
  // sendBeacon survives the tab being closed straight after
  try { ok = navigator.sendBeacon(f.action, body); } catch (x) { ok = false; }
  if (!ok) { try { fetch(f.action, { method: "POST", mode: "no-cors", body: body, keepalive: true }); ok = true; } catch (x) { ok = false; } }
  return ok;
};

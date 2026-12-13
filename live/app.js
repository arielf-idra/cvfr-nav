// CVFR Nav live flight page (docs/research/live-sharing.md §4). Plain JS, no framework, no build.
// Reads one LiveShare record by name from CloudKit's public database (Web Services REST, the public
// API token — no CloudKit JS, no sign-in) every 15 s while the page is visible, its LiveChunks as
// their count grows, and draws them on MapKit JS — or, when MapKit JS cannot be used (no token,
// over the daily quota), on a plain background. Phase 1b: the share's photos (LiveSharePhoto records, by
// name) on the map, in the timeline, as a strip after landing and in a full-screen viewer.
//
// Honesty rules (CLAUDE.md): only received points are drawn; the aircraft moves only between two
// real points it has received, never beyond the last; a position that stopped coming is said
// ("Position not updating since 10:31"), never extrapolated; readings blank when stale.
(function () {
  "use strict";

  var W = window.CVFRLiveWire;
  var CFG = window.CVFR_LIVE_CONFIG || {};
  var POLL_S = Math.max(10, CFG.pollSeconds || 15);
  var WAIT_POLL_S = 60;          // a link not written yet (the phone offline): checked slower…
  var WAIT_GIVE_UP_S = 6 * 3600; // …and given up after this
  var GAP_S = 60;                // a gap in the points longer than this is drawn as a gap
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var DARK = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");

  var scriptBase = (function () {
    var s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/[^/]*$/, "") : "./";
  })();
  // The demo's photos are the page's own files (wire.js assetURL: else CloudKit's hosts only).
  W.allowAssetBase(scriptBase + "demo/");

  // ---------- words ----------

  var STR = {
    en: {
      dir: "ltr", other: "עברית", otherLang: "he",
      live: function (m) { return "Live · " + m + " delay"; },
      liveNow: "Live",
      notUpdatingPill: "Not updating", landedPill: "Flight log", endedPill: "Ended",
      ground: "On the ground", groundAt: function (p) { return "On the ground at " + p; },
      taxi: "Taxiing", taxiAt: function (p) { return "Taxiing at " + p; }, airborne: "Airborne", landed: "Landed",
      landedAt: function (p) { return "Landed at " + p; },
      // A share gone silent (12 h, or its final record from the app): owner, 2026-10-31 — never
      // "Flight ended", "landed" or "sharing ended".
      stopped: "Sharing stopped", stoppedPill: "Stopped",
      sharingEnded: "Flight sharing ended at ",
      flight: "Flight",
      plannedDest: function (p) { return "(planned " + p + ")"; },
      plannedFrom: function (p) { return "(planned from " + p + ")"; },
      divertedTo: function (p) { return "Diverted to " + p; },
      landedOffField: "Landed — not at an aerodrome",
      flightTo: function (p) { return "Flight to " + p; }, flightFrom: function (p) { return "Flight from " + p; },
      freeFlight: "Free flight",
      notUpdating: function (t) { return "Position not updating since " + t; },
      updatedNow: "Updated just now",
      updatedAgo: function (m) { return "Updated " + m + " ago"; },
      updatedAt: function (t) { return "Updated at " + t; },
      late: function (m) { return "positions " + m + " late"; },
      lateNone: "positions as they happen",
      altitude: "Altitude", gs: "Ground speed", eta: "ETA", est: "(est.)",
      to: function (p) { return "to " + p; },
      trk: "TRK", flown: "Flown", inAir: "In the air",
      events: "Timeline", takeoff: "Take-off", landing: "Landing", touchgo: "Touch-and-go",
      route: "Route", distance: "Distance", duration: "Air time", departed: "Departed", arrived: "Landed",
      notShared: "This flight is not shared (or the link is wrong).",
      notSharedYet: "Not shared yet — checking…",
      plannedEnded: "Planned flight · sharing ended at ",
      unavailable: "Live flights are not available at the moment.",
      unreachable: "Cannot reach the server — trying again.",
      plain: "Map unavailable — the flight on a plain background",
      demo: "Demo — a made-up flight",
      fit: "Show the whole flight",
      mapTypes: { standard: "Map", satellite: "Satellite", hybrid: "Both" }, mapTypeLabel: "Map type",
      footer: "For friends and family to follow along — positions are late and may be missing. Not for search and rescue.",
      by: "Shared from CVFR Nav",
      report: "Report this page",
      loading: "Loading the flight…",
      photos: "Photos", photo: "Photo", routeUpdated: "Route updated", resumed: "Sharing resumed",
      takenNear: function (p) { return "Taken near " + p; },
      notOnTrack: "Taken outside the flight's track — shown at its nearest point",
      close: "Close", prev: "Previous photo", next: "Next photo",
      photoAt: function (t) { return "Photo at " + t; },
      details: "Details", less: "Less",
      footShort: "Positions late · not for search and rescue",
      // No delay (owner, 2026-12-12: "Add zero delay"): never "late".
      footerNow: "For friends and family to follow along — positions may be missing. Not for search and rescue.",
      footShortNow: "Positions may be missing · not for search and rescue",
      logo: "CVFR Nav — get the app", logoSite: "CVFR Nav — the app's site",
      plannedPill: "Planned", notStarted: "Flight hasn't started yet",
      notStartedLate: "This planned flight has not started",
      plannedDeparture: "Planned departure", local: "(local)",
      inTime: function (t) { return "in " + t; },
      // A drive (owner, 2026-11-02: "he is clearly driving a car"): the phone on the ground away
      // from the field — the person, not the aircraft.
      drive: "Drive", driving: "Driving", awayFromAircraft: "Away from the aircraft",
      // On the ground away from any airfield, no recording (owner, 2026-11-05): no position sent.
      awayFromField: "Away from the airfield",
      parked: "The aircraft where it was left",
      // Airborne with the GPS lost (owner, 2026-11-29: "Yes"): no position sent, never one drawn.
      noPosition: "Airborne — position not available (GPS lost)",
      lastKnown: function (t) { return "Last position at " + t; },
      noPositionRow: "Position not available (GPS lost)",
    },
    he: {
      dir: "rtl", other: "English", otherLang: "en",
      live: function (m) { return "בשידור · באיחור של " + m; },
      liveNow: "בשידור",
      notUpdatingPill: "לא מתעדכן", landedPill: "סיכום טיסה", endedPill: "הסתיימה",
      ground: "על הקרקע", groundAt: function (p) { return "על הקרקע ב־" + p; },
      taxi: "בהסעה", taxiAt: function (p) { return "בהסעה ב־" + p; }, airborne: "באוויר", landed: "נחת",
      landedAt: function (p) { return "נחת ב־" + p; },
      stopped: "השיתוף הופסק", stoppedPill: "הופסק",
      sharingEnded: "שיתוף הטיסה הסתיים ב־",
      flight: "טיסה",
      plannedDest: function (p) { return "(היעד המתוכנן " + p + ")"; },
      plannedFrom: function (p) { return "(מתוכנן מ־" + p + ")"; },
      divertedTo: function (p) { return "הוסטה אל " + p; },
      landedOffField: "נחת — לא בשדה תעופה",
      flightTo: function (p) { return "טיסה אל " + p; }, flightFrom: function (p) { return "טיסה מ־" + p; },
      freeFlight: "טיסה חופשית",
      notUpdating: function (t) { return "המיקום אינו מתעדכן מאז " + t; },
      updatedNow: "עודכן כעת",
      updatedAgo: function (m) { return "עודכן לפני " + m; },
      updatedAt: function (t) { return "עודכן ב־" + t; },
      late: function (m) { return "המיקומים באיחור של " + m; },
      lateNone: "המיקומים בזמן אמת",
      altitude: "גובה", gs: "מהירות קרקע", eta: "הגעה", est: "(הערכה)",
      to: function (p) { return "ל־" + p; },
      trk: "TRK", flown: "עד כה", inAir: "באוויר",
      events: "ציר זמן", takeoff: "המראה", landing: "נחיתה", touchgo: "Touch-and-go",
      route: "נתיב", distance: "מרחק", duration: "זמן באוויר", departed: "המראה", arrived: "נחיתה",
      notShared: "הטיסה הזו אינה משותפת (או שהקישור שגוי).",
      notSharedYet: "עדיין לא שותפה — בודקים…",
      plannedEnded: "טיסה מתוכננת · השיתוף הסתיים ב־",
      unavailable: "מעקב טיסות אינו זמין כרגע.",
      unreachable: "אין חיבור לשרת — מנסה שוב.",
      plain: "המפה אינה זמינה — הטיסה על רקע ריק",
      demo: "הדגמה — טיסה מומצאת",
      fit: "הצגת כל הטיסה",
      mapTypes: { standard: "מפה", satellite: "לוויין", hybrid: "משולב" }, mapTypeLabel: "סוג מפה",
      footer: "למעקב של חברים ומשפחה — המיקומים מגיעים באיחור ועלולים להיות חסרים. לא לשימוש בחיפוש והצלה.",
      by: "שותף מ־CVFR Nav",
      report: "דיווח על הדף",
      loading: "טוען את הטיסה…",
      photos: "תמונות", photo: "תמונה", routeUpdated: "הנתיב עודכן", resumed: "השיתוף חודש",
      takenNear: function (p) { return "צולמה ליד " + p; },
      notOnTrack: "צולמה מחוץ למסלול הטיסה — מוצגת בנקודה הקרובה אליה",
      close: "סגירה", prev: "התמונה הקודמת", next: "התמונה הבאה",
      photoAt: function (t) { return "תמונה ב־" + t; },
      details: "פרטים", less: "פחות",
      footShort: "המיקומים באיחור · לא לחיפוש והצלה",
      footerNow: "למעקב של חברים ומשפחה — המיקומים עלולים להיות חסרים. לא לשימוש בחיפוש והצלה.",
      footShortNow: "המיקומים עלולים לחסור · לא לחיפוש והצלה",
      logo: "CVFR Nav — להורדת האפליקציה", logoSite: "CVFR Nav — אתר האפליקציה",
      plannedPill: "מתוכננת", notStarted: "הטיסה עוד לא התחילה",
      notStartedLate: "הטיסה המתוכננת לא התחילה",
      plannedDeparture: "המראה מתוכננת", local: "(שעון מקומי)",
      inTime: function (t) { return "בעוד " + t; },
      drive: "נסיעה", driving: "בנסיעה", awayFromAircraft: "רחוק מהמטוס",
      awayFromField: "מחוץ לשדה התעופה",
      parked: "המטוס במקום שבו נשאר",
      noPosition: "באוויר — המיקום אינו זמין (אבדן GPS)",
      lastKnown: function (t) { return "המיקום האחרון ב־" + t; },
      noPositionRow: "המיקום אינו זמין (אבדן GPS)",
    },
  };

  var params = new URLSearchParams(location.search);
  var lang = pickLanguage();
  var T = STR[lang];

  function pickLanguage() {
    var q = params.get("lang");
    if (q === "he" || q === "en") return q;
    try { var saved = localStorage.getItem("cvfr-live-lang"); if (saved === "he" || saved === "en") return saved; } catch (e) { /* none */ }
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "en"];
    for (var i = 0; i < list.length; i++) {
      var l = String(list[i]).toLowerCase();
      if (l.indexOf("he") === 0 || l.indexOf("iw") === 0) return "he";
      if (l.indexOf("en") === 0) return "en";
    }
    return "en";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  /// A number with its unit, left to right inside any text (CLAUDE.md: an LTR isolate).
  function u(text) { return '<bdi class="u" dir="ltr">' + esc(text) + "</bdi>"; }
  function minutesText(m) { return m + " min"; }
  function fmtInt(n) { return Math.round(n).toLocaleString("en-US"); }

  // ---------- the share's clock ----------

  /// The zone the flight's times are shown in: Israel's for Israel; for the US the record's zone
  /// (the departure's) with its abbreviation and UTC — "14:30 EDT (1830Z)" — or UTC alone.
  function zoneOf(share) {
    if (share.region === "il") return share.tz || "Asia/Jerusalem";
    return share.tz;
  }
  function clock(share, unixS) {
    var d = new Date(unixS * 1000);
    var zone = zoneOf(share);
    var z = pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + "Z";
    if (share.region === "us") {
      if (!zone) return z;
      var parts = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone, timeZoneName: "short" }).formatToParts(d);
      var h = part(parts, "hour"), m = part(parts, "minute"), n = part(parts, "timeZoneName");
      return h + ":" + m + " " + n + " (" + z + ")";
    }
    var p2 = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone }).formatToParts(d);
    return part(p2, "hour") + ":" + part(p2, "minute");
  }
  function part(parts, type) { for (var i = 0; i < parts.length; i++) if (parts[i].type === type) return parts[i].value; return ""; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function durationText(s) {
    var m = Math.round(s / 60);
    return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + pad(m % 60) + " min";
  }

  /// A place's name in the page's language, else its ident; US names always in English (owner,
  /// 2026-10-31). The app writes `en` only where it says more than the ident, `he` where known.
  function placeName(share, o) {
    if (!o) return "";
    if (share.region === "us" || lang === "en") return o.en || o.id || "";
    return o.he || o.id || "";
  }
  function routePlace(share, id) {
    for (var i = 0; i < share.route.length; i++) if (share.route[i].id === id) return placeName(share, share.route[i]);
    return id || "";
  }

  // ---------- geometry ----------

  var R_NM = 3440.065;
  function rad(d) { return d * Math.PI / 180; }
  function distNM(a, b) {
    var h = Math.pow(Math.sin(rad(b.lat - a.lat) / 2), 2) +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.pow(Math.sin(rad(b.lon - a.lon) / 2), 2);
    return 2 * Math.asin(Math.sqrt(h)) * R_NM;
  }
  function bearingTrue(a, b) {
    var y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
    var x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  /// The aircraft's heading on the map: the true bearing of the last real movement (≥ 30 m).
  function headingAt(points, i) {
    for (var j = i - 1; j >= 0 && j >= i - 6; j--) {
      if (distNM(points[j], points[i]) > 0.016) return bearingTrue(points[j], points[i]);
    }
    return null;
  }
  /// The trail cut where points are missing for longer than GAP_S: [{line, gapBefore}].
  function segments(points) {
    var out = [], cur = [];
    for (var i = 0; i < points.length; i++) {
      if (cur.length && points[i].t - cur[cur.length - 1].t > GAP_S) { out.push(cur); cur = []; }
      cur.push(points[i]);
    }
    if (cur.length) out.push(cur);
    return out;
  }
  function routeLine(route) {
    var line = [];
    for (var i = 0; i < route.length; i++) {
      if (i > 0) line = line.concat(route[i].via || []);
      line.push(route[i]);
    }
    return line;
  }

  // ---------- the server's clock ----------

  /// The page judges "not updating", "ended" and the countdown by the server's clock, not the
  /// viewer's (review 2026-10-31: a phone a few minutes off said "not updating" on a live flight).
  /// The skew comes from CloudKit's Date header when the browser lets the page read it, and is at
  /// least what a record modified "in the future" shows (the viewer's clock behind).
  var skewMs = 0;
  var SKEW_MAX_MS = 7 * 86400 * 1000;
  function now() { return Date.now() + skewMs; }
  function noteServerTime(ms, lowerBoundOnly) {
    if (typeof ms !== "number" || !isFinite(ms)) return;
    var s = ms - Date.now();
    if (Math.abs(s) > SKEW_MAX_MS) return;
    if (lowerBoundOnly) { if (s > skewMs) skewMs = s; } else skewMs = s;
  }

  // ---------- data sources ----------

  function cloudSource() {
    var token = CFG.cloudKitAPIToken;
    if (!token || /^CLOUDKIT_API_TOKEN$/.test(token)) return null;
    var url = "https://api.apple-cloudkit.com/database/1/" + encodeURIComponent(CFG.container) + "/" +
      encodeURIComponent(CFG.environment || "production") + "/public/records/lookup?ckAPIToken=" + encodeURIComponent(token);
    return {
      lookup: function (names) {
        return fetch(url, {
          method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
          body: JSON.stringify({ records: names.map(function (n) { return { recordName: n }; }) }),
        }).then(function (r) {
          // Exposed only when CloudKit lists it in Access-Control-Expose-Headers; null otherwise.
          var date = r.headers && r.headers.get("Date");
          if (date) noteServerTime(Date.parse(date) + 500, false);   // the header's whole second
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (!r.ok) { var e = new Error("CloudKit " + r.status); e.code = j.serverErrorCode || String(r.status); throw e; }
            return j.records || [];
          });
        });
      },
    };
  }

  /// ?demo= — the made-up flights in demo/ (tools/live/make_demo_fixture.py), replayed on the
  /// real clock and re-encoded in the wire format, so the page reads them exactly as CloudKit's.
  /// Modes: 1 / live (mid-flight), ground, lost (positions stopped), landed, gone, us (the US one),
  /// photos (the landed flight page with its three made-up photos; the live modes show those
  /// already taken), ended (the pilot's End sharing in the air: the flight page up to that moment),
  /// planned (a plan shared before its flight: the route and the departure, no position), stopped
  /// (a share gone silent, ended by the app: "Sharing stopped"), hidden (mid-flight with the home
  /// field hidden: never named — owner, 2026-10-31), trip / trip-landed (two links joined as one trip
  /// by trips.json: the second leg in the air, or landed — owner, 2026-11-01), drive (the US flight page
  /// with a made-up drive to the field before the take-off) and away (landed, then driving into town
  /// now: the car, the aircraft where it was left — owner, 2026-11-02: "he is clearly driving a car").
  function demoSource(mode) {
    var file = mode === "us" || mode === "us-landed" || mode === "drive" || mode === "away" || /^trip/.test(mode) ? "demo/records-us.json" : "demo/records.json";
    var loaded = fetch(scriptBase + file).then(function (r) { return r.json(); }).then(function (j) {
      var share = j.records[0], chunks = [], photoRecs = [];
      for (var i = 1; i < j.records.length; i++) {
        if (j.records[i].recordType === "LiveChunk") chunks.push(W.decodeChunk(j.records[i]));
        else if (j.records[i].recordType === "LiveSharePhoto") photoRecs.push(j.records[i]);
      }
      var all = W.mergePoints(chunks.concat([W.decodePoints(share.fields.recent.value)]));
      var events = W.decodeEvents(share.fields.events.value);
      var takeoff = events.filter(function (e) { return e.k === "takeoff"; })[0].t;
      var delay = share.fields.delayS.value;
      var status = j.status, startD;
      if (mode === "drive" || mode === "away") {
        var dd = demoDrive(mode, all, status);
        all = dd.all; status = dd.status; startD = dd.startD + delay;
        share = JSON.parse(JSON.stringify(share));
        share.fields.track.value = W.encodePoints(all);
        share.fields.startedAt.value = all[0].t * 1000;
      } else {
        startD = mode === "ground" ? all[0].t + delay + 150 :
          mode === "landed" || mode === "us-landed" || mode === "photos" ? Infinity : takeoff + delay + (mode === "us" ? 360 : 720);
      }
      return { share: share, all: all, events: events, status: status, photoRecs: mode === "away" ? [] : photoRecs,
        delay: delay, startD: startD, startR: Date.now() / 1000, endT: takeoff + 900 };
    });
    function f(v, type) { return { value: v, type: type }; }
    return {
      demo: true,
      lookup: function (names) {
        return loaded.then(function (d) {
          if (mode === "gone") return names.map(function (n) { return { recordName: n, serverErrorCode: "NOT_FOUND" }; });
          var nowR = Date.now() / 1000;
          if (/^trip/.test(mode)) return demoTrip(d, names, nowR, mode === "trip-landed");
          // ?demo=planned: the plan shared before the flight — the route, "Flight hasn't started
          // yet", the departure 2 h 15 min ahead (owner, 2026-10-31); no position.
          if (mode === "planned") {
            var ps = d.share.fields, prec = { recordName: "ls-" + shareID, recordType: "LiveShare", fields: {} };
            ["v", "title", "lang", "region", "tz", "delayS", "route", "callsign", "cardV"].forEach(function (k) { if (ps[k]) prec.fields[k] = ps[k]; });
            var shared = Math.round(nowR - 3600);
            prec.fields.startedAt = f(shared * 1000, "TIMESTAMP");
            prec.fields.status = f("planned", "STRING");
            prec.fields.statusSince = f(shared * 1000, "TIMESTAMP");
            prec.fields.plannedAt = f((Math.round(nowR / 300) * 300 + 8100) * 1000, "TIMESTAMP");
            prec.fields.recent = f("[]", "STRING");
            prec.fields.chunks = f(0, "INT64");
            prec.fields.events = f("[]", "STRING");
            prec.modified = { timestamp: shared * 1000 };
            return names.map(function (nm) { return nm === prec.recordName ? prec : { recordName: nm, serverErrorCode: "NOT_FOUND" }; });
          }
          var D = d.startD + (nowR - d.startR);
          var final = D - d.delay >= d.all[d.all.length - 1].t + 60;
          var shift = final ? Math.round(nowR - (d.all[d.all.length - 1].t + d.delay + 240)) : Math.round(nowR - D);
          if (final) D = d.all[d.all.length - 1].t + d.delay + 240;
          // ?demo=lost: no point for 5 min, the phone silent too ("not updating"); ?demo=nogps: the same
          // 5 min airborne with the GPS lost, the phone still confirming it (owner, 2026-11-29).
          var cut = D - d.delay - (mode === "lost" || mode === "nogps" ? 300 : 0);
          // ?demo=ended: the pilot's End sharing 15 min after the take-off, in the air; seen 4 min after.
          // ?demo=stopped: the same flight gone silent then, its final record written by the app (expiry).
          var endedEarly = mode === "ended" || mode === "stopped";
          if (endedEarly) { final = false; D = d.endT + d.delay + 240; shift = Math.round(nowR - D); cut = d.endT; }
          var pts = d.all.filter(function (p) { return p.t <= cut; }).map(function (p) {
            return { t: p.t + shift, lat: p.lat, lon: p.lon, alt: p.alt, gs: p.gs };
          });
          var sealed = Math.floor(pts.length / 120);
          var src = d.share.fields, rec = { recordName: d.share.recordName, recordType: "LiveShare", fields: {} };
          ["v", "title", "lang", "region", "tz", "delayS", "route", "callsign", "cardV"].forEach(function (k) { if (src[k]) rec.fields[k] = src[k]; });
          rec.fields.startedAt = f(src.startedAt.value + shift * 1000, "TIMESTAMP");
          var st = d.status.filter(function (s) { return s[0] <= cut; }).pop() || d.status[0];
          rec.fields.status = f(st[1], "STRING");
          rec.fields.statusSince = f((st[0] + shift) * 1000, "TIMESTAMP");
          if (st[2]) rec.fields.statusPlace = f(st[2], "STRING");
          var lp = pts[pts.length - 1], hd = headingAt(pts, pts.length - 1);
          rec.fields.last = f(JSON.stringify({ t: lp.t, lat: Math.round(lp.lat * 1e5), lon: Math.round(lp.lon * 1e5), alt: lp.alt, gs: lp.gs,
            trk: hd === null ? null : Math.round(hd), trkRef: "T" }), "STRING");
          rec.fields.chunks = f(sealed, "INT64");
          rec.fields.recent = f(W.encodePoints(pts.slice(sealed * 120)), "STRING");
          rec.fields.events = f(JSON.stringify(d.events.filter(function (e) { return e.t <= cut; }).map(function (e) {
            var o = { t: e.t + shift, k: e.k }; if (e.id) o.id = e.id; if (e.he) o.he = e.he; if (e.en) o.en = e.en; return o;
          })), "STRING");
          if (mode === "nogps" && st[1] === "airborne") {
            var evs = JSON.parse(rec.fields.events.value);
            evs.push({ t: lp.t, k: "gpslost", seen: Math.round(nowR - d.delay - 10) });
            rec.fields.events = f(JSON.stringify(evs), "STRING");
          }
          if (st[1] === "airborne" && !endedEarly) {
            var route = W.decodeRoute(src.route.value), passed = d.events.filter(function (e) { return e.k === "point" && e.t <= cut; }).length;
            var rest = route.slice(passed + 1), remaining = 0, from = lp;
            rest.forEach(function (p) { remaining += distNM(from, p); from = p; });
            if (lp.gs > 30 && rest.length) rec.fields.eta = f(Math.round((lp.t + remaining / lp.gs * 3600) * 1000), "TIMESTAMP");
          }
          if (final) {
            ["endedAt", "track", "distanceNM", "durationS"].forEach(function (k) { rec.fields[k] = src[k]; });
            rec.fields.endedAt = f(src.endedAt.value + shift * 1000, "TIMESTAMP");
            rec.fields.track = f(W.encodePoints(W.decodePoints(src.track.value).map(function (p) {
              return { t: p.t + shift, lat: p.lat, lon: p.lon, alt: p.alt, gs: p.gs };
            })), "STRING");
          }
          if (endedEarly) {
            rec.fields.endedAt = f((d.endT + d.delay + shift) * 1000, "TIMESTAMP");
            rec.fields.track = f(W.encodePoints(pts), "STRING");
            rec.fields.endedBy = f(mode === "stopped" ? "expiry" : "pilot", "STRING");
          }
          // ?demo=hidden: the departure is the hidden home field — written without a name, as the app does.
          if (mode === "hidden") {
            var hr = JSON.parse(rec.fields.route.value), home = hr[0].id;
            delete hr[0].id; delete hr[0].en; delete hr[0].he;
            rec.fields.route = f(JSON.stringify(hr), "STRING");
            rec.fields.title = f("", "STRING");
            rec.fields.events = f(JSON.stringify(JSON.parse(rec.fields.events.value).map(function (e) {
              if (e.id === home) { delete e.id; delete e.en; delete e.he; } return e;
            })), "STRING");
            if (rec.fields.statusPlace && rec.fields.statusPlace.value === home) delete rec.fields.statusPlace;
          }
          rec.modified = { timestamp: Math.round(((mode === "lost" ? cut + d.delay + 20 : D - (D % 20)) + shift) * 1000) };
          var byName = {};
          byName[rec.recordName] = rec;
          // The photos published by now (each the delay after it was taken), shifted as the points.
          var visiblePhotos = d.photoRecs.filter(function (p) { return final || p.fields.t.value / 1000 <= cut; });
          if (visiblePhotos.length) {
            rec.fields.photos = f(visiblePhotos.length, "INT64");
            rec.fields.photosV = f(visiblePhotos.length, "INT64");
          }
          visiblePhotos.forEach(function (p) {
            var copy = JSON.parse(JSON.stringify(p));
            copy.fields.t.value = p.fields.t.value + shift * 1000;
            ["image", "thumb"].forEach(function (k) { copy.fields[k].value.downloadURL = scriptBase + p.fields[k].value.downloadURL; });
            byName[p.recordName] = copy;
          });
          for (var n = 0; n < sealed; n++) {
            byName[d.share.recordName + "-" + n] = { recordName: d.share.recordName + "-" + n, recordType: "LiveChunk",
              fields: { v: f(1, "INT64"), points: f(W.encodePoints(pts.slice(n * 120, (n + 1) * 120)), "STRING") } };
          }
          return names.map(function (nm) {
            if (nm === "ls-" + shareID) return Object.assign({}, rec, { recordName: nm });
            var pm = nm.match(/-p(\d+)$/), pkey = pm && d.share.recordName + "-p" + pm[1];
            if (pm) return byName[pkey] ? Object.assign({}, byName[pkey], { recordName: nm }) : { recordName: nm, serverErrorCode: "NOT_FOUND" };
            var m = nm.match(/-(\d+)$/), key = m && d.share.recordName + "-" + m[1];
            return (key && byName[key]) ? Object.assign({}, byName[key], { recordName: nm }) : { recordName: nm, serverErrorCode: "NOT_FOUND" };
          });
        });
      },
    };
  }

  /// The demo's made-up drives (never a real place: roads drawn by hand near the demo's fields):
  /// drive — 9 min from 2.5 NM out to the field, two stops at lights, 20 min before the first point;
  /// away — 10 min after the landing, off the field into town at up to 35 kt, the page opened halfway.
  function demoDrive(mode, all, status) {
    function along(t0, legs) {
      var out = [], t = t0;
      for (var i = 0; i < legs.length - 1; i++) {
        var a = legs[i], b = legs[i + 1], kt = b.kt, nm = distNM(a, b), secs = Math.max(5, Math.round(nm / kt * 3600 / 5) * 5);
        for (var s = 0; s < secs; s += 5) {
          var g = s / secs;
          out.push({ t: t + s, lat: Math.round((a.lat + (b.lat - a.lat) * g) * 1e5) / 1e5, lon: Math.round((a.lon + (b.lon - a.lon) * g) * 1e5) / 1e5, alt: 90, gs: kt });
        }
        t += secs;
        for (var w = 0; w < (b.stop || 0); w += 5) out.push({ t: t + w, lat: b.lat, lon: b.lon, alt: 90, gs: 0 });
        t += b.stop || 0;
      }
      return out;
    }
    if (mode === "drive") {
      var f = all[0];
      var road = along(f.t - 20 * 60 - 9 * 60, [{ lat: 40.7605, lon: -73.3985 }, { lat: 40.7488, lon: -73.3990, kt: 42, stop: 30 },
        { lat: 40.7482, lon: -73.4125, kt: 38 }, { lat: 40.7338, lon: -73.4138, kt: 45, stop: 25 }, { lat: 40.7262, lon: -73.4101, kt: 30 },
        { lat: f.lat, lon: f.lon, kt: 12 }]);
      var last = road[road.length - 1], stand = [];
      for (var t = last.t + 5; t < f.t; t += 30) stand.push({ t: t, lat: f.lat, lon: f.lon, alt: f.alt, gs: 0 });
      return { all: road.concat(stand).concat(all), status: [[road[0].t, "ground", "KFRG"]].concat(status.slice(1)), startD: Infinity };
    }
    var e = all[all.length - 1], parked = [];
    for (var u = e.t + 30; u <= e.t + 600; u += 30) parked.push({ t: u, lat: e.lat, lon: e.lon, alt: e.alt, gs: 0 });
    var town = along(e.t + 630, [{ lat: e.lat, lon: e.lon }, { lat: 41.0702, lon: -73.7035, kt: 18 }, { lat: 41.0648, lon: -73.6905, kt: 35, stop: 30 },
      { lat: 41.0571, lon: -73.6780, kt: 32 }, { lat: 41.0532, lon: -73.6668, kt: 25 }]);
    var all2 = all.concat(parked).concat(town);
    return { all: all2, status: status.concat([[e.t + 630, "ground", "KHPN"]]), startD: town[Math.floor(town.length * 0.6)].t };
  }

  /// ?demo=trip / trip-landed (owner, 2026-11-01: a day's legs joined): two links of one trip — the
  /// US demo flight, ended by the pilot on the ground at its destination (as Alon's first leg was),
  /// then the same flight flown back after a 75-min stop: in the air now (trip), or landed (trip-landed).
  var DEMO_LEG2 = "DEMOdemoDEMOdemoDEMO01";
  function demoTrip(d, names, nowR, landedTrip) {
    function f(v, type) { return { value: v, type: type }; }
    var src = d.share.fields, delay = d.delay, pts = d.all, lastT = pts[pts.length - 1].t;
    var to = d.events.filter(function (e) { return e.k === "takeoff"; })[0];
    var ld = d.events.filter(function (e) { return e.k === "landing"; }).pop();
    var track = W.decodePoints(src.track.value), route = JSON.parse(src.route.value);
    // Leg 2 is leg 1 flown back: t → off2 + (ld.t − t), its take-off 6 min before the page opened
    // (2 h before, landed); leg 1's last point 75 min before leg 2's first.
    var off2 = Math.round(landedTrip ? d.startR - 7200 : d.startR - delay - 360);
    function rev(t) { return Math.round(off2 + (ld.t - t)); }
    var shift1 = rev(lastT) - 75 * 60 - lastT;
    var cut = landedTrip ? Infinity : nowR - delay;
    function moved(list, fn) { return list.map(function (p) { return { t: fn(p.t), lat: p.lat, lon: p.lon, alt: p.alt, gs: p.gs }; }); }
    function evText(list) { return JSON.stringify(list.map(function (e) { var o = { t: e.t, k: e.k }; ["id", "en", "he"].forEach(function (k) { if (e[k]) o[k] = e[k]; }); return o; })); }
    function record(id, o, legPts) {
      var name = W.shareRecordName(id), sealed = Math.floor(legPts.length / 120), lp = legPts[legPts.length - 1];
      var fields = { v: f(1, "INT64"), title: f(o.title, "STRING"), lang: src.lang, region: src.region, tz: src.tz, delayS: src.delayS,
        route: f(JSON.stringify(o.route), "STRING"), startedAt: f(o.startedAt * 1000, "TIMESTAMP"), status: f(o.status, "STRING"),
        statusSince: f(o.statusSince * 1000, "TIMESTAMP"), chunks: f(sealed, "INT64"), events: f(evText(o.events), "STRING"),
        recent: f(W.encodePoints(legPts.slice(sealed * 120)), "STRING"),
        last: f(JSON.stringify({ t: lp.t, lat: Math.round(lp.lat * 1e5), lon: Math.round(lp.lon * 1e5), alt: lp.alt, gs: lp.gs, trk: null, trkRef: "T" }), "STRING") };
      if (o.place) fields.statusPlace = f(o.place, "STRING");
      if (o.endedAt) {
        fields.endedAt = f(o.endedAt * 1000, "TIMESTAMP");
        fields.track = f(W.encodePoints(o.track), "STRING");
        fields.distanceNM = src.distanceNM; fields.durationS = src.durationS;
        if (o.endedBy) fields.endedBy = f(o.endedBy, "STRING");
      }
      var recs = {};
      recs[name] = { recordName: name, recordType: "LiveShare", fields: fields, modified: { timestamp: Math.min(nowR, lp.t + delay) * 1000 } };
      for (var n = 0; n < sealed; n++) {
        recs[W.chunkRecordName(id, n)] = { recordName: W.chunkRecordName(id, n), recordType: "LiveChunk",
          fields: { v: f(1, "INT64"), points: f(W.encodePoints(legPts.slice(n * 120, (n + 1) * 120)), "STRING") } };
      }
      return recs;
    }
    var p1 = moved(pts, function (t) { return t + shift1; });
    var leg1 = record(shareID, { title: src.title.value, route: route, startedAt: src.startedAt.value / 1000 + shift1,
      status: "ground", place: ld.id, statusSince: ld.t + shift1, endedAt: lastT + shift1 + delay, endedBy: "pilot",
      events: d.events.map(function (e) { return Object.assign({}, e, { t: e.t + shift1 }); }),
      track: moved(track, function (t) { return t + shift1; }) }, p1);
    var p2 = moved(pts.slice().reverse(), rev).filter(function (p) { return p.t <= cut; });
    var land2 = rev(to.t), done2 = p2.length === pts.length;
    var ev2 = [{ t: off2, k: "takeoff", id: ld.id, en: ld.en, he: ld.he }, { t: land2, k: "landing", id: to.id, en: to.en, he: to.he }]
      .filter(function (e) { return e.t <= cut; });
    var ends = src.title.value.split(" → ");
    var leg2 = record(DEMO_LEG2, { title: ends[1] + " → " + ends[0], route: route.slice().reverse().map(function (p) { var q = Object.assign({}, p); delete q.via; return q; }),
      startedAt: p2[0].t, status: land2 <= cut ? "landed" : off2 <= cut ? "airborne" : "ground", place: land2 <= cut ? to.id : off2 <= cut ? null : ld.id,
      statusSince: land2 <= cut ? land2 : off2 <= cut ? off2 : p2[0].t, endedAt: done2 ? p2[p2.length - 1].t + delay : null,
      events: ev2, track: moved(track.slice().reverse(), rev) }, p2);
    var byName = Object.assign({}, leg1, leg2);
    return names.map(function (nm) { return byName[nm] || { recordName: nm, serverErrorCode: "NOT_FOUND" }; });
  }

  // ---------- trips ----------

  /// The site's live/trips.json (owner, 2026-11-01: a day's legs joined — wire.js findTrip):
  /// loaded with ?v=<its hash> (config.js tripsV, stamped at publish by tools/live/write_config.py,
  /// as the page's other files), else with the minute. Missing, unreadable or slow (5 s): no trips,
  /// the link shown alone. ?demo=trip / trip-landed: the demo's own trip.
  var tripsLoaded = false;
  function loadTrips() {
    if (demoMode) return Promise.resolve(/^trip/.test(demoMode) ? [shareID, DEMO_LEG2] : null);
    var v = /^[0-9a-f]{6,40}$/.test(CFG.tripsV || "") ? "v=" + CFG.tripsV : "t=" + Math.floor(Date.now() / 60000);
    var timeout = new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 5000); });
    var got = fetch(scriptBase + "trips.json?" + v).then(function (r) { return r.ok ? r.text() : null; })
      .catch(function () { return null; });
    // This link's own entry, opened with this link (wire.js findTrip: no id in clear on the site).
    return Promise.race([got, timeout]).then(function (text) {
      if (!text && window.console) console.warn("live: trips.json not read — the link alone");
      return text ? W.findTrip(text, shareID) : null;
    });
  }

  // ---------- the id ----------

  var appEl = document.getElementById("app");
  var demoMode = params.get("demo");
  var shareID = appEl.getAttribute("data-id") || (location.pathname.match(/\/f\/([A-Za-z0-9_-]{22})\/?$/) || [])[1] || params.get("f");
  if (demoMode && !W.isShareID(shareID)) shareID = "DEMOdemoDEMOdemoDEMO00";
  var source = demoMode ? demoSource(demoMode) : cloudSource();

  // ---------- state ----------

  var share = null;            // the decoded LiveShare (a trip's: the joined one)
  var points = [];             // every received point, by time (a trip's: the status leg's)
  var problem = null;          // "unreachable" while the last lookup failed
  var timer = null, done = false, fitted = false;
  var shown = null;            // the aircraft's drawn position {lat, lon, hdg}
  var anim = null;
  var photoList = [];          // the share's photos (phase 1b), by time
  var photoLinkUsed = false;
  // A trip (the site's trips.json; owner, 2026-11-01): the links of one day's legs shown as one.
  var tripIDs = null;          // this link's trip, its links in order; null: the link alone
  var tripView = null;         // W.joinTrip of the legs; `share` is then its joined share
  var legState = {};           // id → {share, chunkPoints, points, photoList, photosKey, photosAt}
  var DETAILS_KEY = "cvfr-live-details";
  var detailsOpen = (function () {   // the card's details: ?details=1|0, the viewer's last choice, else closed on a phone
    if (params.get("details") === "1" || params.get("details") === "0") return params.get("details") === "1";
    try { var v = localStorage.getItem(DETAILS_KEY); if (v === "1") return true; if (v === "0") return false; } catch (e) { /* none */ }
    return window.innerWidth >= 760;
  })();

  // ---------- the map ----------

  var mapEl, renderer = null;
  // The map, the satellite picture or both (owner, 2026-11-01: "Can we have the sharing show either map
  // or satellite or combined?"); the viewer's choice kept on this browser; Both by default (owner,
  // 2026-11-03: "make both default instead of map").
  var MAP_TYPES = ["standard", "satellite", "hybrid"], MAP_TYPE_KEY = "cvfr-live-maptype";
  var mapType = (function () {
    try { var v = localStorage.getItem(MAP_TYPE_KEY); if (MAP_TYPES.indexOf(v) >= 0) return v; } catch (e) { /* none */ }
    return "hybrid";
  })();

  function colors() {
    var cs = getComputedStyle(document.documentElement);
    return { accent: cs.getPropertyValue("--accent").trim() || "#0a84ff", route: cs.getPropertyValue("--route").trim() || "#c026d3",
      faint: cs.getPropertyValue("--faint").trim() || "#8b95a7", drive: cs.getPropertyValue("--drive").trim() || "#6b7280",
      routeLine: cs.getPropertyValue("--route-line").trim() || "#5cc7e6", routeActive: cs.getPropertyValue("--route-active").trim() || "#db38db",
      routeEdge: cs.getPropertyValue("--route-edge").trim() || "#142133" };
  }

  /// The route's strokes in drawing order (the app's `ChartPalette.boldRoute` / `boldActive` / `boldRouteOutline`):
  /// every line's outline, then the light-blue lines, then the leg flown in magenta on top.
  /// `style`: the pilot's route line (owner, 2026-12-12; wire.js decodeRouteStyle) — the leg flown's colour and the
  /// width's scale, the outline's 3 px extra unchanged (the app's casing).
  function routeStrokes(routes, col, style) {
    var out = [], drawn = routes.filter(function (r) { return r.points.length > 1; });
    var w = 5 * (style ? style.scale : 1), active = style && style.colour !== "magenta" ? style.active : col.routeActive;
    drawn.forEach(function (r) { out.push({ points: r.points, color: col.routeEdge, width: w + 3 }); });
    drawn.forEach(function (r) { if (!r.active) out.push({ points: r.points, color: col.routeLine, width: w }); });
    drawn.forEach(function (r) { if (r.active) out.push({ points: r.points, color: active, width: w }); });
    return out;
  }

  var PLANE_PATH = "M16 2.5c1.1 0 1.8 1.2 1.8 2.6v7.4l10.4 6.1v2.8l-10.4-3.2v6.2l3 2.3v2.3L16 27.6l-4.8 1.4v-2.3l3-2.3v-6.2L3.8 21.4v-2.8l10.4-6.1V5.1c0-1.4.7-2.6 1.8-2.6z";
  // A car, side on (never turned with the track): the phone on a drive (owner, 2026-11-02).
  var CAR_SVG = '<svg class="car-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.2 11.2 6.9 7a2.2 2.2 0 0 1 2-1.4h6.2a2.2 2.2 0 0 1 2 1.4l1.7 4.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>' +
    '<rect x="3" y="10.8" width="18" height="6.4" rx="2.2" fill="currentColor"/><circle cx="7.6" cy="17.4" r="2.1" fill="currentColor"/>' +
    '<circle cx="16.4" cy="17.4" r="2.1" fill="currentColor"/></svg>';
  function aircraftElement() {
    var wrap = document.createElement("div");
    wrap.className = "anchor";
    wrap.innerHTML = '<div class="ac"><div class="glow"></div><svg class="plane" viewBox="0 0 32 32" aria-hidden="true">' +
      '<path fill="#0a84ff" stroke="#fff" stroke-width="1.4" stroke-linejoin="round" d="' + PLANE_PATH + '"/></svg>' +
      '<span class="car">' + CAR_SVG + "</span></div>";
    return wrap;
  }
  /// The live mark: the aircraft turned to its track — or, on a drive or a stand away from the
  /// field, the car: the phone's place, never the aircraft drawn where it is not.
  function setAircraftLook(el, hdg, stale, car) {
    var ac = el.querySelector(".ac");
    ac.classList.toggle("stale", !!stale);
    ac.classList.toggle("is-car", !!car);
    var svg = el.querySelector("svg.plane");
    svg.style.transform = hdg === null || hdg === undefined ? "none" : "rotate(" + hdg + "deg)";
  }
  /// The aircraft where the phone left the field (its last point there, a real one), small and grey
  /// while the live mark is the car.
  function parkedElement(hdg) {
    var wrap = document.createElement("div");
    wrap.className = "anchor";
    wrap.innerHTML = '<div class="parked" title="' + esc(T.parked) + '"><svg viewBox="0 0 32 32" aria-hidden="true" style="transform:' +
      (hdg === null || hdg === undefined ? "none" : "rotate(" + Math.round(hdg) + "deg)") + '"><path d="' + PLANE_PATH + '"/></svg></div>';
    return wrap;
  }
  /// A finished drive's car, halfway along it.
  function carMarkElement() {
    var wrap = document.createElement("div");
    wrap.className = "anchor";
    wrap.innerHTML = '<div class="carmark">' + CAR_SVG + "</div>";
    return wrap;
  }
  function waypointElement(text, next) {
    var wrap = document.createElement("div");
    wrap.className = "anchor";
    wrap.innerHTML = '<div class="wp' + (next ? " next" : "") + '"><i></i><span dir="auto"></span></div>';
    wrap.querySelector("span").textContent = text;
    return wrap;
  }

  /// A photo on the map: a small round thumbnail with a ring, at its place on the track; tapped,
  /// the viewer. Dashed ring: "time not on the track" (shown at the nearest real point).
  function photoElement(p, i) {
    var wrap = document.createElement("div");
    wrap.className = "anchor ph";
    // A balloon above its place, a tail and a dot on the spot: the track stays in sight.
    wrap.innerHTML = '<i class="ph-tail"></i><i class="ph-dot"></i>';
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ph-pin" + (p.onTrack ? "" : " off");
    b.setAttribute("aria-label", T.photoAt(clock(share, p.t)));
    var img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    img.src = p.thumbURL;
    b.appendChild(img);
    b.addEventListener("click", function (e) { e.stopPropagation(); openViewer(i); });
    wrap.appendChild(b);
    return wrap;
  }

  /// MapKit JS (Apple's CDN). Any failure — no token, unauthorized, over the daily quota, no
  /// script within 10 s — and the page draws on a plain background instead (the design's rule).
  function startMap(onReady) {
    var token = CFG.mapkitTokens && CFG.mapkitTokens[location.origin];
    if (!token || /^MAPKIT_JS_TOKEN/.test(token) || params.get("map") === "plain") { renderer = plainRenderer(); onReady(); return; }
    var settled = false;
    function fallback(why) {
      if (settled && renderer && renderer.kind === "plain") return;
      if (window.console) console.warn("live: map unavailable (" + why + ") — plain background");
      if (renderer && renderer.destroy) renderer.destroy();
      renderer = plainRenderer();
      settled = true;
      onReady();
    }
    window.cvfrMapkitReady = function () {
      if (settled) return;
      try {
        mapkit.init({ authorizationCallback: function (done) { done(token); }, language: lang });
        mapkit.addEventListener("error", function (e) { fallback(e && e.status); });
        renderer = mapkitRenderer();
        settled = true;
        onReady();
      } catch (e) { fallback(e && e.message); }
    };
    var s = document.createElement("script");
    s.src = "https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.core.js";
    s.crossOrigin = "anonymous";
    s.async = true;
    s.setAttribute("data-callback", "cvfrMapkitReady");
    s.setAttribute("data-libraries", "map,annotations,overlays");
    s.onerror = function () { fallback("script"); };
    document.head.appendChild(s);
    setTimeout(function () { if (!settled) fallback("timeout"); }, 10000);
  }

  function cardPadding() {
    var card = document.querySelector(".card");
    var wide = window.innerWidth >= 760;
    var r = card ? card.getBoundingClientRect() : { height: 0, width: 0 };
    var more = card && card.querySelector(".more");
    var h = r.height - (more ? more.getBoundingClientRect().height : 0);   // the map fits above the compact part
    var side = wide ? r.width + 40 : 28;
    return { top: renderer && renderer.kind === "plain" ? 110 : 76, bottom: wide ? 40 : Math.min(h, window.innerHeight * 0.6) + 28,
      left: wide && T.dir === "ltr" ? side : 28, right: wide && T.dir === "rtl" ? side : 28 };
  }

  function mapkitType(t) {
    var T_ = mapkit.Map.MapTypes;
    return t === "satellite" ? T_.Satellite : t === "hybrid" ? T_.Hybrid : T_.MutedStandard;
  }

  function mapkitRenderer() {
    var c = mapkit.Coordinate;
    var map = new mapkit.Map(mapEl, {
      showsCompass: mapkit.FeatureVisibility.Hidden, showsMapTypeControl: false, showsZoomControl: false,
      showsUserLocationControl: false, showsPointsOfInterest: false, isRotationEnabled: false,
      colorScheme: DARK && DARK.matches ? mapkit.Map.ColorSchemes.Dark : mapkit.Map.ColorSchemes.Light,
      mapType: mapkitType(mapType), padding: new mapkit.Padding(0, 0, 0, 0),
    });
    if (DARK && DARK.addEventListener) DARK.addEventListener("change", function () {
      map.colorScheme = DARK.matches ? mapkit.Map.ColorSchemes.Dark : mapkit.Map.ColorSchemes.Light;
    });
    var overlays = [], marks = [], acEl = aircraftElement(), ac = null, acShown = false, lastSig = null;
    function coord(p) { return new c(p.lat, p.lon); }
    return {
      kind: "mapkit",
      setType: function (t) { map.mapType = mapkitType(t); },
      draw: function (m) {
        var col = colors();
        // The overlays rebuilt only when what they draw changed (review 2026-11-03 perf M3: every
        // poll rebuilt every line and mark); the aircraft below moves on its own.
        var sig = drawSignature(m, col), same = sig === lastSig;
        lastSig = sig;
        if (!same) {
        map.removeOverlays(overlays); map.removeAnnotations(marks);
        overlays = []; marks = [];
        // The app's route (ForeFlight's look, owner 2026-11-03): a dark outline under the light-blue
        // route, the leg flown magenta over it.
        routeStrokes(m.routes, col, m.routeStyle).forEach(function (s) {
          overlays.push(new mapkit.PolylineOverlay(s.points.map(coord), { style: new mapkit.Style({
            strokeColor: s.color, strokeOpacity: 1, lineWidth: s.width, lineCap: "round", lineJoin: "round" }) }));
        });
        m.trail.forEach(function (piece) {
          // A drive: thin, dashed, grey — never the flight's colour (owner, 2026-11-02).
          overlays.push(new mapkit.PolylineOverlay(piece.points.map(coord), { style: new mapkit.Style(piece.drive ? {
            strokeColor: col.drive, strokeOpacity: 0.9, lineWidth: 2.5, lineCap: "round", lineJoin: "round", lineDash: [5, 6] } : {
            strokeColor: col.accent, strokeOpacity: piece.opacity, lineWidth: 4.5, lineCap: piece.gap ? "round" : "butt", lineJoin: "round",
            lineDash: piece.gap ? [3, 6] : [] }) }));
        });
        (m.cars || []).forEach(function (c) {
          marks.push(new mapkit.Annotation(coord(c), carMarkElement, { anchorOffset: new DOMPoint(0, 0), animates: false, calloutEnabled: false }));
        });
        if (m.parked) {
          var pk = new mapkit.Annotation(coord(m.parked), function () { return parkedElement(m.parked.hdg); }, { anchorOffset: new DOMPoint(0, 0), animates: false, calloutEnabled: false });
          pk.displayPriority = 950;
          marks.push(pk);
        }
        m.labels.forEach(function (l) {
          marks.push(new mapkit.Annotation(coord(l), function () { return waypointElement(l.text, l.next); }, { anchorOffset: new DOMPoint(0, 0), animates: false, calloutEnabled: false }));
        });
        m.photos.forEach(function (p, i) {
          var a = new mapkit.Annotation(coord(p), function () { return photoElement(p, i); }, { anchorOffset: new DOMPoint(0, 0), animates: false, calloutEnabled: false });
          a.displayPriority = 900;
          a.addEventListener("select", function () { a.selected = false; openViewer(i); });
          marks.push(a);
        });
        map.addOverlays(overlays);
        map.addAnnotations(marks);
        }
        if (m.aircraft) {
          if (!ac) {
            ac = new mapkit.Annotation(coord(m.aircraft), function () { return acEl; }, { anchorOffset: new DOMPoint(0, 0), animates: false, calloutEnabled: false });
            ac.displayPriority = 1000;
          }
          if (!acShown) { map.addAnnotation(ac); acShown = true; }
          setAircraftLook(acEl, m.aircraft.hdg, m.aircraft.stale, m.aircraft.car);
        } else if (ac && acShown) {
          map.removeAnnotation(ac); acShown = false;
        }
      },
      move: function (p) { if (ac) { ac.coordinate = coord(p); setAircraftLook(acEl, p.hdg, p.stale, p.car); } },
      fit: function (items, animate) {
        if (!items.length) return;
        var pad = cardPadding();
        var la = items.map(function (p) { return p.lat; }), lo = items.map(function (p) { return p.lon; });
        var n = Math.max.apply(null, la), s = Math.min.apply(null, la), e = Math.max.apply(null, lo), w = Math.min.apply(null, lo);
        var span = new mapkit.CoordinateSpan(Math.max(0.02, (n - s) * 1.15), Math.max(0.02, (e - w) * 1.15));
        map.padding = new mapkit.Padding(pad.top, pad.right, pad.bottom, pad.left);
        map.setRegionAnimated(new mapkit.CoordinateRegion(new c((n + s) / 2, (e + w) / 2), span), !!animate && !REDUCED);
      },
    };
  }

  /// The plain background: an equirectangular sketch scaled to the screen, the card's room left.
  function plainRenderer() {
    mapEl.classList.add("plain");
    mapEl.innerHTML = "";
    var note = document.createElement("div");
    note.className = "plain-note";
    note.textContent = T.plain;
    document.body.appendChild(note);
    var svgNS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(svgNS, "svg");
    mapEl.appendChild(svg);
    var layer = document.createElement("div");
    layer.style.cssText = "position:absolute;inset:0;pointer-events:none";
    mapEl.appendChild(layer);
    var acEl = aircraftElement();
    acEl.style.position = "absolute";
    var last = null, view = null;
    function project(p) {
      return { x: view.ox + (p.lon - view.lon0) * view.k * view.cos, y: view.oy - (p.lat - view.lat0) * view.k };
    }
    function setView(items) {
      var pad = cardPadding(), wpx = mapEl.clientWidth, hpx = mapEl.clientHeight;
      var la = items.map(function (p) { return p.lat; }), lo = items.map(function (p) { return p.lon; });
      var n = Math.max.apply(null, la), s = Math.min.apply(null, la), e = Math.max.apply(null, lo), w = Math.min.apply(null, lo);
      var cos = Math.cos(rad((n + s) / 2));
      var aw = Math.max(40, wpx - pad.left - pad.right), ah = Math.max(40, hpx - pad.top - pad.bottom);
      var k = Math.min(aw / Math.max(1e-4, (e - w) * cos), ah / Math.max(1e-4, n - s)) * 0.9;
      view = { k: k, cos: cos, lat0: (n + s) / 2, lon0: (e + w) / 2, ox: pad.left + aw / 2, oy: pad.top + ah / 2 };
    }
    function el(name, attrs) {
      var x = document.createElementNS(svgNS, name);
      for (var k in attrs) x.setAttribute(k, attrs[k]);
      return x;
    }
    function render() {
      if (!last || !view) return;
      var m = last, col = colors();
      svg.innerHTML = ""; layer.innerHTML = "";
      function pts(list) { return list.map(function (p) { var q = project(p); return q.x.toFixed(1) + "," + q.y.toFixed(1); }).join(" "); }
      routeStrokes(m.routes, col, m.routeStyle).forEach(function (s) {
        svg.appendChild(el("polyline", { points: pts(s.points), fill: "none", stroke: s.color, "stroke-width": s.width,
          "stroke-linecap": "round", "stroke-linejoin": "round" }));
      });
      m.trail.forEach(function (piece) {
        svg.appendChild(el("polyline", piece.drive ? { points: pts(piece.points), fill: "none", stroke: col.drive, "stroke-width": 2.5,
          "stroke-linecap": "round", "stroke-linejoin": "round", opacity: 0.9, "stroke-dasharray": "5 6" } : { points: pts(piece.points), fill: "none", stroke: col.accent, "stroke-width": 4.5,
          "stroke-linecap": piece.gap ? "round" : "butt", "stroke-linejoin": "round", opacity: piece.opacity, "stroke-dasharray": piece.gap ? "3 6" : "" }));
      });
      (m.cars || []).forEach(function (c) {
        var q = project(c), w = carMarkElement();
        w.style.cssText = "position:absolute;left:" + q.x + "px;top:" + q.y + "px";
        layer.appendChild(w);
      });
      if (m.parked) {
        var pq = project(m.parked), pw = parkedElement(m.parked.hdg);
        pw.style.cssText = "position:absolute;left:" + pq.x + "px;top:" + pq.y + "px";
        layer.appendChild(pw);
      }
      m.labels.forEach(function (l) {
        var q = project(l), w = waypointElement(l.text, l.next);
        w.style.cssText = "position:absolute;left:" + q.x + "px;top:" + q.y + "px";
        layer.appendChild(w);
      });
      m.photos.forEach(function (p, i) {
        var q = project(p), w = photoElement(p, i);
        w.style.cssText = "position:absolute;left:" + q.x + "px;top:" + q.y + "px";
        layer.appendChild(w);
      });
      if (m.aircraft) { layer.appendChild(acEl); if (shown) placeAircraft(shown); }
    }
    function placeAircraft(p) {
      if (!view) return;
      var q = project(p);
      acEl.style.left = q.x + "px"; acEl.style.top = q.y + "px";
      setAircraftLook(acEl, p.hdg, p.stale, p.car);
    }
    window.addEventListener("resize", function () { if (last) { setView(last.fitItems); render(); } });
    return {
      kind: "plain",
      draw: function (m) { last = m; if (!view) setView(m.fitItems); render(); },
      move: placeAircraft,
      fit: function (items) { if (last) { last.fitItems = items; setView(items); render(); } },
      destroy: function () { note.remove(); mapEl.classList.remove("plain"); mapEl.innerHTML = ""; },
    };
  }

  // ---------- the model drawn ----------

  // The state's rules are wire.js's (tested in tools/live/wire.test.js), on the share and the page's
  // clock. The flight page: the live part over — landed, or ended by the pilot (End sharing, owner
  // 2026-10-31: the link stays as the flight page up to that moment).
  function isLanded() { return W.isEnded(share); }
  function isEndedByPilot() { return W.endKind(share) === "pilot"; }
  /// Gone silent and ended by the app (`endedBy` "expiry"; owner, 2026-10-31): "Sharing stopped".
  function isStopped() { return W.endKind(share) === "expiry"; }
  /// Ended before the destination: the pilot's End sharing, or stopped.
  function isEndedEarly() { return isEndedByPilot() || isStopped(); }
  /// A plan shared before its flight (owner, 2026-10-31): the route and the planned departure, no
  /// position; 12 h past its departure time it says it has not started — never "cancelled".
  function isPlanned() { return W.isPlanned(share); }
  function isPlannedEnded() { return W.isPlannedEnded(share); }
  function isPlannedLate() { return W.isPlannedLate(share, now()); }
  function isExpired() { return W.isExpired(share, now()); }
  function isStale() { return W.isStale(share, now()); }
  /// Airborne, the position not available (owner, 2026-11-29): the open `gpslost`, while the phone
  /// still confirms it — null otherwise (gone silent too: "not updating", as before).
  function noPositionNow() {
    if (tripView && !tripView.legs[tripView.current].live) return null;
    var lost = W.noPosition(share);
    return lost && !isStale() && !isExpired() ? lost : null;
  }

  /// The trail as pieces whose opacity grows toward the present (the "fading past"), the gaps dashed;
  /// with `kinds` (wire.js trailKinds), a drive or a stand away from the field its own piece
  /// (`drive`: thin, dashed, grey — owner, 2026-11-02), a gap next to one never drawn as flown.
  /// The trail's pieces (wire.js trailPieces: the predicates tested there — review 2026-11-03
  /// testing M4).
  function trailPieces(list, solid, kinds) { return W.trailPieces(list, solid, kinds, GAP_S); }

  // ---------- drives (owner, 2026-11-02: "there are places where he is clearly driving a car") ----------

  /// The legs judged for drives: [{share, list (what is drawn), live}] — the share alone, or each
  /// leg of a trip with its own events, route and status place.
  function driveLegs() {
    if (tripView) return tripView.legs.map(function (l) { return { share: l.share, list: l.drawn, live: l.live }; });
    var landed = isLanded();
    return [{ share: share, list: landed && share.track.length > 1 ? share.track : points, live: !landed }];
  }
  var driveCache = { key: null, value: null };
  /// Per leg its kinds and drives; `away`: the live position away from the field (wire.js awayNow),
  /// on the leg still live — null when not, or once it is stale (no car claimed then either).
  function driveInfo() {
    var legs = driveLegs();
    var key = legs.map(function (l) {
      var n = l.list.length;
      return n + ":" + (n ? l.list[n - 1].t : 0) + ":" + l.share.events.length + ":" + l.share.status + ":" + l.share.statusPlace;
    }).join("|");
    if (driveCache.key !== key) {
      var per = legs.map(function (l) {
        var kinds = W.trailKinds(l.list, l.share);
        return { list: l.list, kinds: kinds, drives: W.drives(l.list, kinds), live: l.live, spans: W.privateDriveSpans(l.list, kinds, l.live) };
      });
      var away = null;
      per.forEach(function (l) { if (l.live) away = W.awayNow(l.list, l.kinds); });
      driveCache = { key: key, value: { legs: per, away: away } };
    }
    return driveCache.value;
  }
  /// The live position is the phone away from the field (a drive, or standing there): the car.
  function awayNow() {
    if (isLanded() || isPlanned() || isPlannedEnded() || isExpired()) return null;
    var away = driveInfo().away;
    // The app's own word (2026-11-05): away from any airfield, no position sent — the aircraft
    // where the phone left the field (the last point shown), no live mark, the readings blank.
    if (share.status === "away") {
      var li = lastShown(points);
      var parked = away && away.parked ? away.parked : li >= 0 ? { lat: points[li].lat, lon: points[li].lon, t: points[li].t } : null;
      return { moving: false, parked: parked, field: true };
    }
    return away;
  }
  /// The cars of the finished drives (halfway along each); the one in progress is the live car.
  function driveCars() {
    var spans = privateSpans();
    return W.driveCars(driveInfo().legs, isLanded()).filter(function (c) { return !keptBack(c, spans); });
  }
  /// The aircraft's last place on the field before the phone left it, with its heading there.
  function parkedMark(away) {
    if (!away || !away.parked) return null;
    var list = driveInfo().legs.filter(function (l) { return l.live; })[0];
    var i = list ? list.list.findIndex(function (p) { return p.t === away.parked.t; }) : -1;
    return { lat: away.parked.lat, lon: away.parked.lon, hdg: i > 0 ? headingAt(list.list, i) : null };
  }

  /// What a model draws, as a string: equal strings draw the same lines and marks.
  function drawSignature(m, col) {
    function line(list) {
      if (!list || !list.length) return "0";
      var a = list[0], b = list[list.length - 1];
      return list.length + ":" + a.lat + "," + a.lon + ":" + b.lat + "," + b.lon;
    }
    return JSON.stringify([col, m.routeStyle || null, m.routes.map(function (r) { return [line(r.points), r.active]; }),
      m.trail.map(function (p) { return [line(p.points), !!p.drive, p.opacity, !!p.gap]; }),
      (m.cars || []).map(function (c) { return [c.lat, c.lon]; }),
      m.parked ? [m.parked.lat, m.parked.lon, m.parked.hdg] : null,
      m.labels.map(function (l) { return [l.text, l.lat, l.lon, !!l.next]; }),
      m.photos.map(function (p) { return [p.t, p.lat, p.lon, p.thumbURL, p.onTrack]; })]);
  }

  // ---------- the ground away from the field kept back two days (owner, 2026-11-03, K3: "Show only after 48 hours") ----------
  // The whole stretch, standing or driving (2026-11-04, after Alon's nights off the field): wire.js isPrivateDrivePoint.
  function privateSpans() {
    var out = [];
    driveInfo().legs.forEach(function (l) { out = out.concat(l.spans); });
    return out;
  }
  function keptBack(p, spans) { return W.isPrivateDrivePoint(spans || privateSpans(), p, now() / 1000); }
  /// The trail without the points kept back (their kinds with them when they run beside it).
  function shownTrail(list, kinds) {
    var spans = privateSpans(), keep = [], k = [], aligned = kinds && kinds.length === list.length;
    list.forEach(function (p, i) { if (!keptBack(p, spans)) { keep.push(p); if (aligned) k.push(kinds[i]); } });
    return { list: keep, kinds: aligned ? k : kinds };
  }
  /// The live mark's point: the last one not kept back.
  function lastShown(list) {
    var spans = privateSpans();
    for (var i = list.length - 1; i >= 0; i--) if (!keptBack(list[i], spans)) return i;
    return -1;
  }

  /// The next point's circle in the pilot's colour (owner, 2026-12-12): `.wp.next i` reads --route-next.
  var routeNextShown = null;
  function applyRouteNext(style) {
    var hex = style && style.colour !== "magenta" ? style.active : "";
    if (hex === routeNextShown) return;
    routeNextShown = hex;
    if (hex) document.documentElement.style.setProperty("--route-next", hex);
    else document.documentElement.style.removeProperty("--route-next");
  }

  function model() {
    applyRouteNext(share && share.routeStyle);
    if (tripView) return tripModel();
    var landed = isLanded();
    var drawn = landed && share.track.length > 1 ? share.track : points;
    var route = routeLine(share.route);
    // The hidden home field (no name; owner, 2026-10-31) is drawn on the route, never labelled.
    // The route as the app draws it (owner, 2026-12-12: "not as in the app"): the leg flown magenta, the
    // rest light blue, the point ahead marked (wire.js activeLeg).
    var active = W.activeLeg(share), lines = [];
    if (active === null) lines = [{ points: route, active: false }];
    else {
      if (active > 0) lines.push({ points: routeLine(share.route.slice(0, active + 1)), active: false });
      if (active < share.route.length - 2) lines.push({ points: routeLine(share.route.slice(active + 1)), active: false });
      lines.push({ points: W.legLine(share.route, active), active: true });
    }
    var labels = share.route.map(function (p, i) { return { p: p, next: active !== null && i === active + 1 }; })
      .filter(function (x) { return !W.isNameless(x.p); })
      .map(function (x) { return { lat: x.p.lat, lon: x.p.lon, text: placeName(share, x.p), next: x.next }; });
    var aircraft = null, away = awayNow(), li = lastShown(points);
    // Away from the field (K3, 2026-11-04): no live mark at all — never where the phone is, the
    // status says it; the aircraft stays drawn where it was left (the parked mark).
    if (!landed && li >= 0 && !away) {
      var lp = points[li];
      aircraft = { lat: lp.lat, lon: lp.lon, hdg: headingAt(points, li), stale: isStale() || isExpired() || !!noPositionNow(), car: false };
    }
    var shownT = shownTrail(drawn, driveInfo().legs[0].kinds);
    drawn = shownT.list;
    var fitItems = landed || !points.length ? route.concat(drawn) : route.concat(drawn.slice(-1)).concat(drawn);
    if (!fitItems.length && share.last && !away && !keptBack(share.last)) fitItems = [share.last];
    return { routes: lines, routeStyle: share.routeStyle, trail: trailPieces(drawn, landed, shownT.kinds), labels: labels, aircraft: aircraft,
      fitItems: fitItems, photos: photoList, cars: driveCars(), parked: parkedMark(away) };
  }

  /// A trip (trips.json; owner, 2026-11-01): every leg's route (the same one once) and track, each
  /// track its own line — the time between two legs never joined by one; a finished leg drawn whole,
  /// the aircraft only on the leg still live (wire.js joinTrip decides which).
  function tripModel() {
    var routes = [], seen = {}, labels = [], named = {}, trail = [], fitItems = [], info = driveInfo();
    tripView.legs.forEach(function (l, li) {
      var line = routeLine(l.share.route);
      var key = line.map(function (p) { return p.lat.toFixed(5) + "," + p.lon.toFixed(5); }).join(";");
      if (line.length > 1 && !seen[key]) { seen[key] = true; routes.push({ points: line, active: false }); fitItems = fitItems.concat(line); }
      l.share.route.forEach(function (p) {
        if (W.isNameless(p)) return;   // the hidden home field: drawn on the route, never labelled
        var text = placeName(l.share, p), k = text + "@" + p.lat.toFixed(4) + "," + p.lon.toFixed(4);
        if (!named[k]) { named[k] = true; labels.push({ lat: p.lat, lon: p.lon, text: text }); }
      });
      var shownL = shownTrail(l.drawn, info.legs[li].kinds);
      trail = trail.concat(trailPieces(shownL.list, l.finished || W.isEnded(l.share), shownL.kinds));
      fitItems = fitItems.concat(shownL.list);
    });
    var aircraft = null, away = awayNow(), lastI = lastShown(points);
    if (!isLanded() && lastI >= 0 && !away) {
      var lp = points[lastI];
      aircraft = { lat: lp.lat, lon: lp.lon, hdg: headingAt(points, lastI), stale: isStale() || isExpired() || !!noPositionNow(), car: false };
    }
    if (!fitItems.length && share.last && !away && !keptBack(share.last)) fitItems = [share.last];
    return { routes: routes, trail: trail, labels: labels, aircraft: aircraft, fitItems: fitItems, photos: photoList,
      cars: driveCars(), parked: parkedMark(away) };
  }

  /// The aircraft glides along the newly received REAL points to the last one, over the poll
  /// interval (at most) — never past the last point received. Reduced motion: it jumps.
  function moveAircraft(target, newPoints) {
    if (!renderer) return;
    if (anim) { cancelAnimationFrame(anim.id); anim = null; }
    var path = [];
    if (shown && newPoints.length && !REDUCED && !target.stale) {
      path = [{ lat: shown.lat, lon: shown.lon }].concat(newPoints);
    }
    if (path.length < 2 || distNM(path[0], path[path.length - 1]) > 30) {
      shown = target; renderer.move(target); return;
    }
    var lengths = [0];
    for (var i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + distNM(path[i - 1], path[i]));
    var total = lengths[lengths.length - 1];
    if (total < 0.005) { shown = target; renderer.move(target); return; }
    var ms = Math.min(POLL_S, 12) * 1000, start = performance.now();
    function step(now) {
      var f = Math.min(1, (now - start) / ms), d = f * total, j = 1;
      while (j < lengths.length - 1 && lengths[j] < d) j++;
      var a = path[j - 1], b = path[j], seg = lengths[j] - lengths[j - 1], g = seg ? (d - lengths[j - 1]) / seg : 1;
      var p = { lat: a.lat + (b.lat - a.lat) * g, lon: a.lon + (b.lon - a.lon) * g,
        hdg: seg > 0.016 ? bearingTrue(a, b) : (shown && shown.hdg), stale: false, car: target.car };
      shown = p; renderer.move(p);
      if (f < 1) anim = { id: requestAnimationFrame(step) }; else { anim = null; shown = target; renderer.move(target); }
    }
    anim = { id: requestAnimationFrame(step) };
  }

  // ---------- the card ----------

  var ICON_PLANE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>';

  var ICON_AIRPORT = '<svg class="apt" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M4.2 11.8 11.8 4.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

  function statusChip() {
    if (isPlanned()) return '<span class="chip' + (isPlannedLate() ? " ended" : "") + '">' + esc(isPlannedLate() ? T.notStartedLate : T.notStarted) + "</span>";
    if (isPlannedEnded()) return '<span class="chip ended">' + esc(T.plannedEnded) + u(clock(share, share.endedAt / 1000)) + "</span>";
    if (isExpired() || isStopped()) return '<span class="chip ended">' + esc(T.stopped) + "</span>";
    // Ended by the pilot: when they ended it (the page's end less the delay), never "landed".
    if (isEndedByPilot()) return '<span class="chip ended">' + esc(T.sharingEnded) + u(clock(share, share.endedAt / 1000 - share.delayS)) + "</span>";
    var place = share.statusPlace ? routePlace(share, share.statusPlace) : "";
    if (share.status === "landed") {
      var offField = !place && W.isOffFieldLanding(points, lastEvent("landing"));
      return '<span class="chip landed">' + ICON_PLANE + '<span dir="auto">' + esc(place ? T.landedAt(place) : offField ? T.landedOffField : T.landed) + "</span></span>";
    }
    var lost = share.status === "airborne" ? noPositionNow() : null;
    if (lost) {
      var lastT = share.last ? share.last.t : lost.since;
      return '<span class="chip airborne nopos">' + ICON_PLANE + esc(T.noPosition) + "</span>" +
        '<span class="nopos-last">' + esc(T.lastKnown("")) + u(clock(share, lastT)) + "</span>";
    }
    if (share.status === "airborne") return '<span class="chip airborne">' + ICON_PLANE + esc(T.airborne) + "</span>";
    // The phone away from the field (owner, 2026-11-02): the aircraft on the ground, the person
    // driving or away from it — never "Taxiing" for a car.
    var away = awayNow();
    if (away) return '<span class="chip away"><span dir="auto">' + esc(place ? T.groundAt(place) : T.ground) + "</span>" +
      '<span class="away-what">' + CAR_SVG + '<span dir="auto">' + esc(away.field ? T.awayFromField : away.moving ? T.driving : T.awayFromAircraft) + "</span></span></span>";
    if (share.status === "taxi") return '<span class="chip"><span dir="auto">' + esc(place ? T.taxiAt(place) : T.taxi) + "</span></span>";
    return '<span class="chip"><span dir="auto">' + esc(place ? T.groundAt(place) : T.ground) + "</span></span>";
  }

  /// The share's title, else the route's ends in the page's language — the hidden home field never
  /// named (owner, 2026-10-31: "Hide the name too"): "Flight to Megiddo", "Flight from Megiddo".
  function heading() {
    // Diverted (wire.js settleShare): "Diverted to X (planned Y)", both by their names in the
    // page's language, each isolated (FSI…PDI, a <bdi>) so an ident never reorders the line
    // (review 2026-11-03 UX M9).
    if (share.divertedFrom) {
      var ld = lastEvent("landing");
      var at = ld && !W.isNameless(ld) ? placeName(share, ld) || routePlace(share, ld.id) : routePlace(share, share.statusPlace);
      if (at) return T.divertedTo(isolate(at)) + " " + T.plannedDest(isolate(routePlace(share, share.divertedFrom)));
    }
    // Taken off elsewhere than the plan's first point (owner, 2026-12-12: "LLHA → LLIB" flown from LLHZ): the real
    // field first, the plan's in brackets — never the plan's as where the flight left from.
    var dep = W.departedFrom(share);
    if (dep) {
      var to = W.routeEnds(share);
      var planned = T.plannedFrom(isolate(routePlace(share, share.route[0].id)));
      return to && to.to ? isolate(placeName(share, dep)) + " → " + isolate(placeName(share, to.to)) + " " + planned
        : T.flightFrom(isolate(placeName(share, dep))) + " " + planned;
    }
    if (share.title) return share.title;
    var ends = W.routeEnds(share);
    if (!ends) return T.freeFlight;
    if (ends.from && ends.to) return placeName(share, ends.from) + " → " + placeName(share, ends.to);
    if (ends.to) return T.flightTo(placeName(share, ends.to));
    if (ends.from) return T.flightFrom(placeName(share, ends.from));
    return T.flight;
  }
  function isolate(text) { return "\u2068" + text + "\u2069"; }
  function titleHTML(text) {
    return esc(text).replace(/\s(→|->)\s/g, ' <span class="arrow">→</span> ');
  }

  function updatedLine() {
    var out = "";
    if (share.modifiedAt) {
      var ago = Math.max(0, Math.round((now() - share.modifiedAt) / 60000));
      out = ago < 1 ? T.updatedNow : ago < 60 ? T.updatedAgo(u(minutesText(ago))) : T.updatedAt(u(clock(share, share.modifiedAt / 1000)));
    }
    // No delay (owner, 2026-12-12: "Add zero delay"): "as they happen", never "0 min late".
    if (!isLanded() && !isExpired() && !isPlanned()) out += (out ? " · " : "") + (share.delayS > 0 ? T.late(u(minutesText(Math.round(share.delayS / 60)))) : esc(T.lateNone));
    return out;
  }

  /// Before the flight: the planned departure in the flight's zone ("10:30 (local)"; the US with
  /// its zone and UTC), counting down within 24 h ("in 2 h 15 min").
  function plannedStats() {
    if (share.plannedAt === null) return "";
    var at = share.plannedAt / 1000, text = clock(share, at), main = text.split(" ")[0], rest = text.slice(main.length).trim();
    var left = at - now() / 1000, sub = rest ? u(rest) : esc(T.local);
    if (left > 0 && left <= 24 * 3600 && !isPlannedLate()) sub += " · " + esc(T.inTime("")) + u(durationText(Math.max(60, left)));
    return '<div class="stats">' + stat(T.plannedDeparture, main, "", sub) + "</div>";
  }

  function stat(k, v, unit, sub, blank) {
    return '<div class="stat' + (blank ? " blank" : "") + '"><div class="k">' + esc(k) + '</div><div class="v"><bdi class="u" dir="ltr">' +
      esc(v) + (unit ? "<small>" + esc(unit) + "</small>" : "") + "</bdi></div>" + (sub ? '<div class="s">' + sub + "</div>" : "") + "</div>";
  }

  function liveStats() {
    // Away from the field the readings are the phone's in a car, not the aircraft's: blank.
    var l = share.last, stale = isStale() || isExpired() || !!awayNow() || !!noPositionNow();
    var html = '<div class="stats">';
    var alt = !stale && l && l.alt !== null ? fmtInt(l.alt) : "—";
    html += stat(T.altitude, alt, alt === "—" ? "" : " ft", "", alt === "—");
    var gs = !stale && l && l.gs !== null ? String(l.gs) : "—";
    html += stat(T.gs, gs, gs === "—" ? "" : " kt", "", gs === "—");
    var showEta = !stale && share.status === "airborne" && share.eta && share.route.length > 1;
    var etaText = showEta ? clock(share, share.eta / 1000) : "—";
    var etaMain = showEta ? etaText.split(" ")[0] : "—";
    var etaRest = showEta ? etaText.slice(etaMain.length).trim() : "";
    html += stat(T.eta, etaMain, "", showEta ? esc(T.est) + (etaRest ? " " + u(etaRest) : "") : "", !showEta);
    return html + "</div>";
  }
  /// The expanded part's smaller readings: the track, the distance flown, the time in the air, the ETA's destination.
  function liveMinor() {
    var l = share.last, stale = isStale() || isExpired() || !!awayNow() || !!noPositionNow();
    var minor = [];
    // A trip: the ETA is the live leg's, to its own destination.
    var etaRoute = tripView ? tripView.legs[tripView.current].share.route : share.route;
    var destPoint = etaRoute.length ? etaRoute[etaRoute.length - 1] : null;
    if (!stale && share.status === "airborne" && share.eta && share.route.length > 1 && destPoint) {
      minor.push(esc(T.eta) + " <b>" + u(clock(share, share.eta / 1000)) + "</b> " + esc(T.est) + ' <b dir="auto">' + esc(T.to(placeName(share, destPoint))) + "</b>");
    }
    if (!stale && l && l.trk !== null) minor.push(esc(T.trk) + " <b>" + u(pad3(l.trk) + "°" + l.trkRef) + "</b>");
    // A trip: the day's totals — every leg's distance and time in the air so far, summed.
    var flownNM = tripView ? tripView.distanceNM || 0 : flown(points);
    if (flownNM > 0.1) minor.push(esc(T.flown) + " <b>" + u(flownNM.toFixed(1) + " NM") + "</b>");
    if (tripView) {
      if (share.status === "airborne" && tripView.airS) minor.push(esc(T.inAir) + " <b>" + u(durationText(tripView.airS)) + "</b>");
      return minor.length ? '<div class="minor">' + minor.map(function (m) { return "<span>" + m + "</span>"; }).join("") + "</div>" : "";
    }
    // From the take-off; a share started in the air has none — from its start (review 2026-10-31).
    // A link continued (2026-11-02): its flights summed, never its ground stops.
    var to = firstEvent("takeoff"), airSince = to ? to.t : (share.startedAt ? share.startedAt / 1000 : null);
    var summed = share.last && share.status === "airborne" && share.events.some(function (e) { return e.k === "resume" || e.k === "stop"; })
      ? W.airSeconds(points, share.events, share.last.t) : null;
    if (summed) {
      minor.push(esc(T.inAir) + " <b>" + u(durationText(summed)) + "</b>");
    } else if (airSince !== null && share.status === "airborne" && share.last && share.last.t >= airSince) {
      minor.push(esc(T.inAir) + " <b>" + u(durationText(share.last.t - airSince)) + "</b>");
    }
    return minor.length ? '<div class="minor">' + minor.map(function (m) { return "<span>" + m + "</span>"; }).join("") + "</div>" : "";
  }
  function pad3(n) { n = Math.round(n) % 360; return (n < 10 ? "00" : n < 100 ? "0" : "") + n; }
  /// Every take-off to its landing (wire.js `flownNM`: a link continued over stops sums its
  /// flights; a gap in the points over 3 min is never counted as flown).
  function flown(list) {
    return W.flownNM(list, share.events, share.status);
  }
  /// A trip's take-off is its first leg's, its landing the last started leg's own (never an
  /// earlier leg's: a last leg ended in the air has none).
  function firstEvent(k) {
    if (tripView && k === "takeoff") return tripView.takeoff;
    for (var i = 0; i < share.events.length; i++) if (share.events[i].k === k) return share.events[i];
    return null;
  }
  function lastEvent(k) {
    if (tripView && k === "landing") return tripView.landing;
    var e = null; for (var i = 0; i < share.events.length; i++) if (share.events[i].k === k) e = share.events[i]; return e; }

  function summary() {
    var r = share.route, to = firstEvent("takeoff"), ld = lastEvent("landing");
    var from = r.length ? r[0] : (to ? { id: to.id } : null), dest = r.length ? r[r.length - 1] : (ld ? { id: ld.id } : null);
    // The real departure when it is not the plan's (owner, 2026-12-12), the plan's under it.
    var dep = W.departedFrom(share), plannedFrom = dep ? T.plannedFrom(r[0].id) : "";
    if (dep) from = dep;
    if (isEndedEarly()) dest = ld ? { id: ld.id } : null;   // the destination not reached: none shown
    if (share.statusPlace && (!dest || dest.id !== share.statusPlace)) dest = { id: share.statusPlace };
    var html = '<div class="summary-route">';
    // The hidden home field (no name, owner 2026-10-31): "—", as an end not known.
    if (from && W.isNameless(from)) from = null;
    if (dest && W.isNameless(dest)) dest = null;
    html += '<div class="end"><div class="code">' + esc(from ? from.id : "—") + '</div><div class="name" dir="auto">' + esc(plannedFrom || (from && placeName(share, from) !== from.id ? placeName(share, from) : "")) +
      '</div><div class="t">' + (to ? u(clock(share, to.t)) : "") + "</div></div>";
    html += '<div class="mid"><span class="ln"></span>' + ICON_PLANE + '<span class="ln"></span></div>';
    html += '<div class="end to"><div class="code">' + esc(dest ? dest.id : "—") + '</div><div class="name" dir="auto">' + esc(dest && routePlace(share, dest.id) !== dest.id ? routePlace(share, dest.id) : "") +
      '</div><div class="t">' + (ld ? u(clock(share, ld.t)) : "") + "</div></div></div>";
    return html;
  }
  /// The landed flight in one row: distance, flight time, the landing's time (the take-off's under it).
  function summaryStats() {
    var to = firstEvent("takeoff"), ld = lastEvent("landing");
    var dist = share.distanceNM !== null ? share.distanceNM : flown(share.track.length ? share.track : points);
    // A trip: the legs' time in the air summed, never the day's span with the stops in it.
    var dur = W.summaryAirS(share, points, !!tripView, isEndedEarly());
    var ldText = ld ? clock(share, ld.t) : "—", ldMain = ldText.split(" ")[0], ldZone = ldText.slice(ldMain.length).trim();
    var m = dur ? Math.round(dur / 60) : 0;
    var sub = (ldZone ? u(ldZone) + " · " : "") + (to ? esc(T.departed) + " " + u(clock(share, to.t).split(" ")[0]) : "");
    return '<div class="stats">' + stat(T.distance, dist ? dist.toFixed(1) : "—", dist ? " NM" : "", "", !dist) +
      stat(T.duration, !dur ? "—" : m < 60 ? String(m) : Math.floor(m / 60) + ":" + pad(m % 60), !dur ? "" : m < 60 ? " min" : " h", "", !dur) +
      stat(T.arrived, ldMain, "", ld ? sub : "", !ld) + "</div>";
  }

  function timeline() {
    if (!share.events.length && !photoList.length && !driveInfo().legs.some(function (l) { return l.drives.length; })) return "";
    // The events and the photos, by time (a photo at its capture time).
    var driveRows = [];
    driveInfo().legs.forEach(function (l) {
      l.drives.forEach(function (d) { driveRows.push({ t: d.from, d: d }); });
    });
    var rows = share.events.map(function (e) { return { t: e.t, e: e }; })
      .concat(photoList.map(function (p, i) { return { t: p.t, p: p, i: i }; }))
      .concat(driveRows)
      .sort(function (a, b) { return a.t - b.t || (a.d ? 1 : 0) - (b.d ? 1 : 0); });
    // A link continued over days (owner, 2026-11-02: "the page groups the timeline by day"): a
    // header at each local date of the flight's zone, with that day's distance and time in the air.
    var zone = zoneOf(share) || "UTC";
    // A trip: every leg's flying of that day (W.tripDayTotals), never the current leg's points alone.
    var totals = dayTotalsNow(zone), byDay = {};
    totals.forEach(function (d) { byDay[d.day] = d; });
    var multiDay = totals.length > 1, lastDay = null;
    var items = [];
    rows.forEach(function (r) {
      if (!multiDay) return;
      var day = W.localDay(r.t, zone);
      if (day === lastDay) return;
      lastDay = day;
      r.dayHeader = day;
    });
    rows.forEach(function (r) {
      if (r.dayHeader) {
        var dt = byDay[r.dayHeader], label = dayLabel(r.t, zone);
        // That day's distance, never "so far" (עד כה) for a day gone (review 2026-11-03 UX L11).
        var line = dt && dt.airS > 0 ? '<span class="sub">' + esc(T.distance) + " <b>" + u(dt.nm.toFixed(1) + " NM") + "</b> · " +
          esc(T.inAir) + " <b>" + u(durationText(dt.airS)) + "</b></span>" : "";
        items.push('<li class="day"><span class="what"><b>' + esc(label) + "</b> " + line + "</span></li>");
      }
      items.push(row(r));
    });
    function row(r) {
      // A drive (owner, 2026-11-02): "Drive · 12 min" — the phone in a car, never in the flight's totals.
      if (r.d) {
        return '<li class="k-drive"><span class="node"></span><span class="time">' + u(clock(share, r.d.from)) + '</span><span class="what">' +
          CAR_SVG + esc(T.drive) + ' · <span class="sub">' + u(durationText(Math.max(60, r.d.to - r.d.from))) + "</span></span></li>";
      }
      if (r.p) {
        return '<li class="k-photo"><span class="node"></span><span class="time">' + u(clock(share, r.p.t)) + "</span>" +
          '<button type="button" class="what tl-photo" data-photo="' + r.i + '"><span class="tl-thumb"><img class="fade" alt="" decoding="async" src="' +
          esc(r.p.thumbURL) + '"></span><span dir="auto">' + esc(r.p.caption || T.photo) + "</span></button></li>";
      }
      var e = r.e;
      var what;
      if (e.k === "takeoff") what = esc(T.takeoff) + (e.id ? ' <span class="sub" dir="auto">' + esc(routePlace(share, e.id)) + "</span>" : "");
      // A landing at no aerodrome, kept as a landing (K4, owner 2026-11-03): said so.
      else if (e.k === "landing" && W.isOffFieldLanding(points, e)) what = esc(T.landedOffField);
      else if (e.k === "landing") what = esc(T.landing) + (e.id ? ' <span class="sub" dir="auto">' + esc(routePlace(share, e.id)) + "</span>" : "");
      else if (e.k === "touchgo") what = esc(T.touchgo) + (e.id ? ' <span class="sub" dir="auto">' + esc(routePlace(share, e.id)) + "</span>" : "");
      else if (e.k === "airport") what = ICON_AIRPORT + '<span dir="auto">' + esc(placeName(share, e)) + "</span>";
      // The plan's route changed in flight (owner, 2026-10-31): the map draws the new one.
      else if (e.k === "route") what = esc(T.routeUpdated);
      // A link continued (2026-11-02): the moment sharing went on.
      else if (e.k === "resume") what = esc(T.resumed);
      // Airborne, the position not available (owner, 2026-11-29): from the last real position to
      // its return or the landing.
      else if (e.k === "gpslost") {
        what = esc(T.noPositionRow) + (e.until ? ' <span class="sub">' + u(durationText(Math.max(60, e.until - e.t))) + "</span>" : "");
      }
      // A trip's stop between two legs (owner, 2026-11-01): where the first leg ended on the
      // ground, until the next take-off when it left from the same field; the hidden home field
      // never named.
      else if (e.k === "stop") {
        var stopAt = W.isNameless(e) ? "" : placeName(share, { en: e.en, he: e.he }) || routePlace(share, e.id);
        what = '<span dir="auto">' + esc(stopAt ? T.groundAt(stopAt) : T.ground) + "</span>" +
          (e.until ? ' <span class="sub">' + u(durationText(e.until - e.t)) + "</span>" : "");
      }
      else what = '<span dir="auto">' + esc(placeName(share, e)) + "</span>";
      return '<li class="k-' + e.k + '"><span class="node"></span><span class="time">' + u(clock(share, e.t)) + '</span><span class="what">' + what + "</span></li>";
    }
    return '<div class="section"><h3>' + esc(T.events) + '</h3><ul class="timeline">' + items.join("") + "</ul></div>";
  }
  /// The days' totals, worked out again only when the points, the events or the trip changed
  /// (review 2026-11-03 perf H1: every redraw, four a minute).
  var dayTotalsMemo = { key: null, totals: [] };
  function dayTotalsNow(zone) {
    var lastT = points.length ? points[points.length - 1].t : null;
    var key = [zone, tripView ? "trip" : "leg", points.length, lastT, share.events.length,
      tripView ? tripView.legs.map(function (l) { return (l.drawn || l.points || []).length; }).join(",") : ""].join("|");
    if (key !== dayTotalsMemo.key) {
      dayTotalsMemo = { key: key, totals: tripView ? W.tripDayTotals(tripView, zone) : W.dayTotals(points, share.events, zone) };
    }
    return dayTotalsMemo.totals;
  }

  /// "Sun 2 Nov" in the page's language, in the flight's zone.
  function dayLabel(unixS, zone) {
    try {
      return new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: zone })
        .format(new Date(unixS * 1000));
    } catch (e) { return W.localDay(unixS, zone); }
  }

  /// After landing: the photos as a strip of square tiles (their room fixed: nothing moves while
  /// they load), each opening the viewer.
  function photoStrip() {
    if (!photoList.length) return "";
    var tiles = photoList.map(function (p, i) {
      return '<button type="button" class="tile' + (p.onTrack ? "" : " off") + '" data-photo="' + i + '" aria-label="' + esc(T.photoAt(clock(share, p.t))) +
        '"><img class="fade" alt="" decoding="async" src="' + esc(p.thumbURL) + '"><span class="tile-t">' + u(clock(share, p.t)) + "</span></button>";
    });
    return '<div class="section"><h3>' + esc(T.photos) + ' <span class="count">' + u(String(photoList.length)) + '</span></h3><div class="strip">' + tiles.join("") + "</div></div>";
  }

  /// Images fade in once loaded (already loaded: at once), their boxes sized beforehand.
  function settleImages(root) {
    root.querySelectorAll("img.fade").forEach(function (img) {
      if (img.complete && img.naturalWidth) img.classList.add("in");
      else img.addEventListener("load", function () { img.classList.add("in"); }, { once: true });
    });
  }

  // ---------- the photo viewer ----------

  var viewer = null, viewerIndex = 0, lastFocus = null;

  /// The named place nearest to a photo: a route point (or aerodrome) within 10 NM, else none.
  function nearestPlace(p) {
    var best = null, bestD = 10;
    share.route.forEach(function (r) { if (W.isNameless(r)) return; var d = distNM(p, r); if (d <= bestD) { best = r; bestD = d; } });
    return best ? placeName(share, best) : null;
  }

  function openViewer(i) {
    if (!photoList.length) return;
    viewerIndex = Math.max(0, Math.min(photoList.length - 1, i));
    if (!viewer) buildViewer();
    lastFocus = document.activeElement;
    viewer.hidden = false;
    document.body.classList.add("viewing");
    renderViewer(0);
    viewer.querySelector(".pv-close").focus();
  }
  function closeViewer() {
    if (!viewer || viewer.hidden) return;
    viewer.hidden = true;
    document.body.classList.remove("viewing");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function step(d) {
    var n = viewerIndex + d;
    if (n < 0 || n >= photoList.length) { renderViewer(0); return; }
    viewerIndex = n;
    renderViewer(d);
  }

  function buildViewer() {
    viewer = document.createElement("div");
    viewer.className = "pv";
    viewer.hidden = true;
    viewer.setAttribute("role", "dialog");
    viewer.setAttribute("aria-modal", "true");
    viewer.innerHTML = '<div class="pv-top"><span class="pv-count"></span><button class="pv-close" type="button">✕</button></div>' +
      '<div class="pv-stage"><button class="pv-nav prev" type="button">‹</button><div class="pv-slot"></div><button class="pv-nav next" type="button">›</button></div>' +
      '<div class="pv-info"></div>';
    document.body.appendChild(viewer);
    viewer.querySelector(".pv-close").onclick = closeViewer;
    viewer.querySelector(".pv-nav.prev").onclick = function () { step(-1); };
    viewer.querySelector(".pv-nav.next").onclick = function () { step(1); };
    viewer.addEventListener("click", function (e) { if (e.target === viewer || e.target.classList.contains("pv-stage")) closeViewer(); });
    document.addEventListener("keydown", function (e) {
      if (!viewer || viewer.hidden) return;
      var rtl = T.dir === "rtl";
      if (e.key === "Escape") closeViewer();
      else if (e.key === "ArrowRight") step(rtl ? -1 : 1);
      else if (e.key === "ArrowLeft") step(rtl ? 1 : -1);
    });
    // Swipe: the photo follows the finger, then the next one (or back).
    var stage = viewer.querySelector(".pv-stage"), x0 = null, y0 = null, dx = 0;
    stage.addEventListener("touchstart", function (e) { if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; } }, { passive: true });
    stage.addEventListener("touchmove", function (e) {
      if (x0 === null) return;
      dx = e.touches[0].clientX - x0;
      if (Math.abs(e.touches[0].clientY - y0) > Math.abs(dx) * 1.5) return;
      var f = viewer.querySelector(".pv-frame");
      if (f) { f.style.transition = "none"; f.style.transform = "translateX(" + dx + "px)"; }
    }, { passive: true });
    stage.addEventListener("touchend", function () {
      if (x0 === null) return;
      x0 = null;
      var f = viewer.querySelector(".pv-frame");
      if (f) { f.style.transition = ""; f.style.transform = ""; }
      if (Math.abs(dx) > 50) step((dx < 0) === (T.dir === "ltr") ? 1 : -1);
    });
  }

  function renderViewer(dir) {
    var p = photoList[viewerIndex];
    if (!p) { closeViewer(); return; }
    viewer.querySelector(".pv-count").innerHTML = u((viewerIndex + 1) + " / " + photoList.length);
    viewer.querySelector(".pv-close").setAttribute("aria-label", T.close);
    viewer.querySelector(".pv-nav.prev").setAttribute("aria-label", T.prev);
    viewer.querySelector(".pv-nav.next").setAttribute("aria-label", T.next);
    viewer.querySelector(".pv-nav.prev").disabled = viewerIndex === 0;
    viewer.querySelector(".pv-nav.next").disabled = viewerIndex === photoList.length - 1;
    viewer.setAttribute("aria-label", T.photoAt(clock(share, p.t)));
    // The frame has the photo's own shape before it loads (its size is in the record), a soft
    // shimmer in it until then: no jump.
    var frame = '<figure class="pv-frame' + (dir > 0 ? " from-next" : dir < 0 ? " from-prev" : "") + '" style="aspect-ratio:' + p.w + " / " + p.h +
      ";width:min(94vw, calc((100dvh - 210px) * " + (p.w / p.h).toFixed(4) + '))">' +
      '<img class="fade" alt="' + esc(p.caption || T.photo) + '" src="' + esc(p.url) + '"></figure>';
    viewer.querySelector(".pv-slot").innerHTML = frame;
    settleImages(viewer);
    var near = nearestPlace(p);
    var info = (p.caption ? '<div class="pv-caption" dir="auto">' + esc(p.caption) + "</div>" : "") +
      '<div class="pv-meta">' + u(clock(share, p.t)) + (near ? ' · <span dir="auto">' + esc(T.takenNear(near)) + "</span>" : "") + "</div>" +
      (p.onTrack ? "" : '<div class="pv-note">' + esc(T.notOnTrack) + "</div>");
    viewer.querySelector(".pv-info").innerHTML = info;
    // The neighbours, ahead of the swipe.
    [viewerIndex - 1, viewerIndex + 1].forEach(function (k) { if (photoList[k]) { var im = new Image(); im.src = photoList[k].url; } });
  }

  function footer() {
    // "Report this page" (owner, 2026-12-08, R3: "yes"; App Review 1.2, the page shows what a pilot shares): a mail to
    // our support with the share's id in its subject — nothing sent by the page itself.
    var report = "mailto:cvfr.support@idra-tech.io?subject=" + encodeURIComponent("Report live page " + (shareID || ""));
    return '<div class="foot">' + esc(share && share.delayS === 0 ? T.footerNow : T.footer) + "<br>" + esc(T.by) + ' · <a href="https://cvfr.idra-tech.io/" rel="noopener">cvfr.idra-tech.io</a>'
      + ' · <a class="report" href="' + esc(report) + '">' + esc(T.report) + "</a><br>" + COPYRIGHT + "</div>";
  }
  /// The site's and the app's About wording, in English in both languages (an LTR isolate in Hebrew).
  var COPYRIGHT = '<bdi class="copy" dir="ltr" lang="en">© 2026 idra Technologies Ltd. All rights reserved.</bdi>';

  /// The app's icon, top left (top right in Hebrew): the App Store page once the app is there
  /// (config.js appStoreURL), the support site until then.
  function logo() {
    var store = /^https:\/\/apps\.apple\.com\//.test(CFG.appStoreURL || "") ? CFG.appStoreURL : "";
    var label = store ? T.logo : T.logoSite;
    return '<a class="logo" href="' + esc(store || "https://cvfr.idra-tech.io/") + '" target="_blank" rel="noopener" aria-label="' +
      esc(label) + '" title="' + esc(label) + '"><img src="' + esc(scriptBase) + 'icon-120.png" srcset="' +
      esc(scriptBase) + 'icon-120.png 1x, ' + esc(scriptBase) + 'icon-240.png 2x" width="36" height="36" alt=""><span class="name">CVFR Nav</span></a>';
  }

  function topbar() {
    var pill;
    var kind = W.pill(share, now());
    var words = { planned: T.plannedPill, plannedEnded: T.endedPill, stopped: T.stoppedPill,
                  flightLog: T.landedPill, notUpdating: T.notUpdatingPill };
    if (!kind) pill = "";
    else if (kind === "live") pill = '<span class="pill livepill"><span class="dot"></span>' + (share.delayS > 0 ? T.live(u(minutesText(Math.round(share.delayS / 60)))) : esc(T.liveNow)) + "</span>";
    else pill = '<span class="pill livepill off"><span class="dot"></span>' + esc(words[kind]) + "</span>";
    return '<div class="topbar">' + logo() + pill +
      '<span class="spacer"></span>' + (share && renderer && renderer.setType ? '<button class="pill" id="maptype" type="button" aria-label="' +
        esc(T.mapTypeLabel + ": " + T.mapTypes[mapType]) + '" title="' + esc(T.mapTypeLabel) + '">' + esc(T.mapTypes[mapType]) + "</button>" : "") + (share ? '<button class="pill" id="fit" type="button" aria-label="' + esc(T.fit) + '" title="' + esc(T.fit) + '">⤢</button>' : "") +
      '<button class="pill" id="lang" type="button" lang="' + T.otherLang + '">' + esc(T.other) + "</button></div>";
  }

  function renderCard() {
    var bar = document.querySelector(".topbar");
    if (bar) bar.remove();
    document.body.insertAdjacentHTML("afterbegin", topbar());
    wireButtons();
    var card = document.querySelector(".card");
    if (!card) { card = document.createElement("section"); card.className = "card"; document.body.appendChild(card); wireCardGestures(card); }
    // The compact part (always shown, every honesty line in it) and the details (the route, the
    // timeline, the photos, the full footer), opened and closed by the viewer: the map keeps the screen.
    var peek = "", more = "";
    if (source && source.demo) peek += '<div class="demo">' + esc(T.demo) + "</div>";
    if (!share) {
      peek += '<div class="updated">' + esc(waitingSince !== null ? T.notSharedYet : T.loading) + "</div>";
      more = footer();
    } else {
      peek += '<div class="headline">' + (share.callsign ? '<span class="callsign" dir="ltr">' + esc(share.callsign) + "</span>" : "") +
        '<h1 class="title" dir="auto">' + titleHTML(heading()) + "</h1></div>";
      peek += '<div class="status">' + statusChip() + '<span class="updated">' + updatedLine() + "</span></div>";
      if (problem) peek += '<div class="warn">' + esc(T.unreachable) + "</div>";
      if (isStale() && share.last) peek += '<div class="warn">' + esc(T.notUpdating("")) + u(clock(share, share.last.t)) + "</div>";
      var planned = isPlanned() || isPlannedEnded();
      peek += planned ? plannedStats() : isLanded() ? summaryStats() : liveStats();
      more = planned ? "" : isLanded() ? summary() + photoStrip() : liveMinor();
      more += timeline() + footer();
    }
    var scroller = card.querySelector(".more-in"), keep = scroller ? scroller.scrollTop : 0;
    card.classList.toggle("open", detailsOpen);
    card.innerHTML = '<button class="grab" type="button" tabindex="-1" aria-hidden="true"><span></span></button>' +
      '<div class="peek">' + peek + '<div class="peek-foot"><span class="foot-short">' + esc(share && share.delayS === 0 ? T.footShortNow : T.footShort) + '<span class="peek-copy"><br>' + COPYRIGHT + "</span></span>" +
      '<button class="toggle" type="button" aria-controls="more" aria-expanded="' + detailsOpen + '"><span>' + esc(detailsOpen ? T.less : T.details) + "</span>" +
      '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></div>' +
      '<div class="more" id="more"' + (detailsOpen ? "" : " inert") + '><div class="more-in">' + more + "</div></div>";
    if (keep) card.querySelector(".more-in").scrollTop = keep;
    card.querySelectorAll("[data-photo]").forEach(function (b) {
      b.addEventListener("click", function () { openViewer(Number(b.getAttribute("data-photo"))); });
    });
    card.querySelector(".toggle").onclick = function (e) { e.stopPropagation(); setDetails(!detailsOpen); };
    card.querySelector(".grab").onclick = function (e) { e.stopPropagation(); setDetails(!detailsOpen); };
    settleImages(card);
    if (share) document.title = heading() + " · CVFR Nav";
  }

  // ---------- the details, opened and closed ----------

  /// Opens or closes the details in place (no re-render: nothing else moves), the choice kept in the browser.
  function setDetails(open) {
    detailsOpen = !!open;
    try { localStorage.setItem(DETAILS_KEY, detailsOpen ? "1" : "0"); } catch (e) { /* not kept */ }
    var card = document.querySelector(".card");
    if (!card) return;
    card.classList.toggle("open", detailsOpen);
    var t = card.querySelector(".toggle");
    t.setAttribute("aria-expanded", String(detailsOpen));
    t.querySelector("span").textContent = detailsOpen ? T.less : T.details;
    var more = card.querySelector(".more");
    if (detailsOpen) more.removeAttribute("inert"); else { more.setAttribute("inert", ""); more.querySelector(".more-in").scrollTop = 0; }
  }
  /// Swipe up on the card opens the details, down closes them (from inside the details only once
  /// they are scrolled to the top); a tap on the compact part opens them.
  function wireCardGestures(card) {
    var y0 = null, x0 = 0, fromMore = false;
    card.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1) { y0 = null; return; }
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX;
      var inner = e.target.closest && e.target.closest(".more-in");
      fromMore = !!inner && inner.scrollTop > 0;
      if (e.target.closest && e.target.closest(".strip")) y0 = null;   // the photo strip scrolls sideways
    }, { passive: true });
    card.addEventListener("touchend", function (e) {
      if (y0 === null) return;
      var t = e.changedTouches[0], dy = t.clientY - y0, dx = t.clientX - x0;
      y0 = null;
      if (Math.abs(dy) < 36 || Math.abs(dy) < Math.abs(dx) * 1.3) return;
      if (dy < 0 && !detailsOpen) setDetails(true);
      else if (dy > 0 && detailsOpen && !fromMore) setDetails(false);
    }, { passive: true });
    card.addEventListener("click", function (e) {
      if (detailsOpen || !e.target.closest || !e.target.closest(".peek") || e.target.closest("a, button")) return;
      setDetails(true);
    });
  }

  function wireButtons() {
    var lb = document.getElementById("lang");
    if (lb) lb.onclick = function () {
      lang = T.otherLang; T = STR[lang];
      try { localStorage.setItem("cvfr-live-lang", lang); } catch (e) { /* not kept */ }
      applyLang();
      var note = document.querySelector(".plain-note");
      if (note) note.textContent = T.plain;
      renderCard();
      if (share && renderer) renderer.draw(model());
      if (viewer && !viewer.hidden) renderViewer(0);
    };
    var mb = document.getElementById("maptype");
    if (mb) mb.onclick = function () {
      mapType = MAP_TYPES[(MAP_TYPES.indexOf(mapType) + 1) % MAP_TYPES.length];
      try { localStorage.setItem(MAP_TYPE_KEY, mapType); } catch (e) { /* not kept */ }
      if (renderer && renderer.setType) renderer.setType(mapType);
      mb.textContent = T.mapTypes[mapType];
      mb.setAttribute("aria-label", T.mapTypeLabel + ": " + T.mapTypes[mapType]);
    };
    var fb = document.getElementById("fit");
    if (fb) fb.onclick = function () { if (renderer && share) renderer.fit(model().fitItems, true); };
  }

  function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = T.dir;
  }

  function showGone(text) {
    done = true;
    stopPolling();
    document.body.innerHTML = "";
    var box = document.createElement("div");
    box.className = "gone";
    box.innerHTML = '<div class="box"><div class="icon">' + ICON_PLANE + "</div><h1>" + esc(text) + "</h1>" +
      (source && source.demo ? '<div class="demo">' + esc(T.demo) + "</div>" : "") + footer() + "</div>";
    document.body.appendChild(box);
  }

  // ---------- polling ----------

  /// A link whose record is not there (yet): shared from a phone that has not written it — offline,
  /// or the plan shared a moment ago. Never given up at once (review 2026-10-31): "Not shared yet —
  /// checking…", polled every WAIT_POLL_S, "not shared" after WAIT_GIVE_UP_S. A share seen here and
  /// then gone was deleted: said at once.
  var waitingSince = null;
  function notFound() {
    if (share || (source && source.demo)) { showGone(T.notShared); return; }   // ?demo=gone: the removed page
    var first = waitingSince === null;
    if (first) waitingSince = Date.now();
    if (Date.now() - waitingSince > WAIT_GIVE_UP_S * 1000) { showGone(T.notShared); return; }
    if (first) { renderCard(); restartPolling(); }
  }

  function leg(id) {
    return legState[id] || (legState[id] = { share: null, chunkPoints: {}, points: [], photoList: [], photosKey: null, photosAt: 0 });
  }
  /// Read again while the live part goes on — a trip's while any leg is not finished.
  function keepsPolling() { return tripView ? tripView.polling : !isLanded() && !isExpired(); }

  var busy = false;
  function poll() {
    if (busy || done) return;
    busy = true;
    // This link's record, and in a trip every leg's, in one lookup.
    var ids = tripIDs || [shareID];
    source.lookup(ids.map(W.shareRecordName)).then(function (recs) {
      var own = null;
      for (var i = 0; i < ids.length; i++) {
        var rec = recs[i], L = leg(ids[i]), mine = ids[i] === shareID;
        if (!rec || rec.serverErrorCode === "NOT_FOUND") {
          if (mine) { notFound(); return null; }
          L.share = null;   // another leg's link deleted: the trip without it
          continue;
        }
        if (rec.serverErrorCode) {
          if (mine) { var e = new Error(rec.serverErrorCode); e.code = rec.serverErrorCode; throw e; }
          continue;         // another leg's trouble: its last record kept, read again next time
        }
        var next = W.decodeShare(rec);
        if (!next) { if (mine) { showGone(T.notShared); return null; } L.share = null; continue; }
        L.share = next;
        if (mine) own = next;
        if (next.modifiedAt !== null) noteServerTime(next.modifiedAt, true);
      }
      if (!own) return null;
      problem = null;
      if (waitingSince !== null) { waitingSince = null; restartPolling(); }
      var missing = [];
      ids.forEach(function (id) {
        var L = leg(id);
        if (!L.share) return;
        for (var n = 0; n < L.share.chunks; n++) if (!L.chunkPoints[n]) missing.push({ id: id, n: n });
      });
      if (!missing.length) return true;
      missing = missing.slice(0, 200);
      return source.lookup(missing.map(function (m) { return W.chunkRecordName(m.id, m.n); })).then(function (got) {
        // A chunk only by the share's own maker (review 2026-11-03 S2).
        got.forEach(function (r, i) {
          var L = leg(missing[i].id), pts = W.decodeChunk(r, L.share && L.share.creator);
          if (pts) L.chunkPoints[missing[i].n] = pts;
        });
        return true;
      });
    }).then(function (ok) {
      // The photos (phase 1b), by name, when their version changed — or every 30 min, as
      // CloudKit's asset links are temporary. A failure keeps the last ones; the next poll retries.
      if (!ok) return ok;
      return Promise.all(ids.map(function (id) {
        var L = leg(id);
        if (!L.share) { L.photoList = []; return null; }
        // Every device's photos (2026-11-01): the sharing device's and each lane's; at most 30.
        var key = W.photosKey(L.share);
        var names = W.photoNames(id, L.share);
        if (!names.length) { L.photoList = []; L.photosKey = key; return null; }
        if (key === L.photosKey && Date.now() - L.photosAt < 30 * 60 * 1000) return null;
        // 200 names a lookup (a trip link may have hundreds — 30 photos a day of flying, 2026-11-02).
        var batches = [];
        for (var b = 0; b < Math.min(names.length, 800); b += 200) batches.push(names.slice(b, b + 200));
        return Promise.all(batches.map(function (batch) { return source.lookup(batch); })).then(function (lists) {
          var got = [].concat.apply([], lists);
          L.photoList = got.map(function (r) { return W.decodePhoto(r, L.share && L.share.creator); }).filter(Boolean).sort(function (a, b) { return a.t - b.t || a.n - b.n; })
            .slice(0, W.MAX_PHOTOS);
          L.photosKey = key;
          L.photosAt = Date.now();
        }, function (e) {
          if (window.console) console.warn("live: photos not fetched", e && (e.code || e.message));
        });
      })).then(function () { return true; });
    }).then(function (ok) {
      if (!ok) return;
      var before = points.length ? points[points.length - 1].t : null;
      ids.forEach(function (id) {
        var L = leg(id);
        if (!L.share) { L.points = []; return; }
        // Merged again only when a chunk came or `recent` changed (perf M3).
        var recent = L.share.recent || [];
        var mergeKey = Object.keys(L.chunkPoints).length + "|" + recent.length + "|" + (recent.length ? recent[recent.length - 1].t : "");
        if (mergeKey !== L.mergeKey || !L.merged) {
          var lists = Object.keys(L.chunkPoints).map(function (k) { return L.chunkPoints[k]; });
          lists.push(recent);
          L.merged = W.mergePoints(lists);
          L.mergeKey = mergeKey;
        }
        L.points = L.merged.slice();
        var last = L.share.last;
        if (last && (!L.points.length || L.points[L.points.length - 1].t < last.t)) {
          L.points.push({ t: last.t, lat: last.lat, lon: last.lon, alt: last.alt, gs: last.gs });
        }
      });
      // Each leg as the page reads it (wire.js settleShare, 2026-11-02): a take-off and landing
      // seen in a car out, a diversion said — the records as written stay in L.share.
      if (tripIDs) {
        tripView = W.joinTrip(ids.map(function (id) {
          var L = leg(id);
          return { id: id, share: W.settleShare(L.share, L.points), points: L.points, photos: L.photoList };
        }), now());
        share = tripView.share;
        points = tripView.legs[tripView.current].points;
        photoList = tripView.photos;
      } else {
        var L0 = leg(shareID);
        share = W.settleShare(L0.share, L0.points); points = L0.points; photoList = L0.photoList;
      }
      // A photo taken on a drive: shown once two days have passed (K3, owner 2026-11-03).
      var spansNow = privateSpans();
      photoList = photoList.filter(function (p) { return !W.isPrivateDrivePhoto(spansNow, p, now() / 1000); });
      var fresh = before === null ? [] : points.filter(function (p) { return p.t > before && !keptBack(p, spansNow); });
      renderCard();
      // ?photo=<n>: the link opens on that photo (the n-th by time, from 0).
      if (!photoLinkUsed && params.get("photo") !== null && photoList.length) {
        photoLinkUsed = true;
        openViewer(Math.max(0, parseInt(params.get("photo"), 10) || 0));
      }
      if (renderer) {
        var m = model();
        renderer.draw(m);
        if (!fitted) { renderer.fit(m.fitItems, false); fitted = true; }
        if (m.aircraft) moveAircraft(m.aircraft, fresh);
      }
      if (!keepsPolling()) stopPolling();
    }).catch(function (err) {
      if (err && (err.code === "AUTHENTICATION_FAILED" || err.code === "AUTHENTICATION_REQUIRED" || err.code === "401" || err.code === "421")) {
        if (!share) { showGone(T.unavailable); return; }
      }
      problem = "unreachable";
      if (window.console) console.warn("live: lookup failed", err && (err.code || err.message));
      if (share) renderCard(); else if (!document.querySelector(".gone")) { renderCard(); document.querySelector(".card .peek").insertAdjacentHTML("afterbegin", '<div class="warn">' + esc(T.unreachable) + "</div>"); }
    }).then(function () { busy = false; });
  }

  function startPolling() {
    if (done || timer) return;
    poll();
    timer = setInterval(poll, (waitingSince !== null ? WAIT_POLL_S : POLL_S) * 1000);
  }
  function stopPolling() { if (timer) { clearInterval(timer); timer = null; } }
  /// The interval changed (waiting for the record, or found): the timer again, no poll now.
  function restartPolling() {
    if (!timer) return;
    clearInterval(timer);
    timer = setInterval(poll, (waitingSince !== null ? WAIT_POLL_S : POLL_S) * 1000);
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stopPolling();
    else if (tripsLoaded && keepsPolling()) startPolling();
  });
  // "Updated 2 min ago" and "not updating" keep counting between polls.
  setInterval(function () { if (share && !done && !document.hidden) renderCard(); }, 30000);

  // ---------- start ----------

  applyLang();
  if (!W.isShareID(shareID)) { showGone(T.notShared); return; }
  if (!source) { showGone(T.unavailable); return; }
  mapEl = document.createElement("div");
  mapEl.className = "map";
  mapEl.id = "map";
  document.body.insertBefore(mapEl, document.body.firstChild);
  appEl.remove();
  renderCard();
  startMap(function () {
    if (share) { var m = model(); renderer.draw(m); renderer.fit(m.fitItems, false); fitted = true; if (m.aircraft) { shown = m.aircraft; renderer.move(m.aircraft); } }
  });
  // The trips first (a failure: none — the link shown alone, as before), then the records.
  loadTrips().then(function (trip) {
    tripIDs = trip;
    tripsLoaded = true;
    if (!document.hidden) startPolling(); else poll();
  });
})();

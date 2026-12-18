(function () {
  "use strict";

  var DEFAULT_API = "https://www.movementhub.site/api/v1/tv/board";
  var CONFIG = window.MH_TV_CONFIG || {};
  var API_URL = CONFIG.apiUrl || localStorage.getItem("mh_tv_api_url") || DEFAULT_API;

  var SCENES = 4;
  var SCENE_ROTATE_MS = 22000;
  var CALLOUT_MS = 9500;
  var FETCH_MS = 15000;

  var state = {
    scene: 0,
    autoRotate: true,
    soundMode: "voice", // "voice" | "chime" | "off"
    data: null,
    lastUpdatedAt: 0,
    lastQrUrl: "",
    stretchIdx: 0,
    stretchSec: 30,
    breathTick: 0,
    quoteIdx: 0,
    knownCalls: null,
    audioCtx: null,
    rotateTimer: null,
    rotateStartedAt: Date.now()
  };

  var STRETCHES = [
    {
      cat: "NECK & POSTURE",
      title: "Gentle Chin Tucks",
      short: "Draw your chin straight back while keeping eyes level. Great for phone & laptop stiffness.",
      reps: "Hold 5s · Repeat 5 times",
      secs: 30,
      steps: [
        "Sit tall with relaxed shoulders and eyes facing forward.",
        "Gently glide your chin straight back (do not tilt head down).",
        "Hold for 5 seconds feeling a light stretch at the back of your neck.",
        "Relax and repeat 5 slow, controlled times."
      ],
      svg: '<svg viewBox="0 0 180 150" width="170" height="142"><circle cx="92" cy="48" r="22" fill="none" stroke="#e5c67f" stroke-width="5"/><path d="M92 70 L92 128 M62 94 L122 94" stroke="#6ee7b7" stroke-width="5" stroke-linecap="round"/><path d="M44 50 L62 50 M54 42 L62 50 L54 58" fill="none" stroke="#e5c67f" stroke-width="4" stroke-linecap="round"/></svg>'
    },
    {
      cat: "UPPER BACK",
      title: "Shoulder Blade Squeeze",
      short: "Pull your shoulder blades gently down and together to open the chest and relieve upper-back tension.",
      reps: "Hold 5s · Repeat 6 times",
      secs: 30,
      steps: [
        "Rest your hands comfortably on your lap or armrests.",
        "Squeeze both shoulder blades back and slightly downward.",
        "Keep your neck relaxed and avoid shrugging upward.",
        "Hold for 5 seconds, breathe out, and release slowly."
      ],
      svg: '<svg viewBox="0 0 180 150" width="170" height="142"><circle cx="90" cy="36" r="18" fill="none" stroke="#e5c67f" stroke-width="5"/><path d="M90 54 L90 124 M48 80 L90 66 L132 80" stroke="#6ee7b7" stroke-width="5" stroke-linecap="round" fill="none"/><path d="M62 94 L78 94 M118 94 L102 94" stroke="#e5c67f" stroke-width="4" stroke-linecap="round"/></svg>'
    },
    {
      cat: "NECK MOBILITY",
      title: "Seated Neck Side Tilt",
      short: "Slowly bring one ear toward your shoulder until you feel a comfortable side-neck release.",
      reps: "Hold 15s each side",
      secs: 30,
      steps: [
        "Sit upright and drop both shoulders away from your ears.",
        "Gently tilt your right ear toward your right shoulder.",
        "Hold 15 seconds while breathing slowly and evenly.",
        "Return to center and switch gently to the left side."
      ],
      svg: '<svg viewBox="0 0 180 150" width="170" height="142"><circle cx="102" cy="48" r="21" fill="none" stroke="#e5c67f" stroke-width="5"/><path d="M92 68 L92 126 M56 96 L128 96" stroke="#6ee7b7" stroke-width="5" stroke-linecap="round"/><path d="M72 28 Q98 18 122 36" fill="none" stroke="#93c5fd" stroke-width="4" stroke-linecap="round"/></svg>'
    },
    {
      cat: "FOREARM & WRIST",
      title: "Wrist Flexor Stretch",
      short: "Extend one arm forward and gently pull fingers back to relieve desk and typing strain.",
      reps: "Hold 15s each hand",
      secs: 30,
      steps: [
        "Extend your right arm straight in front of you, palm facing up.",
        "Use your left hand to gently draw your fingers back toward you.",
        "Keep your elbow straight and shoulders relaxed.",
        "Hold 15 seconds, then gently repeat with the other hand."
      ],
      svg: '<svg viewBox="0 0 180 150" width="170" height="142"><path d="M32 90 L118 90 L132 62" fill="none" stroke="#6ee7b7" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M128 42 L116 58 L138 66" fill="none" stroke="#e5c67f" stroke-width="4" stroke-linecap="round"/></svg>'
    },
    {
      cat: "LOWER LEG & CIRCULATION",
      title: "Seated Ankle Pumps",
      short: "Lift toes up then press down slowly to boost lower-leg blood flow while waiting.",
      reps: "10–12 smooth pumps",
      secs: 30,
      steps: [
        "Sit near the front edge of your chair with feet flat.",
        "Lift both toes upward keeping your heels planted.",
        "Lower toes and gently lift your heels off the floor.",
        "Alternate smoothly to awaken your calves and ankles."
      ],
      svg: '<svg viewBox="0 0 180 150" width="170" height="142"><path d="M58 40 L58 106 L124 106" fill="none" stroke="#6ee7b7" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M128 84 L138 68 M112 72 L138 68 L138 88" fill="none" stroke="#e5c67f" stroke-width="4" stroke-linecap="round"/></svg>'
    },
    {
      cat: "MID & LOWER BACK",
      title: "Seated Spinal Twist",
      short: "Rotate your upper body gently to one side while keeping hips steady on the chair.",
      reps: "Hold 15s each side",
      secs: 30,
      steps: [
        "Keep both feet flat on the floor and sit tall.",
        "Exhale and gently turn your chest toward the right armrest.",
        "Keep your knees pointing forward and spine lengthened.",
        "Hold for 15 seconds, then slowly twist to the left side."
      ],
      svg: '<svg viewBox="0 0 180 150" width="170" height="142"><circle cx="90" cy="36" r="18" fill="none" stroke="#e5c67f" stroke-width="5"/><path d="M90 54 L90 124" stroke="#6ee7b7" stroke-width="5" stroke-linecap="round"/><path d="M52 82 Q90 62 128 82" fill="none" stroke="#93c5fd" stroke-width="4" stroke-linecap="round"/></svg>'
    }
  ];

  var QUOTES = [
    ["“Movement is a medicine for creating change in a person’s physical, emotional, and mental states.”", "Carol Welch"],
    ["“Take care of your body. It’s the only place you have to live.”", "Jim Rohn"],
    ["“Small daily improvements in mobility lead to lasting pain-free living.”", "Movement Hub Clinical Team"],
    ["“Strength does not come from what you can do. It comes from overcoming what you once thought you couldn’t.”", "Rikki Rogers"],
    ["“Consistency in physiotherapy builds recovery faster than intensity alone.”", "Movement Hub Rehab"]
  ];

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ── CLOCK ── */
  function updateClock() {
    var now = new Date();
    var h = now.getHours();
    var m = now.getMinutes();
    var s = now.getSeconds();
    var ampm = h >= 12 ? "pm" : "am";
    var h12 = h % 12 || 12;
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    $("clockTime").textContent = pad(h12) + ":" + pad(m) + ":" + pad(s) + " " + ampm;
    $("ambientClock").textContent = pad(h12) + ":" + pad(m);

    var dateText = now.toLocaleDateString("en-IN", {
      weekday: "long", day: "numeric", month: "short", year: "numeric"
    });
    $("clockDate").textContent = dateText;
    $("ambientDate").textContent = dateText;

    if (state.lastUpdatedAt) {
      var ago = Math.max(0, Math.floor((Date.now() - state.lastUpdatedAt) / 1000));
      var badge = $("syncBadge");
      if (badge && badge.className.indexOf("offline") === -1) {
        badge.textContent = "LIVE · " + ago + "s";
      }
    }
  }

  /* ── SCENES & AUTO-ROTATE ── */
  function setScene(idx, fromUser) {
    state.scene = ((idx % SCENES) + SCENES) % SCENES;
    var scenes = document.querySelectorAll(".scene");
    var tabs = document.querySelectorAll(".tab");
    for (var i = 0; i < scenes.length; i++) {
      scenes[i].classList.toggle("active", i === state.scene);
    }
    for (var j = 0; j < tabs.length; j++) {
      tabs[j].classList.toggle("active", j === state.scene);
    }
    if (fromUser && state.autoRotate) {
      state.rotateStartedAt = Date.now();
    }
  }

  function updateRotateBar() {
    var bar = $("rotateBar");
    var btn = $("autoBtn");
    btn.classList.toggle("active", state.autoRotate);
    btn.textContent = state.autoRotate ? "⟳ Auto" : "❚❚ Paused";
    if (!state.autoRotate) {
      bar.style.width = "0%";
      return;
    }
    var elapsed = Date.now() - state.rotateStartedAt;
    var pct = Math.min(100, (elapsed / SCENE_ROTATE_MS) * 100);
    bar.style.width = pct + "%";
    if (elapsed >= SCENE_ROTATE_MS) {
      state.rotateStartedAt = Date.now();
      setScene(state.scene + 1, false);
    }
  }

  /* ── AUDIO CHIME + VOICE ── */
  function ensureAudio() {
    try {
      if (!state.audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) state.audioCtx = new AC();
      }
      if (state.audioCtx && state.audioCtx.state === "suspended") {
        state.audioCtx.resume().catch(function () {});
      }
    } catch (e) {}
  }

  function playChime() {
    if (state.soundMode === "off") return;
    try {
      ensureAudio();
      var ctx = state.audioCtx;
      if (!ctx) return;
      var now = ctx.currentTime;
      var notes = [
        [523.25, 0.0, 0.55, 0.22],
        [659.25, 0.2, 0.6, 0.24],
        [783.99, 0.4, 0.75, 0.26],
        [1046.5, 0.62, 1.0, 0.14]
      ];
      for (var i = 0; i < notes.length; i++) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(notes[i][0], now + notes[i][1]);
        gain.gain.setValueAtTime(0.0001, now + notes[i][1]);
        gain.gain.linearRampToValueAtTime(notes[i][3], now + notes[i][1] + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + notes[i][1] + notes[i][2]);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + notes[i][1]);
        osc.stop(now + notes[i][1] + notes[i][2]);
      }
    } catch (e) {}
  }

  function speakCall(patient, doctor, room) {
    if (state.soundMode !== "voice") return;
    try {
      if (!("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      var cleanName = String(patient || "").replace(/\b([A-Za-z])\.$/, "$1");
      var u = new SpeechSynthesisUtterance(cleanName + ", please proceed to " + doctor + " in " + room + ".");
      u.lang = "en-IN";
      u.rate = 0.92;
      setTimeout(function () {
        try { window.speechSynthesis.speak(u); } catch (e) {}
      }, 850);
    } catch (e) {}
  }

  function showCallout(item) {
    $("calloutRoom").textContent = String(item.roomOrBay || "CABIN").toUpperCase();
    $("calloutRoomBig").textContent = item.roomOrBay || "Cabin";
    $("calloutPatient").textContent = item.patientName || "Patient";
    $("calloutDoctor").textContent = item.therapistName || "Physiotherapist";

    var overlay = $("calloutOverlay");
    var prog = $("calloutProgress");
    overlay.classList.remove("hidden");
    prog.style.transition = "none";
    prog.style.transform = "scaleX(1)";
    setTimeout(function () {
      prog.style.transition = "transform " + CALLOUT_MS + "ms linear";
      prog.style.transform = "scaleX(0)";
    }, 30);

    playChime();
    speakCall(item.patientName, item.therapistName, item.roomOrBay || "Cabin");

    clearTimeout(state.calloutTimer);
    state.calloutTimer = setTimeout(function () {
      overlay.classList.add("hidden");
    }, CALLOUT_MS);
  }

  /* ── RENDER QR CODES ── */
  function renderQr(url) {
    if (!url || !window.MHQRCode || url === state.lastQrUrl) return;
    state.lastQrUrl = url;
    var targets = ["qrCanvasQueue", "qrCanvasAmbient"];
    for (var i = 0; i < targets.length; i++) {
      var canvas = $(targets[i]);
      if (!canvas) continue;
      try {
        window.MHQRCode.toCanvas(canvas, url, {
          width: canvas.width,
          margin: 1,
          errorCorrectionLevel: "M",
          color: { dark: "#0c2344", light: "#ffffff" }
        });
      } catch (e) {}
    }
  }

  /* ── RENDER CLINIC BOARD ── */
  function renderBoard(d) {
    if (!d) return;
    state.data = d;

    var clinic = d.clinic || {};
    var sum = d.summary || {};
    var therapists = d.therapists || [];
    var nowList = d.nowInSession || [];
    var nextList = d.nextUp || [];

    $("clinicName").textContent = "Stability | Mobility | Strength · ★ 5.0 (50 Google Reviews)";
    var phoneStr = clinic.phone || "+91 90007 07795";
    var hoursText = "Opens " + (clinic.openingTime || "09:00") + " · Call " + phoneStr;
    $("clinicHoursTop").textContent = hoursText;
    $("hoursText").textContent = "Daily · " + (clinic.openingTime || "09:00") + " – " + (clinic.closingTime || "20:00");
    $("hoursPhone").textContent = "For Appointments Call: " + phoneStr;
    $("qrPhone").textContent = "Call: " + phoneStr;

    var isOpen = clinic.isClinicOpen !== false;
    var openPill = $("openPill");
    openPill.textContent = isOpen ? "OPEN" : "CLOSED";
    openPill.className = "open-pill " + (isOpen ? "open" : "closed");

    var hoursBadge = $("hoursStatusBadge");
    hoursBadge.textContent = isOpen ? "OPEN NOW" : "CURRENTLY CLOSED";
    hoursBadge.className = "chip " + (isOpen ? "green-chip" : "gold-chip");

    // KPI bar & Ambient stats
    $("kpiOnDuty").textContent = (sum.onDutyCount != null ? sum.onDutyCount : therapists.length) + " / " + (sum.totalPhysios || therapists.length);
    $("kpiFreeNow").textContent = (sum.freeNowCount || 0) + " Ready";
    $("kpiInSession").textContent = String(sum.inSessionCount || 0);
    $("kpiWaiting").textContent = String(sum.checkedInCount || 0);
    $("kpiOpenSlots").textContent = String(sum.totalFreeSlots || 0);

    $("ambFreeNow").textContent = String(sum.freeNowCount || 0);
    $("ambOpenSlots").textContent = String(sum.totalFreeSlots || 0);
    $("ambSeenToday").textContent = String(sum.completedToday || 0);

    // QR Code — real verified Google Business Profile link
    var qr = d.qr || {};
    var qrUrl = (qr.url && qr.url.indexOf("g.page/r/movement-hub") === -1)
      ? qr.url
      : "https://share.google/Tv9BvrpDuMO1mdT3j";
    var qrLbl = qr.label || "Review & Directions";
    $("qrLabelQueue").textContent = qrLbl;
    $("qrLabelAmbient").textContent = qrLbl;
    renderQr(qrUrl);

    // Doctors & All Slots Grid
    var grid = $("doctorsGrid");
    var colsClass = therapists.length <= 1 ? "cols-1" : therapists.length === 2 ? "cols-2" : "cols-3";
    grid.className = "doctors-grid " + colsClass;
    if (!therapists.length) {
      grid.innerHTML = '<div class="empty-card">No active physiotherapists configured.</div>';
    } else {
      var html = "";
      for (var i = 0; i < therapists.length; i++) {
        var t = therapists[i];
        var cls = t.isFreeNow ? "free" : t.isOnLeave ? "leave" : "busy";
        var accent = t.isOnLeave ? "#475569" : t.isFreeNow ? "#10b981" : (t.colorTag || "#3b82f6");
        var avatarBg = t.isOnLeave ? "#334155" : (t.colorTag || "#173b69");
        var initial = String(t.name || "P").replace(/^(Dr\.?|Dr\s+)/i, "").trim().charAt(0).toUpperCase() || "P";
        var statusTxt = t.isOnLeave ? "ON LEAVE" : t.isFreeNow ? "● FREE NOW" : "● IN SESSION";
        var slots = t.allSlots || [];
        var pct = t.utilizationPercent || 0;

        var barLeft = t.isFreeNow
          ? '<span style="color:#6ee7b7;font-weight:800">✓ Ready for walk-in</span>'
          : t.currentSession
            ? '<span style="color:#cbd5e1">In <strong style="color:#f3d991">' + esc(t.currentSession.roomOrBay) + '</strong> · ~' + esc(t.currentSession.endsAt) + '</span>'
            : t.isOnLeave
              ? '<span style="color:#94a3b8">Not taking visits today</span>'
              : '<span style="color:#cbd5e1">Scheduled today</span>';

        var nextTag = (!t.isOnLeave && t.nextFreeSlot)
          ? '<span class="next-free-tag">NEXT FREE: ' + esc(t.nextFreeSlot) + '</span>'
          : "";

        var slotsHtml = "";
        if (!slots.length) {
          slotsHtml = '<div class="empty-slots">' + (t.isOnLeave ? "On leave today" : "No slots generated for today yet") + '</div>';
        } else {
          slotsHtml = '<div class="slots-grid">';
          for (var s = 0; s < slots.length; s++) {
            var sl = slots[s];
            var sc = sl.status === "AVAILABLE" ? (sl.isPast ? "past" : "avail") : sl.status === "BOOKED" ? "booked" : "blocked";
            slotsHtml += '<div class="slot ' + sc + '">' + esc(sl.time) + '</div>';
          }
          slotsHtml += '</div>';
        }

        html +=
          '<div class="doc-card ' + cls + '">' +
            '<span class="doc-accent" style="background:' + esc(accent) + '"></span>' +
            '<div class="doc-head">' +
              '<div class="doc-identity">' +
                '<div class="doc-avatar" style="background:' + esc(avatarBg) + '">' + esc(initial) + '</div>' +
                '<div style="min-width:0">' +
                  '<div class="doc-name">' + esc(t.name) + '</div>' +
                  '<div class="doc-qual">' + esc(t.qualification || "Physiotherapist") + (t.experienceYears > 0 ? " · " + t.experienceYears + "+ yrs" : "") + '</div>' +
                '</div>' +
              '</div>' +
              '<span class="doc-status ' + cls + '">' + statusTxt + '</span>' +
            '</div>' +
            '<div class="doc-status-bar">' + barLeft + nextTag + '</div>' +
            (!t.isOnLeave && slots.length > 0
              ? '<div class="cap-row"><div class="cap-track"><div class="cap-fill" style="width:' + pct + '%;background:' + (pct >= 80 ? "#e5c67f" : "#10b981") + '"></div></div><span class="cap-label">' + pct + '% booked</span></div>'
              : '') +
            '<div class="slots-head">' +
              '<span class="slots-title">All Slots (' + slots.length + ')</span>' +
              '<div class="slots-counts">' +
                '<span class="sc-free">● ' + (t.freeSlotsCount || 0) + ' Free</span>' +
                '<span class="sc-booked">● ' + (t.bookedSlotsCount || 0) + ' Booked</span>' +
                '<span class="sc-blocked">● ' + (t.blockedSlotsCount || 0) + ' Blocked</span>' +
              '</div>' +
            '</div>' +
            slotsHtml +
          '</div>';
      }
      grid.innerHTML = html;
    }

    // NOW IN SESSION
    $("nowCount").textContent = nowList.length + " Active";
    if (!nowList.length) {
      $("nowList").innerHTML = '<div style="grid-column:1/-1;color:#94a3b8;font-size:13px;padding:18px;text-align:center;border:1px dashed #1f3963;border-radius:8px;">No active sessions right now — physiotherapists ready for walk-ins.</div>';
    } else {
      var nh = "";
      for (var n = 0; n < Math.min(4, nowList.length); n++) {
        var cur = nowList[n];
        nh +=
          '<div class="now-card">' +
            '<div><div class="now-patient">' + esc(cur.patientName) + '</div><div class="now-doc">' + esc(cur.therapistName) + '</div></div>' +
            '<div style="text-align:right"><span class="now-bay">' + esc(cur.roomOrBay) + '</span><div style="font-size:11px;color:#94a3b8;margin-top:4px">' + esc(cur.time) + '</div></div>' +
          '</div>';
      }
      $("nowList").innerHTML = nh;
    }

    // NEXT UP
    $("nextCount").textContent = nextList.length + " Waiting";
    if (!nextList.length) {
      $("nextList").innerHTML = '<div style="color:#94a3b8;font-size:13px;padding:24px;text-align:center;">Queue is clear — walk-in consultations welcome!</div>';
    } else {
      var qh = "";
      for (var q = 0; q < Math.min(7, nextList.length); q++) {
        var nx = nextList[q];
        qh +=
          '<div class="next-row">' +
            '<div class="next-left">' +
              '<span class="q-num">' + esc(nx.queueNo) + '</span>' +
              '<span class="q-patient">' + esc(nx.patientName) + '</span>' +
              '<span style="color:#e5c67f">→</span>' +
              '<span class="q-doc">' + esc(nx.therapistName) + '</span>' +
              (nx.status === "CHECKED_IN" ? '<span class="q-here">HERE</span>' : '') +
            '</div>' +
            '<span class="q-time">' + esc(nx.time) + '</span>' +
          '</div>';
      }
      $("nextList").innerHTML = qh;
    }

    // Detect new call / "Call Again"
    var nextMap = {};
    for (var k = 0; k < nowList.length; k++) {
      var c = nowList[k];
      nextMap[c.id] = c.calledAt || c.id;
    }
    if (state.knownCalls !== null) {
      for (var m = 0; m < nowList.length; m++) {
        var item = nowList[m];
        var tok = item.calledAt || item.id;
        if (!state.knownCalls[item.id] || state.knownCalls[item.id] !== tok) {
          showCallout(item);
          break;
        }
      }
    }
    state.knownCalls = nextMap;

    // Ticker
    var tickerParts = [
      "Movement Hub Physiotherapy & Rehab — Stability | Mobility | Strength",
      "Google Rated 5.0 ★ (50 Reviews)",
      "Services: Arthritis treatment, Back pain, Balance exercise therapy, Foot and ankle pain",
      "4th Floor, Door 3, 13-/1, Vinayaka Nagar, Puppalguda, Hyderabad 500089",
      "For Appointment Call: +91 90007 07795",
      "Opens 9:00 AM · Walk-ins welcome based on open slots"
    ];
    $("tickerInner").textContent = tickerParts.join("   •   ");
  }

  /* ── FETCH BOARD DATA ── */
  function fetchBoard() {
    var badge = $("syncBadge");
    var sep = API_URL.indexOf("?") === -1 ? "?" : "&";
    var xhr = new XMLHttpRequest();
    xhr.open("GET", API_URL + sep + "_t=" + Date.now(), true);
    xhr.timeout = 10000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          var json = JSON.parse(xhr.responseText);
          if (json && json.data) {
            state.lastUpdatedAt = Date.now();
            try { localStorage.setItem("mh_tv_cache", JSON.stringify(json.data)); } catch (e) {}
            badge.className = "sync-badge live";
            badge.textContent = "LIVE · 0s";
            renderBoard(json.data);
            return;
          }
        } catch (e) {}
      }
      badge.className = "sync-badge offline";
      badge.textContent = state.data ? "CACHED · RETRY" : "OFFLINE";
    };
    xhr.send();
  }

  /* ── LIVE WEATHER (Open-Meteo, free & no API key) ── */
  function wmoInfo(code) {
    if (code === 0) return ["Clear Sky", "☀"];
    if (code <= 3) return ["Partly Cloudy", "⛅"];
    if (code <= 48) return ["Hazy / Misty", "🌫"];
    if (code <= 67) return ["Light Rain", "🌧"];
    if (code <= 82) return ["Rain Showers", "🌦"];
    return ["Thunderstorm", "⛈"];
  }

  function fetchWeather() {
    var xhr = new XMLHttpRequest();
    xhr.open("GET", "https://api.open-meteo.com/v1/forecast?latitude=17.385&longitude=78.4867&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=Asia%2FKolkata", true);
    xhr.timeout = 9000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4 || xhr.status !== 200) return;
      try {
        var json = JSON.parse(xhr.responseText);
        var cur = json && json.current;
        if (!cur) return;
        var temp = Math.round(cur.temperature_2m) + "°C";
        var info = wmoInfo(cur.weather_code);
        $("miniWeatherIcon").textContent = info[1];
        $("miniWeatherTemp").textContent = temp;
        $("weatherEmoji").textContent = info[1];
        $("weatherTemp").textContent = temp;
        $("weatherDesc").textContent = info[0];
        $("weatherExtra").textContent = "Humidity " + cur.relative_humidity_2m + "% · Wind " + Math.round(cur.wind_speed_10m) + " km/h";
      } catch (e) {}
    };
    xhr.send();
  }

  /* ── GUIDED STRETCH TIMER ── */
  function renderStretch() {
    var st = STRETCHES[state.stretchIdx];
    $("miniStretchTag").textContent = st.cat;
    $("miniStretchTitle").textContent = st.title;
    $("miniStretchDesc").textContent = st.short;
    $("miniStretchReps").textContent = st.reps;

    $("studioStepBadge").textContent = (state.stretchIdx + 1) + " OF " + STRETCHES.length;
    $("studioCategory").textContent = st.cat;
    $("studioTitle").textContent = st.title;
    $("stretchIllustration").innerHTML = st.svg;
    var sh = "";
    for (var i = 0; i < st.steps.length; i++) sh += "<li>" + esc(st.steps[i]) + "</li>";
    $("studioSteps").innerHTML = sh;

    var dots = "";
    for (var d = 0; d < STRETCHES.length; d++) {
      dots += '<span class="s-dot' + (d === state.stretchIdx ? " active" : "") + '"></span>';
    }
    $("stretchDots").innerHTML = dots;
  }

  function tickStretch() {
    var st = STRETCHES[state.stretchIdx];
    var ratio = 1 - state.stretchSec / st.secs;
    var offset = 326.7 * ratio;
    $("miniTimerSec").textContent = String(state.stretchSec);
    $("studioTimerSec").textContent = String(state.stretchSec);
    $("miniRing").style.strokeDashoffset = String(offset);
    $("studioRing").style.strokeDashoffset = String(offset);

    state.stretchSec -= 1;
    if (state.stretchSec < 0) {
      state.stretchIdx = (state.stretchIdx + 1) % STRETCHES.length;
      state.stretchSec = STRETCHES[state.stretchIdx].secs;
      renderStretch();
    }
  }

  /* ── 4-4-4-4 BOX BREATHING PACER ── */
  function tickBreath() {
    var phases = ["INHALE", "HOLD", "EXHALE", "REST"];
    var idx = Math.floor((state.breathTick % 16) / 4);
    var count = 4 - (state.breathTick % 4);
    $("breathPhase").textContent = phases[idx];
    $("breathCount").textContent = String(count);

    var scale = idx === 0 || idx === 1 ? "scale(1.12)" : "scale(0.76)";
    $("breathCircle").style.transform = scale;
    $("breathHalo").style.transform = idx === 0 || idx === 1 ? "scale(1.22)" : "scale(0.7)";
    $("breathCircle").style.borderColor = idx === 0 ? "#10b981" : idx === 2 ? "#93c5fd" : "#e5c67f";

    var items = document.querySelectorAll(".bl-item");
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle("active", i === idx);
    }
    state.breathTick += 1;
  }

  /* ── ROTATING QUOTES ── */
  function rotateQuote() {
    state.quoteIdx = (state.quoteIdx + 1) % QUOTES.length;
    $("ambientQuote").textContent = QUOTES[state.quoteIdx][0];
    $("ambientAuthor").textContent = "— " + QUOTES[state.quoteIdx][1];
  }

  /* ── EVENTS & TV REMOTE ── */
  function bindEvents() {
    var tabs = document.querySelectorAll(".tab");
    for (var i = 0; i < tabs.length; i++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          ensureAudio();
          setScene(parseInt(btn.getAttribute("data-scene"), 10), true);
        });
      })(tabs[i]);
    }

    $("autoBtn").addEventListener("click", function () {
      state.autoRotate = !state.autoRotate;
      state.rotateStartedAt = Date.now();
      updateRotateBar();
    });

    $("soundBtn").addEventListener("click", function () {
      ensureAudio();
      state.soundMode = state.soundMode === "voice" ? "chime" : state.soundMode === "chime" ? "off" : "voice";
      var btn = $("soundBtn");
      btn.className = "ctrl-btn" + (state.soundMode === "off" ? "" : " sound-on");
      btn.textContent = state.soundMode === "voice" ? "🔊 Voice" : state.soundMode === "chime" ? "🔔 Chime" : "🔇 Muted";
      if (state.soundMode !== "off") playChime();
    });

    window.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight") { setScene(state.scene + 1, true); }
      else if (e.key === "ArrowLeft") { setScene(state.scene - 1, true); }
      else if (e.key === "1") { setScene(0, true); }
      else if (e.key === "2") { setScene(1, true); }
      else if (e.key === "3") { setScene(2, true); }
      else if (e.key === "4") { setScene(3, true); }
      else if (e.key === "a" || e.key === "A" || e.key === " " || e.key === "Enter") {
        state.autoRotate = !state.autoRotate;
        state.rotateStartedAt = Date.now();
        updateRotateBar();
      } else if (e.key === "m" || e.key === "M") {
        $("soundBtn").click();
      } else if (e.key === "r" || e.key === "R") {
        fetchBoard();
      }
    });

    document.addEventListener("click", ensureAudio);
  }

  /* ── INIT ── */
  function init() {
    bindEvents();
    renderStretch();
    updateClock();
    tickStretch();
    tickBreath();

    // Instant cached display before live API responds
    try {
      var cached = localStorage.getItem("mh_tv_cache");
      if (cached) renderBoard(JSON.parse(cached));
    } catch (e) {}

    fetchBoard();
    fetchWeather();

    setInterval(updateClock, 1000);
    setInterval(tickStretch, 1000);
    setInterval(tickBreath, 1000);
    setInterval(updateRotateBar, 250);
    setInterval(fetchBoard, FETCH_MS);
    setInterval(fetchWeather, 30 * 60 * 1000);
    setInterval(rotateQuote, 14000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

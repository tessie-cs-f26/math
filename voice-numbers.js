// Hears spoken numbers from 0 to 100, entirely in the browser: the sound is never sent anywhere or saved.
// Speech recognition is Vosk (see voice/README.md), told to expect only number words.
(function(){
  var RATE = 16000, BLOCK = 160;                                    // 10 milliseconds
  var ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
  var TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  function say(n){ return n < 20 ? ONES[n] : n === 100 ? "one hundred" : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : ""); }
  function grammar(max){ var g = ["oh", "[unk]"]; for (var i = 0; i <= max; i++) g.push(say(i)); if (max >= 100) g.push("a hundred"); return JSON.stringify(g); }

  // words to a number: "fifty six", "one hundred", or digits one at a time ("five six")
  function toNumber(text){
    var w = text.replace(/\[unk\]/g, " ").trim().split(/\s+/).filter(Boolean).map(function(x){ return x === "oh" ? "zero" : x; });
    if (!w.length) return null;
    if (w[w.length - 1] === "hundred") return w.length === 1 || (w.length === 2 && (w[0] === "one" || w[0] === "a")) ? 100 : null;
    var v = w.map(function(x){ var o = ONES.indexOf(x), t = TENS.indexOf(x, 2); return o >= 0 ? o : t > 0 ? t * 10 : NaN; });
    if (v.some(isNaN)) return null;
    if (v.length === 1) return v[0];
    if (v.length === 2 && v[0] >= 20 && v[1] >= 1 && v[1] <= 9) return v[0] + v[1];
    if (v.length <= 3 && v.every(function(x){ return x <= 9; }) && v[0] > 0){ var n = +v.join(""); return n <= 100 ? n : null; }
    return null;
  }
  // pairs that sound nearly the same: thirteen and thirty, twenty and forty
  function alike(a, b){
    if (a > b){ var t = a; a = b; b = t; }
    return (a >= 13 && a <= 19 && b === (a - 10) * 10) || (a >= 20 && a <= 29 && b === a + 20);
  }

  // ----- where words start and end -----
  function Listener(rate, h){
    this.h = h; this.step = rate / RATE; this.pos = 0; this.last = 0; this.ring = new Float32Array(RATE * 4); this.n = 0;
    this.block = 0; this.sum = 0; this.lp = 0; this.floor = 0.002; this.hot = 0; this.quiet = 0; this.on = -1; this.peak = 0; this.level = 0;
  }
  Listener.prototype.push = function(x){
    for (var i = 0; i < x.length; i++){
      while (this.pos <= i){ var f = this.pos - i + 1; this.add(this.last * (1 - f) + x[i] * f); this.pos += this.step; }
      this.last = x[i];
    }
    this.pos -= x.length;
  };
  Listener.prototype.add = function(v){
    this.ring[this.n++ % this.ring.length] = v;
    this.lp += (v - this.lp) * 0.05; var h = v - this.lp; this.sum += h * h;
    if (++this.block === BLOCK){ var r = Math.sqrt(this.sum / BLOCK); this.block = 0; this.sum = 0; this.tick(r); }
  };
  Listener.prototype.slice = function(a, b){
    a = Math.max(0, a, this.n - this.ring.length); var o = new Float32Array(Math.max(0, b - a));
    for (var i = 0; i < o.length; i++) o[i] = this.ring[(a + i) % this.ring.length];
    return o;
  };
  Listener.prototype.tick = function(r){
    this.level = r;
    if (this.on < 0){
      var loud = r > Math.max(this.floor * 3.5, 0.004);
      this.floor = Math.max(1e-5, r < this.floor ? this.floor * 0.8 + r * 0.2 : Math.min(this.floor * 1.015, this.floor * 0.98 + r * 0.02 + 1e-6));
      if (!loud){ this.hot = 0; return; }
      if (++this.hot < 4) return;                                   // 40 ms of sound starts a word
      this.on = this.n - this.hot * BLOCK; this.hot = 0; this.quiet = 0; this.peak = r;
      this.sent = Math.max(0, this.on - 0.25 * RATE);               // a little of what came before, for the soft first sounds
      this.h.start(this.on);
    } else {
      this.peak = Math.max(this.peak, r);
      if (r < Math.max(this.floor * 2.2, this.peak * 0.07)) this.quiet++; else this.quiet = 0;
      // 150 ms of quiet is a pause: a right answer is taken then. Anything else waits for 450 ms, in case "fifty" is followed by "six".
      var len = (this.n - this.on) / RATE, paused = this.quiet >= 15, over = this.quiet >= (this.h.done() ? 10 : 45) || len > 3;
      if (over || this.quiet === 15 || this.n - this.sent >= 0.06 * RATE){ this.h.sound(this.slice(this.sent, this.n), paused); this.sent = this.n; }
      if (over){
        if (len > 3) this.floor = Math.max(this.floor, r * 0.5);    // a steady noise, not a word
        this.on = -1; this.h.end();
      }
    }
  };

  // ----- one utterance at a time through the recognizer -----
  // o.expect() gives the answer wanted now; it only decides when to answer early and how to settle sound-alikes
  function Hearing(rec, o){
    var cur = null, sent = [];
    function deliver(u, v){ u.done = true; o.onWord({value: v, at: u.at, text: u.text}); }
    function reply(text, result){
      var s = sent.shift(); if (!s) return; var u = s.u, want = o.expect ? o.expect() : null, v;
      u.text = ((u.kept || "") + " " + text).trim(); if (result && !s.last) u.kept = u.text;
      if (u.done) return;
      v = toNumber(u.text);
      if (sent.some(function(x){ return x.u !== u; }) && !s.last) return;                    // already on to the next one
      var match = v != null && want != null && (v === want || (s.paused && alike(v, want)));
      // before any pause, a match is taken only if it can't be the start of a longer number
      if (match && (s.paused || s.last || (v < 20 && [1, 4, 6, 7, 8, 9].indexOf(v) < 0) || (v > 20 && v % 10))) return deliver(u, want);
      if (!s.last) return;
      if (v == null && !u.text.replace(/\[unk\]/g, "").trim() && u.short) return;            // a tap or a click
      deliver(u, v);
    }
    rec.on("partialresult", function(m){ reply(m.result.partial || "", false); });
    rec.on("result", function(m){ reply(m.result.text || "", true); });
    return {
      start: function(at){ cur = {at: at, len: 0, text: ""}; },
      sound: function(x, paused){ if (!cur) return; cur.len += x.length; sent.push({u: cur, paused: paused}); rec.acceptWaveformFloat(x, RATE); },
      end: function(){ if (!cur) return; cur.short = cur.len < 0.85 * RATE; sent.push({u: cur, last: true}); rec.retrieveFinalResult(); cur = null; },
      done: function(){ return !!cur && cur.done; },
      busy: function(){ return !!cur && !cur.done || sent.some(function(s){ return !s.u.done; }); }
    };
  }

  var engine = null;                                                // kept once loaded, so switching voice off and on is quick
  function load(dir){
    if (engine) return engine;
    engine = new Promise(function(ok, no){
      if (window.Vosk) return ok();
      var s = document.createElement("script"); s.src = dir + "vosk.js"; s.onload = ok; s.onerror = function(){ no(new Error("engine")); }; document.head.appendChild(s);
    }).then(function(){ return window.Vosk.createModel(dir + "numbers-model.tar.gz", -1); });
    engine.catch(function(){ engine = null; });
    return engine;
  }
  // open({max, expect, onWord, onStart, onLevel}) resolves to {stop, busy}; a word has at = performance.now() when it began
  function open(o){
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !window.WebAssembly || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error("unsupported"));
    var ctx = new AC(), media = null, node = null, rec = null, hear = null, dead = false;
    if (ctx.state === "suspended") ctx.resume();
    function stop(){ dead = true; if (media) media.getTracks().forEach(function(t){ t.stop(); }); if (node) try { node.disconnect(); } catch(e){} if (rec) try { rec.remove(); } catch(e){} if (ctx.state !== "closed") ctx.close(); }
    return navigator.mediaDevices.getUserMedia({audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true}}).then(function(m){
      media = m; if (o.onMic) o.onMic(); return load(o.dir || "voice/");
    }).then(function(model){
      if (dead) throw new Error("stopped");
      rec = new model.KaldiRecognizer(RATE, grammar(o.max || 100)); hear = Hearing(rec, o);
      var base = Infinity, li = new Listener(ctx.sampleRate, {start: function(n){ var at = base + n / RATE * 1000; hear.start(at); if (o.onStart) o.onStart(at); }, sound: hear.sound, end: hear.end, done: hear.done});
      function take(x){ if (dead) return; li.push(x); base = Math.min(base + 0.002, performance.now() - li.n / RATE * 1000); if (o.onLevel) o.onLevel(li.level); }
      var src = ctx.createMediaStreamSource(media), mute = ctx.createGain(); mute.gain.value = 0; mute.connect(ctx.destination);
      function old(){ node = ctx.createScriptProcessor(512, 1, 1); node.onaudioprocess = function(e){ take(e.inputBuffer.getChannelData(0)); }; src.connect(node); node.connect(mute); }
      if (!ctx.audioWorklet || !window.AudioWorkletNode) return old();
      var code = "registerProcessor('grab',class extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(512);this.k=0}process(i){var x=i[0][0];if(x)for(var j=0;j<x.length;j++){this.b[this.k++]=x[j];if(this.k===512){this.port.postMessage(this.b);this.b=new Float32Array(512);this.k=0}}return true}})";
      return ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], {type: "text/javascript"}))).then(function(){ node = new AudioWorkletNode(ctx, "grab"); node.port.onmessage = function(e){ take(e.data); }; src.connect(node); node.connect(mute); }, old);
    }).then(function(){ return {stop: stop, busy: function(){ return hear.busy(); }}; }, function(e){ stop(); throw e; });
  }
  window.VoiceNumbers = {open: open, toNumber: toNumber, alike: alike};
})();

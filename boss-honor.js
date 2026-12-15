/* Boss rush games: sign-in, play log and Ring of Honor (shared by every boss rush game).
   A page needs: <script src="scores-config.js"></script> and <script src="boss-honor.js"></script>,
   a <div id="name-section"> on the start screen, and a <div id="ring-of-honor"> on the win screen.
   Then: BossHonor.renderSignIn(), BossHonor.signedIn() before starting, and
   BossHonor.finish(gameId, won, bossResults) when a run ends. */
window.BossHonor = (function(){
  var URL = (typeof window.TRIVIA_SCORE_URL === "string") ? window.TRIVIA_SCORE_URL.trim() : "";
  function esc(s){ return String(s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]; }); }
  function getName(){
    try { return (localStorage.getItem("trivia:name") || localStorage.getItem("br_playerName") || "").trim(); } catch(e){ return ""; }
  }
  function setName(n){ try { localStorage.setItem("trivia:name", n); localStorage.setItem("br_playerName", n); } catch(e){} }
  var NOTE = "Your name only shows up if you beat every boss: then you join the Ring of Honor. No scores, no ranking.";
  function renderSignIn(){
    var el = document.getElementById("name-section");
    if (!el) return;
    var name = getName();
    if (name){
      el.innerHTML = '<span class="muted">Playing as <b>' + esc(name) + '</b> &middot; <a href="#" id="bh-notme">not you?</a></span>' +
        '<p class="muted" style="font-size:13px;margin:6px 0 0;">' + NOTE + '</p>';
      document.getElementById("bh-notme").onclick = function(e){ e.preventDefault(); setName(""); renderSignIn(); };
    } else {
      el.innerHTML = '<label class="muted" for="player-name-input"><b>Sign in</b> with your first name and last initial:</label><br>' +
        '<input id="player-name-input" type="text" placeholder="First name + last initial" maxlength="15" autocomplete="off" style="margin-top:6px;">' +
        '<p class="muted" style="font-size:13px;margin:6px 0 0;">' + NOTE + '</p>' +
        '<p id="bh-need" style="color:#c0392b;font-size:14px;margin:6px 0 0;display:none;">Please sign in first.</p>';
    }
  }
  // true when there's a name (saves a newly typed one); otherwise asks for it
  function signedIn(){
    var input = document.getElementById("player-name-input");
    if (input){
      var v = input.value.trim();
      if (!v){ var need = document.getElementById("bh-need"); if (need) need.style.display = "block"; input.focus(); return false; }
      setName(v);
    }
    return !!getName();
  }
  // logs the run; after a win, shows everyone in the Ring of Honor (oldest win first, each person once)
  function finish(game, won, results){
    var box = document.getElementById("ring-of-honor");
    if (box){ box.innerHTML = ""; box.style.display = "none"; }
    if (!URL) return;
    var name = getName() || "";
    var bosses = (results || []).map(function(r){ return r === "defeated" ? "D" : "E"; }).join(",");
    var q = "action=run&game=" + encodeURIComponent(game) + "&name=" + encodeURIComponent(name) +
            "&won=" + (won ? 1 : 0) + "&bosses=" + encodeURIComponent(bosses);
    if (won && box){ box.style.display = "block"; box.innerHTML = '<p class="muted center">Opening the Ring of Honor…</p>'; }
    fetch(URL + "?" + q).then(function(r){ return r.json(); }).then(function(d){
      if (!won || !box) return;
      if (!d || !d.ok || !d.ring){ box.innerHTML = '<p class="muted center">' + esc((d && d.error) || "Couldn’t reach the Ring of Honor right now.") + '</p>'; return; }
      var me = name.toLowerCase().replace(/\s+/g, " ");
      box.innerHTML = '<h2 class="center" style="margin:16px 0 4px;">🏅 Ring of Honor</h2>' +
        '<p class="muted center" style="margin:0 0 10px;font-size:14px;">Everyone who has beaten every boss, in the order they did it.</p>' +
        '<ol class="ring-list">' + d.ring.map(function(r){
          var mine = String(r.name).toLowerCase().replace(/\s+/g, " ") === me;
          return '<li' + (mine ? ' class="me"' : '') + '>' + esc(r.name) + '</li>';
        }).join("") + '</ol>';
    }).catch(function(){ if (won && box) box.innerHTML = '<p class="muted center">Couldn’t reach the Ring of Honor right now.</p>'; });
  }
  var css = document.createElement("style");
  css.textContent = ".ring-list{list-style:none;padding:0;margin:0 auto 16px;display:flex;flex-wrap:wrap;justify-content:center;gap:6px 14px}" +
    ".ring-list li{font-weight:600;white-space:nowrap}.ring-list li::before{content:'⭐ '}" +
    ".ring-list li.me{color:#b7791f}";
  document.head.appendChild(css);
  return {renderSignIn: renderSignIn, signedIn: signedIn, finish: finish};
})();

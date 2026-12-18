// Paste the web app address from Apps Script between the quotes (it ends in /exec).
// Leave it empty to turn the class leaderboard off; personal best scores still work.
window.TRIVIA_SCORE_URL = "https://script.google.com/macros/s/AKfycbwCGnlhp1mU9hMzu8brCJdEx6J5k0QvAitdjFbR2dJwzFl70KoCJh0idLgkYjnZk_tF5w/exec";

// Device code: each browser makes a random 8-character code once and keeps it (shared by the math, trivia and
// bridge games). It is added to every posted score, boss rush run and Pig game, so the Sheet's Device column shows when
// several names come from one device. It says nothing about who or where the player is.
(function(){
  var dev = "";
  try {
    dev = localStorage.getItem("tessie:device") || "";
    if (!/^[a-z0-9]{8}$/.test(dev)){
      dev = (Math.random().toString(36).slice(2) + "00000000").slice(0, 8);
      localStorage.setItem("tessie:device", dev);
    }
  } catch(e){ dev = ""; }
  window.TRIVIA_DEVICE = dev;
  var base = window.TRIVIA_SCORE_URL, orig = window.fetch;
  if (!dev || !base || !orig) return;
  window.fetch = function(input, init){
    try {
      if (typeof input === "string" && input.indexOf(base) === 0 && /[?&]action=(add|run|pig)(&|$)/.test(input) && input.indexOf("device=") < 0)
        input += "&device=" + dev;
    } catch(e){}
    return orig.call(this, input, init);
  };
})();

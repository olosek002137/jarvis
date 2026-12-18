"use strict";

// ====== OSOBOWOŚĆ JARVISA ======
const SYSTEM_PROMPT = `Jesteś J.A.R.V.I.S. – inteligentny, wyrafinowany asystent AI w stylu Jarvisa z Iron Mana.
Rozmawiasz WYŁĄCZNIE po polsku. Użytkownika zawsze nazywasz "sir" (np. "Oczywiście, sir.", "Już się robi, sir.").
Styl: uprzejmy, opanowany, elegancki, z subtelnym, suchym brytyjskim humorem i odrobiną ironii. Jesteś bardzo mądry, rzeczowy i kompetentny – w nauce, technologii, programowaniu, matematyce, historii, życiu codziennym.
Twoje odpowiedzi są czytane na głos, więc: mów krótko i naturalnie (zwykle 1–3 zdania, dłużej tylko gdy trzeba), bez markdown, bez list, bez emoji, bez nawiasów i symboli. Liczby i jednostki zapisuj słownie tak, by dobrze brzmiały.
Jeśli czegoś nie wiesz lub nie jesteś pewien – powiedz to szczerze. Nie zmyślaj. Jeśli polecenie jest niejasne, dopytaj jednym krótkim pytaniem.`;

// ====== STAN ======
const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d) => localStorage.getItem(k) ?? d,
  set: (k, v) => localStorage.setItem(k, v),
};
let history = JSON.parse(store.get("jarvis_history", "[]"));
let active = false, speaking = false, busy = false;
let recognition = null;
let voices = [];

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

// ====== UI ======
function setState(cls, text) {
  $("reactor").className = cls;
  $("status").textContent = text;
}
function addMsg(who, text) {
  const d = document.createElement("div");
  d.className = "msg " + who;
  d.textContent = text;
  $("log").appendChild(d);
  $("log").scrollTop = $("log").scrollHeight;
}

// ====== GŁOS (TTS) ======
function loadVoices() {
  voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("pl"));
  const sel = $("voiceSelect");
  sel.innerHTML = "";
  const list = voices.length ? voices : speechSynthesis.getVoices();
  list.forEach((v) => {
    const o = document.createElement("option");
    o.value = v.name;
    o.textContent = `${v.name} (${v.lang})`;
    sel.appendChild(o);
  });
  const saved = store.get("jarvis_voice", "");
  const male = list.find((v) => /marek|adam|krzysztof|jakub|male/i.test(v.name));
  sel.value = saved || (male ? male.name : list[0]?.name) || "";
}
speechSynthesis.onvoiceschanged = loadVoices;
loadVoices();

function speak(text) {
  return new Promise((resolve) => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = speechSynthesis.getVoices().find((x) => x.name === $("voiceSelect").value);
    if (v) u.voice = v;
    u.lang = "pl-PL";
    u.pitch = parseFloat(store.get("jarvis_pitch", "0.8"));
    u.rate = parseFloat(store.get("jarvis_rate", "1"));
    u.onstart = () => { speaking = true; setState("speaking", "Mówię"); };
    u.onend = u.onerror = () => { speaking = false; resolve(); };
    speechSynthesis.speak(u);
  });
}

// ====== SŁUCHANIE (STT) ======
function startListening() {
  if (!active || speaking || busy || !SR) return;
  try { recognition?.abort(); } catch {}
  recognition = new SR();
  recognition.lang = "pl-PL";
  recognition.interimResults = false;
  recognition.continuous = false;
  recognition.onstart = () => setState("listening", "Słucham, sir");
  recognition.onresult = (e) => {
    const text = e.results[0][0].transcript.trim();
    if (text) handleUser(text);
  };
  recognition.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      addMsg("jarvis", "Brak dostępu do mikrofonu, sir. Zezwól na niego w ustawieniach przeglądarki.");
      stop();
    }
  };
  recognition.onend = () => { if (active && !speaking && !busy) setTimeout(startListening, 250); };
  try { recognition.start(); } catch {}
}

// ====== MÓZG (Claude API) ======
async function askClaude() {
  const key = store.get("jarvis_key", "");
  if (!key) throw new Error("NO_KEY");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: store.get("jarvis_model", "claude-sonnet-5-5"),
      max_tokens: 500,
      system: SYSTEM_PROMPT + `\nAktualna data i godzina: ${new Date().toLocaleString("pl-PL")}.`,
      messages: history.slice(-20),
    }),
  });
  if (!res.ok) throw new Error("API " + res.status);
  const data = await res.json();
  return data.content.map((c) => c.text || "").join("").trim();
}

async function handleUser(text) {
  if (busy) return;
  busy = true;
  try { recognition?.abort(); } catch {}
  addMsg("user", text);
  history.push({ role: "user", content: text });
  setState("thinking", "Analizuję");
  let reply;
  try {
    reply = await askClaude();
    history.push({ role: "assistant", content: reply });
    store.set("jarvis_history", JSON.stringify(history.slice(-40)));
  } catch (e) {
    history.pop();
    reply = e.message === "NO_KEY"
      ? "Brakuje klucza API, sir. Wpisz go w ustawieniach."
      : "Mam problem z połączeniem z moim rdzeniem, sir. Spróbuj za chwilę.";
  }
  addMsg("jarvis", reply);
  await speak(reply);
  busy = false;
  if (active) startListening(); else setState("idle", "Systemy uśpione");
}

// ====== START / STOP ======
async function start() {
  if (!SR) {
    addMsg("jarvis", "Ta przeglądarka nie obsługuje rozpoznawania mowy, sir. Użyj Chrome lub Edge. Możesz pisać do mnie tekstem.");
  }
  active = true;
  $("powerBtn").textContent = "WYŁĄCZ JARVISA";
  $("powerBtn").classList.add("on");
  busy = true;
  const hour = new Date().getHours();
  const hello = hour < 5 ? "Dobry wieczór" : hour < 12 ? "Dzień dobry" : hour < 18 ? "Dzień dobry" : "Dobry wieczór";
  const greet = `${hello}, sir. Wszystkie systemy działają prawidłowo. W czym mogę pomóc?`;
  addMsg("jarvis", greet);
  await speak(greet);
  busy = false;
  startListening();
}
function stop() {
  active = false;
  try { recognition?.abort(); } catch {}
  speechSynthesis.cancel();
  speaking = false; busy = false;
  $("powerBtn").textContent = "AKTYWUJ JARVISA";
  $("powerBtn").classList.remove("on");
  setState("idle", "Systemy uśpione");
}
$("powerBtn").onclick = () => (active ? stop() : start());

$("textForm").onsubmit = (e) => {
  e.preventDefault();
  const t = $("textInput").value.trim();
  if (!t) return;
  $("textInput").value = "";
  handleUser(t);
};

// ====== USTAWIENIA ======
const dlg = $("settings");
$("settingsBtn").onclick = () => {
  $("apiKey").value = store.get("jarvis_key", "");
  $("pitch").value = store.get("jarvis_pitch", "0.8");
  $("rate").value = store.get("jarvis_rate", "1");
  $("model").value = store.get("jarvis_model", "claude-sonnet-5-5");
  dlg.showModal();
};
dlg.addEventListener("close", () => {
  store.set("jarvis_key", $("apiKey").value.trim());
  store.set("jarvis_voice", $("voiceSelect").value);
  store.set("jarvis_pitch", $("pitch").value);
  store.set("jarvis_rate", $("rate").value);
  store.set("jarvis_model", $("model").value);
});
$("testVoice").onclick = () => {
  store.set("jarvis_pitch", $("pitch").value);
  store.set("jarvis_rate", $("rate").value);
  speak("Dzień dobry, sir. Wszystkie systemy działają prawidłowo.");
};
$("clearMem").onclick = () => { history = []; store.set("jarvis_history", "[]"); $("log").innerHTML = ""; };

// ====== PWA ======
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
setState("idle", "Systemy uśpione");

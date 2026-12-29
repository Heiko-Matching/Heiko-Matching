// 勉強用BGM
// ログイン後の各ページで読み込む。サーバー（GAS・Firebase）とは通信せず、bgm フォルダの音声ファイルを再生するだけ。
// 曲を増やすときは、bgm フォルダに mp3 を置いて、下の一覧に1行足す（自作か、利用が許可された音源だけにする）。
(function () {
    "use strict";
    if (window.heikoBgm || !document.querySelector(".navbar")) return;

    const TRACKS = [
        { id: "lofi", name: "ローファイ", note: "ゆったりしたビート", src: "bgm/lofi.mp3?v=20261230a" },
        { id: "piano", name: "ゆったりピアノ", note: "静かなピアノ", src: "bgm/piano.mp3?v=20261230a" },
        { id: "rain", name: "雨の音", note: "雨が降り続く音", src: "bgm/rain.mp3?v=20261230a" },
        { id: "waves", name: "波の音", note: "寄せては返す波", src: "bgm/waves.mp3?v=20261230a" },
        { id: "noise", name: "集中ノイズ", note: "まわりの音をやわらげる低い音", src: "bgm/noise.mp3?v=20261230a" }
    ];
    const PREF_KEY = "heiko-bgm";            // 選んだ曲と音量（この端末に保存）
    const SESSION_KEY = "heiko-bgm-playing"; // 再生中の曲と位置（このタブだけ。ページを移動したとき続きから流す）
    const TALL_LAYOUT = "not all and (min-width:769px) and (min-aspect-ratio:1/1)"; // theme.css の縦長レイアウトと同じ条件
    const NOTE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>';
    const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L9.2 4.5a.8.8 0 0 0-1.2.7Z"/></svg>';
    const PAUSE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>';

    function read(store, key) {
        try { return JSON.parse(window[store].getItem(key) || "null") || {}; } catch (error) { return {}; }
    }
    function write(store, key, value) {
        try {
            if (value) window[store].setItem(key, JSON.stringify(value));
            else window[store].removeItem(key);
        } catch (error) { /* 保存できない環境でも再生は続ける */ }
    }

    const pref = read("localStorage", PREF_KEY);
    let track = TRACKS.find(item => item.id === pref.track) || TRACKS[0];
    let wantsPlay = false;  // 利用者が「流す」を選んでいる状態
    let waitingTap = false; // ブラウザの制限で、画面に触れるまで再開できない状態
    let failed = false;

    const audio = new Audio();
    audio.preload = "none";
    audio.loop = true;
    audio.volume = Number.isFinite(pref.volume) ? Math.min(1, Math.max(0, pref.volume)) : 0.5;

    // iPhone・iPad は、ページから音量を変えられない（本体の音量ボタンを使う）
    const volumeProbe = new Audio();
    volumeProbe.volume = 0.37;
    const canSetVolume = Math.abs(volumeProbe.volume - 0.37) < 0.01;

    // 別のタブで流し始めたら、こちらは止める（二重に鳴らさない）
    const channel = "BroadcastChannel" in window ? new BroadcastChannel("heiko-bgm") : null;
    if (channel) channel.onmessage = event => { if (event.data === "play" && wantsPlay) pause(); };

    function savePref() {
        write("localStorage", PREF_KEY, { track: track.id, volume: audio.volume });
    }
    function saveSession() {
        // ログアウトしたあとは続きから流さない
        const loggedIn = Boolean(localStorage.getItem("sessionToken"));
        write("sessionStorage", SESSION_KEY, wantsPlay && loggedIn ? { track: track.id, time: audio.currentTime || resumeAt } : null);
    }

    let resumeAt = 0;
    function load(time) {
        resumeAt = time || 0;
        audio.src = track.src;
        failed = false;
    }
    audio.addEventListener("loadedmetadata", () => {
        if (resumeAt > 0 && resumeAt < audio.duration) audio.currentTime = resumeAt;
        resumeAt = 0;
    });

    function play() {
        wantsPlay = true;
        if (!audio.src || failed) load(resumeAt);
        const started = audio.play();
        render();
        if (!started) return;
        started.then(() => {
            waitingTap = false;
            if (channel) channel.postMessage("play");
            updateMediaSession();
            render();
        }).catch(error => {
            if (error && error.name === "NotAllowedError") {
                waitingTap = true;
                render();
            }
            // 曲の切り替えで中断したときと、読み込みの失敗（error イベントで扱う）は何もしない
        });
    }
    function pause() {
        wantsPlay = false;
        waitingTap = false;
        audio.pause();
        saveSession();
        render();
    }
    function toggle() {
        if (wantsPlay && !waitingTap) pause(); else play();
    }
    function select(id, start) {
        const next = TRACKS.find(item => item.id === id);
        if (!next) return;
        if (next !== track || !audio.src) { track = next; load(0); savePref(); }
        if (start) play(); else render();
    }
    function step(offset) {
        select(TRACKS[(TRACKS.indexOf(track) + offset + TRACKS.length) % TRACKS.length].id, true);
    }

    audio.addEventListener("error", () => {
        if (!audio.src) return;
        failed = true;
        wantsPlay = false;
        waitingTap = false;
        saveSession();
        render();
    });
    // イヤホンを外したときや通話など、端末の側で止まったときも表示を合わせる
    audio.addEventListener("pause", () => {
        if (!wantsPlay || audio.ended || leaving) return;
        wantsPlay = false;
        saveSession();
        render();
    });
    audio.addEventListener("playing", () => { wantsPlay = true; waitingTap = false; render(); });

    let leaving = false;
    window.addEventListener("pagehide", () => { saveSession(); leaving = true; });
    window.addEventListener("pageshow", event => {
        leaving = false;
        // 「戻る」で前の画面がそのまま復元されたとき
        if (event.persisted) {
            const session = read("sessionStorage", SESSION_KEY);
            wantsPlay = false;
            audio.pause();
            if (session.track) resume(session); else render();
        }
    });
    window.setInterval(() => { if (wantsPlay && !audio.paused) saveSession(); }, 5000);

    // 触れるまで再開できないときは、最初の操作に合わせて再開する
    ["pointerup", "keydown"].forEach(type => document.addEventListener(type, event => {
        if (!waitingTap || (event.target.closest && event.target.closest(".bgm-panel, .bgm-open"))) return;
        play();
    }, true));

    function updateMediaSession() {
        if (!("mediaSession" in navigator) || !window.MediaMetadata) return;
        navigator.mediaSession.metadata = new MediaMetadata({ title: track.name, artist: "平工マッチング 勉強用BGM", artwork: [{ src: "icon-192.png", sizes: "192x192", type: "image/png" }] });
        const handlers = { play: play, pause: pause, previoustrack: () => step(-1), nexttrack: () => step(1) };
        Object.keys(handlers).forEach(name => {
            try { navigator.mediaSession.setActionHandler(name, handlers[name]); } catch (error) { /* 対応していない操作は省く */ }
        });
    }

    // ===== 画面 =====
    const style = document.createElement("style");
    style.textContent = `
.bgm-open { cursor:pointer; }
.bgm-open.is-on .nav-icon, .bgm-open.is-on .nav-label { color:var(--ui-green)!important; }
.bgm-open.is-on .nav-label { font-weight:700; }
.bgm-chip { display:none; align-items:center; gap:5px; margin:0 0 0 auto; min-height:40px; padding:6px 13px 6px 10px; border:1px solid var(--ui-line); border-radius:999px; background:var(--ui-paper); color:var(--ui-ink); font-size:13px; font-weight:700; line-height:1; white-space:nowrap; box-shadow:none; }
.bgm-chip svg { width:18px; height:18px; flex:0 0 auto; }
.bgm-chip.is-on { background:var(--ui-green); border-color:var(--ui-green); color:var(--ui-paper); }
.bgm-chip.is-icon { width:40px; padding:0; justify-content:center; }
.bgm-chip.is-icon span { display:none; }
.bgm-chip.is-float { position:fixed; z-index:110; right:14px; bottom:calc(var(--heiko-tab-h, 58px) + env(safe-area-inset-bottom) + 14px); width:46px; min-height:46px; box-shadow:0 6px 18px rgba(15,23,42,.24); }
body[data-page="chat"] .bgm-chip.is-float { bottom:auto; top:calc(var(--bgm-top, 64px) + 8px); }
@media ${TALL_LAYOUT} {
 html body[data-page="main"] #search-area { position:relative; }
 .bgm-chip.is-home { position:absolute; z-index:1; top:-14px; right:0; min-height:30px; padding:4px 11px 4px 8px; font-size:12px; }
 .bgm-chip.is-home::after { content:""; position:absolute; inset:-8px -6px 0; }
 html body:has(> .navbar) .navbar .nav-secondary > .bgm-nav { display:none!important; }
 .bgm-chip:not([hidden]) { display:inline-flex; }
}
.bgm-panel { position:fixed; z-index:4200; box-sizing:border-box; width:min(340px, calc(100vw - 24px)); max-height:calc(100dvh - 24px); overflow:auto; padding:16px; border:1px solid var(--ui-line); border-radius:18px; background:var(--ui-paper); color:var(--ui-ink); box-shadow:0 18px 48px rgba(15,23,42,.24); text-align:left; }
.bgm-panel[hidden] { display:none!important; }
.bgm-panel svg { width:20px; height:20px; display:block; }
.bgm-head { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:0 0 10px; }
.bgm-head h2 { margin:0; font-size:16px; font-weight:800; line-height:1.4; color:var(--ui-ink); }
.bgm-close { width:40px; height:40px; margin:-8px -8px -8px 0; padding:0; border:0; border-radius:50%; background:transparent; color:var(--ui-muted); font-size:22px; line-height:1; box-shadow:none; }
.bgm-list { display:grid; gap:4px; margin:0; padding:0; list-style:none; }
.bgm-track { display:flex; align-items:center; gap:12px; width:100%; min-height:52px; margin:0; padding:7px 10px; border:0; border-radius:12px; background:transparent; color:var(--ui-ink); text-align:left; box-shadow:none; }
.bgm-panel button { transform:none!important; }
.bgm-track:hover, .bgm-track[aria-pressed="true"] { background:var(--ui-soft); }
.bgm-track-icon { display:grid; place-items:center; flex:0 0 34px; height:34px; border-radius:50%; background:var(--ui-soft); color:var(--ui-green); }
.bgm-track[aria-pressed="true"] .bgm-track-icon { background:var(--ui-green); color:var(--ui-paper); }
.bgm-track-name { display:block; font-size:14px; font-weight:700; line-height:1.4; }
.bgm-track-note { display:block; font-size:12px; font-weight:400; line-height:1.4; color:var(--ui-muted); }
.bgm-volume { display:flex; align-items:center; gap:12px; margin:12px 0 0; padding:12px 2px 0; border-top:1px solid var(--ui-line); font-size:13px; font-weight:700; }
.bgm-volume input { flex:1 1 auto; min-width:0; height:28px; margin:0; padding:0; border:0; background:transparent!important; box-shadow:none!important; accent-color:var(--ui-green); }
.bgm-status { margin:10px 0 0; font-size:12px; line-height:1.6; color:var(--ui-muted); }
.bgm-status.is-error { color:var(--ui-danger); font-weight:700; }
.bgm-chip:focus-visible, .bgm-panel button:focus-visible, .bgm-volume input:focus-visible { outline:3px solid color-mix(in srgb, var(--ui-green) 45%, transparent); outline-offset:2px; }
`;

    const panel = document.createElement("section");
    panel.className = "bgm-panel";
    panel.id = "bgm-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "勉強用BGM");
    panel.innerHTML = `
<div class="bgm-head"><h2>勉強用BGM</h2><button type="button" class="bgm-close" aria-label="BGMの画面を閉じる" data-no-busy>×</button></div>
<ul class="bgm-list">${TRACKS.map(item => `<li><button type="button" class="bgm-track" data-track="${item.id}" data-no-busy><span class="bgm-track-icon"></span><span><span class="bgm-track-name">${item.name}</span><span class="bgm-track-note">${item.note}</span></span></button></li>`).join("")}</ul>
${canSetVolume ? '<label class="bgm-volume"><span>音量</span><input type="range" min="0" max="100" step="1"></label>' : ""}
<p class="bgm-status" role="status"></p>`;

    const openers = [];
    let headingVisible = false;
    let lastOpener = null;

    function makeOpener(className, html) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className + " bgm-open";
        button.innerHTML = html;
        button.title = "勉強用BGM";
        button.dataset.noBusy = "";
        button.setAttribute("aria-controls", "bgm-panel");
        button.setAttribute("aria-expanded", "false");
        button.addEventListener("click", () => {
            if (panel.hidden) openPanel(button); else closePanel();
        });
        openers.push(button);
        return button;
    }

    function openPanel(button) {
        lastOpener = button;
        panel.hidden = false;
        place();
        render();
        const current = panel.querySelector('.bgm-track[aria-pressed="true"]');
        if (current) current.focus({ preventScroll: true });
    }
    function closePanel() {
        if (panel.hidden) return;
        const hadFocus = panel.contains(document.activeElement);
        panel.hidden = true;
        render();
        if (hadFocus && lastOpener && lastOpener.isConnected) lastOpener.focus({ preventScroll: true });
    }
    // 押したボタンのそばに、画面からはみ出さないように出す
    function place() {
        if (panel.hidden || !lastOpener) return;
        const from = lastOpener.getBoundingClientRect();
        const width = panel.offsetWidth, height = panel.offsetHeight, gap = 12;
        const lower = from.top > window.innerHeight / 2;
        const beside = lastOpener.classList.contains("bgm-nav");
        const left = beside ? from.right + gap + 8 : from.right - width;
        const top = beside ? from.bottom - height : lower ? from.top - height - 8 : from.bottom + 8;
        panel.style.left = Math.max(gap, Math.min(left, window.innerWidth - width - gap)) + "px";
        panel.style.top = Math.max(gap, Math.min(top, window.innerHeight - height - gap)) + "px";
    }

    function render() {
        const playing = wantsPlay && !waitingTap;
        openers.forEach(button => {
            button.classList.toggle("is-on", playing);
            button.setAttribute("aria-expanded", String(!panel.hidden));
            button.setAttribute("aria-label", playing ? `勉強用BGM（再生中：${track.name}）` : "勉強用BGM");
            // 浮いたボタンは、流している間に、見出し横のボタンが見えていないときだけ出す（いつでも止められるように）
            if (button.classList.contains("is-float")) button.hidden = headingVisible || (!wantsPlay && lastOpener !== button) || (!wantsPlay && panel.hidden);
        });
        panel.querySelectorAll(".bgm-track").forEach(button => {
            const current = button.dataset.track === track.id;
            button.setAttribute("aria-pressed", String(current && playing));
            button.setAttribute("aria-label", button.querySelector(".bgm-track-name").textContent + (current && playing ? "を止める" : "を流す"));
            button.querySelector(".bgm-track-icon").innerHTML = current && playing ? PAUSE_ICON : PLAY_ICON;
        });
        const status = panel.querySelector(".bgm-status");
        status.classList.toggle("is-error", failed);
        const message = failed ? "音声を読み込めませんでした。通信の状態を確認して、もう一度押してください。"
            : waitingTap ? "画面のどこかを押すと、続きから流れます。"
            : playing ? "ほかのページに移っても、続きから流れます。"
            : "曲を選ぶと流れます。1曲あたり約2MBの通信量がかかります。";
        if (status.textContent !== message) status.textContent = message;
    }

    function resume(session) {
        const saved = TRACKS.find(item => item.id === session.track);
        if (!saved) return;
        track = saved;
        load(Number(session.time) || 0);
        play();
    }

    function install() {
        document.head.appendChild(style);
        document.body.appendChild(panel);

        const secondary = document.querySelector(".navbar .nav-secondary");
        if (secondary) secondary.prepend(makeOpener("nav-item bgm-nav", `<span class="nav-icon" aria-hidden="true">${NOTE_ICON}</span><span class="nav-label">BGM</span>`));

        // ホームは見出しの横に「投稿」「更新」ボタンがあるので、その上の行の右端に置く
        const home = document.body.dataset.page === "main" && document.getElementById("search-area");
        const heading = home || document.querySelector(".page-heading");
        const chipLabel = NOTE_ICON + "<span>BGM</span>";
        if (heading) {
            const chip = makeOpener("bgm-chip" + (home ? " is-home" : ""), chipLabel);
            heading.appendChild(chip);
            if ("IntersectionObserver" in window) {
                new IntersectionObserver(entries => {
                    headingVisible = entries[entries.length - 1].isIntersecting;
                    render();
                }, { rootMargin: "-60px 0px -60px 0px" }).observe(chip);
            }
        }
        document.body.appendChild(makeOpener("bgm-chip is-icon is-float", chipLabel));
        document.documentElement.style.setProperty("--bgm-top", Math.round(document.querySelector(".navbar").getBoundingClientRect().height) + "px");

        const volume = panel.querySelector(".bgm-volume input");
        if (volume) {
            volume.value = String(Math.round(audio.volume * 100));
            volume.addEventListener("input", () => { audio.volume = Number(volume.value) / 100; savePref(); });
        }
        panel.querySelector(".bgm-close").addEventListener("click", closePanel);
        panel.querySelectorAll(".bgm-track").forEach(button => button.addEventListener("click", () => {
            if (button.dataset.track === track.id && audio.src) toggle();
            else select(button.dataset.track, true);
        }));
        document.addEventListener("pointerdown", event => {
            if (!panel.hidden && !panel.contains(event.target) && !openers.some(button => button.contains(event.target))) closePanel();
        });
        document.addEventListener("keydown", event => { if (event.key === "Escape") closePanel(); });
        window.addEventListener("resize", place);

        const session = read("sessionStorage", SESSION_KEY);
        if (session.track) resume(session);
        render();
    }

    window.heikoBgm = { play, pause, select };
    // メニューの並べ替え（ui.js）が終わってから追加する
    if (document.readyState === "complete") install();
    else document.addEventListener("DOMContentLoaded", install);
})();

// Itchy Fingers – Scratch Royale
// Pure HTML/CSS/JS. No build step. Works on GitHub Pages.
// (c) You. MIT license. Have fun!

(() => {
  const GAME = {
    VERSION: '1.0.0',
    START_BALANCE: 200,
    REVEAL_THRESHOLD: 0.7, // percent scratched to auto-reveal
    STORAGE_KEY: 'ifsr_state_v1',
  };

  // ---------- Utilities
  const $ = (sel, el=document) => el.querySelector(sel);
  const $$ = (sel, el=document) => Array.from(el.querySelectorAll(sel));
  const fmtCoins = (n) => `${n.toLocaleString()} coins`;
  const choice = (arr) => arr[Math.floor(Math.random()*arr.length)];
  const clamp = (x,min,max) => Math.max(min, Math.min(max, x));
  const uid = () => Math.random().toString(36).slice(2,10);
  const nowISO = () => new Date().toISOString();
  const sampleWeighted = (pairs) => {
    // pairs: [{v, w}, ...]
    const sum = pairs.reduce((a,p)=>a+p.w,0);
    let r = Math.random()*sum;
    for(const p of pairs){
      if((r -= p.w) <= 0) return p.v;
    }
    return pairs[pairs.length-1].v;
  };

  // ---------- Sound via WebAudio (no external files)
  const Sound = (()=>{
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    let muted = false;
    const gainMaster = ctx.createGain();
    gainMaster.gain.value = 0.4;
    gainMaster.connect(ctx.destination);

    const ensure = () => { if (ctx.state !== 'running') ctx.resume(); };

    function beep(freq=880, time=0.12, type='sine'){
      if (muted) return;
      ensure();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      o.connect(g); g.connect(gainMaster);
      g.gain.setValueAtTime(0, ctx.currentTime);
      g.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + time);
      o.start();
      o.stop(ctx.currentTime + time);
    }

    // Simple "coin" arpeggio
    function coinJingle(){
      if (muted) return;
      [880, 1320, 1760].forEach((f,i)=> setTimeout(()=>beep(f, 0.09, 'triangle'), i*80));
    }

    // "Lose" thud
    function thud(){
      if (muted) return;
      ensure();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(140, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(50, ctx.currentTime + 0.2);
      o.connect(g); g.connect(gainMaster);
      g.gain.setValueAtTime(0.001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.6, ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
      o.start(); o.stop(ctx.currentTime + 0.26);
    }

    // Scratch noise during pointer down
    let scratchNode = null, scratchGain=null;
    function startScratch(){
      if (muted) return;
      ensure();
      const bufferSize = 2 ** 14;
      const noise = ctx.createScriptProcessor(bufferSize, 1, 1);
      noise.onaudioprocess = (e)=>{
        const out = e.outputBuffer.getChannelData(0);
        for (let i=0;i<bufferSize;i++){
          out[i] = (Math.random()*2-1)*0.2;
        }
      };
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 2500;
      scratchGain = ctx.createGain(); scratchGain.gain.value = 0.35;
      noise.connect(lp); lp.connect(scratchGain); scratchGain.connect(gainMaster);
      scratchNode = noise;
    }
    function stopScratch(){
      if (scratchNode){
        scratchNode.disconnect();
        scratchGain.disconnect();
        scratchNode = null; scratchGain = null;
      }
    }

    return {
      coinJingle, thud, beep, startScratch, stopScratch,
      toggle(){ muted = !muted; return muted; },
      isMuted(){ return muted; },
      unlock(){ ensure(); }
    };
  })();

  // ---------- Storage & State
  const defaultPlayer = (name='Player 1') => ({
    id: uid(),
    name,
    coins: GAME.START_BALANCE,
    stats: {
      games: 0,
      wins: 0,
      spent: 0,
      won: 0,
      biggestWin: 0,
      tickets: {} // by ticket id: {played, wins, spent, won}
    },
    createdAt: nowISO(),
    updatedAt: nowISO(),
  });

  function loadState(){
    try{
      const raw = localStorage.getItem(GAME.STORAGE_KEY);
      if(!raw) throw 0;
      const data = JSON.parse(raw);
      if(!data.version) throw 0;
      return data;
    }catch{
      const p = defaultPlayer();
      const st = { version: GAME.VERSION, players: [p], active: p.id };
      localStorage.setItem(GAME.STORAGE_KEY, JSON.stringify(st));
      return st;
    }
  }
  function saveState(){
    state.players.forEach(p=>p.updatedAt = nowISO());
    localStorage.setItem(GAME.STORAGE_KEY, JSON.stringify(state));
  }
  function getActive(){ return state.players.find(p=>p.id===state.active); }
  function setActive(id){ state.active = id; saveState(); refreshUI(); }

  let state = loadState();

  // ---------- Tickets definition
  // For each ticket: id, name, price, gen(), render()
  // gen() returns { payout, meta, view } ; view is HTML string to show under scratch; meta shows rules
  const TICKETS = [
    {
      id: 'match3',
      name: 'Classic Match 3',
      price: 10,
      explain: 'Reveal 9 amounts. If 3 match, you win that amount.',
      gen(price){
        const multipliers = [
          {v:0, w: 56}, {v:1, w:20}, {v:2, w:16},
          {v:5, w:6.5}, {v:10, w:1.2}, {v:20, w:0.25}, {v:50, w:0.04}
        ];
        const m = sampleWeighted(multipliers);
        const payout = Math.round(price * m);
        const amountsSet = [price, price*2, price*5, price*10, price*20, price*50];
        const target = payout===0 ? choice(amountsSet) : payout;
        // Place 3 of target if win, else ensure no triple
        const cells = new Array(9).fill(null);
        const indices = [...Array(9).keys()];
        // shuffle
        indices.sort(()=>Math.random()-0.5);
        if(payout>0){
          const winIdx = indices.slice(0,3);
          winIdx.forEach(i=>cells[i]=target);
          for(let i=3;i<9;i++){
            const a = choice(amountsSet.filter(x=>x!==target || i>=8)); // reduce accidental triples
            cells[indices[i]] = a;
          }
        }else{
          // Fill randomly but avoid any 3-of-a-kind
          for(let i=0;i<9;i++){
            let a;
            let attempts=0;
            do{
              a = choice(amountsSet);
              attempts++;
              // check if setting this leads to >=3 equal
              const temp = cells.slice();
              temp[i]=a;
              const counts = temp.reduce((acc,v)=>{if(v) acc[v]=(acc[v]||0)+1; return acc;},{});
              var ok = true;
              for(const k in counts){ if(counts[k]>=3) { ok=false; break; } }
            } while(!ok && attempts<20);
            cells[i]=a;
          }
        }
        const view = `<div class="card">
          <div class="card-head">Classic Match 3 <span class="pill"><span class="icon coin"></span>Price: ${price}</span></div>
          <div class="card-body">
            <div class="ticket-grid">
              ${cells.map(v=>`<div class="ticket-cell prize">$${v}</div>`).join('')}
            </div>
            <div class="ticket-meta">
              <div class="tag">Find three matching amounts to win.</div>
              <div class="pill">Max win: $${price*50}</div>
            </div>
          </div>
        </div>`;
        return { payout, meta: { targetAmount: target }, view };
      }
    },
    {
      id: 'lucky',
      name: 'Lucky Numbers',
      price: 15,
      explain: 'Match your numbers to the winning numbers. Prize shown next to each match.',
      gen(price){
        // Determine payout via distribution; then distribute into 1-3 prizes
        const multipliers = [
          {v:0, w: 60}, {v:1, w:18}, {v:2, w:14},
          {v:5, w:6}, {v:10, w:1.5}, {v:20, w:0.35}, {v:50, w:0.05}
        ];
        const m = sampleWeighted(multipliers);
        let payout = Math.round(price * m);
        const allNums = Array.from({length:40}, (_,i)=>i+1);
        const winning = [];
        while(winning.length<4){
          const n = choice(allNums);
          if(!winning.includes(n)) winning.push(n);
        }
        const prizesAllowed = [price, price*2, price*5, price*10, price*20];
        const your = [];
        const prizeList = [];
        // Decompose payout to 0-3 prizes
        let remaining = payout;
        for(let i=0;i<3 && remaining>0;i++){
          // choose prize not exceeding remaining
          const choices = prizesAllowed.filter(p=>p<=remaining);
          const p = choices.length ? choice(choices) : 0;
          if(p>0){ prizeList.push(p); remaining -= p; }
        }
        // ensure at least one prize if payout>0
        if(payout>0 && prizeList.length===0){
          prizeList.push(choice(prizesAllowed.filter(p=>p<=payout)) || price);
        }
        // generate your numbers (12), inject matches equal to prizeList length
        const used = new Set(winning);
        const matches = [];
        for(let i=0;i<12;i++){
          let n;
          do { n = choice(allNums); } while(used.has(n));
          used.add(n);
          your.push(n);
        }
        // Place matches
        const slots = your.map((n,i)=>i);
        slots.sort(()=>Math.random()-0.5);
        for(let i=0;i<prizeList.length;i++){
          const idx = slots[i];
          your[idx] = choice(winning);
        }
        // Build DOM
        const yourRows = your.map((n,i)=>{
          const isMatch = winning.includes(n);
          const prize = isMatch ? (i<prizeList.length ? prizeList[i] : choice(prizesAllowed)) : choice(prizesAllowed);
          const prizeHtml = `<span class="prize">$${isMatch ? prize : prize}</span>`; // prize shown regardless
          return `<div class="grid-4">
              <div class="number ${isMatch?'win':''}">${n}</div>
              <div class="small">Your #${i+1}</div>
              <div></div>
              <div>${prizeHtml}</div>
            </div>`;
        }).join('');
        const view = `<div class="card">
          <div class="card-head">Lucky Numbers <span class="pill"><span class="icon coin"></span>Price: ${price}</span></div>
          <div class="card-body">
            <div class="pill">Winning numbers: ${winning.map(n=>`<span class="number">${n}</span>`).join(' ')}</div>
            <div class="ticket-meta"><div class="tag">Match any number to win its prize.</div><div class="pill">Max single prize: $${price*20}</div></div>
            <div class="list">${yourRows}</div>
          </div>
        </div>`;
        return { payout, meta: { winning, prizeList }, view };
      }
    },
    {
      id: 'symbol',
      name: 'Symbol Hunt',
      price: 20,
      explain: 'Reveal all symbols. Find the target symbol multiple times to win higher tiers.',
      gen(price){
        const multipliers = [
          {v:0, w: 58}, {v:2, w:20}, {v:5, w:12}, {v:10, w:6.5},
          {v:20, w:1.8}, {v:50, w:0.2}
        ];
        const m = sampleWeighted(multipliers);
        const payout = Math.round(price * m);
        const symbols = ['♠','♥','♦','♣','★','7','🍒','🔔'];
        const target = choice(symbols);
        // Map matches -> payout tiers
        const tier = new Map([
          [2, price*2],[3, price*5],[4, price*10],[5, price*20],[6, price*50]
        ]);
        // Choose count to match payout
        let count=0;
        for(const [k,v] of tier.entries()){ if(v===payout){ count=k; break; } }
        if(payout===0){ count = Math.random() < 0.5 ? 0 : 1; }
        const cells = new Array(12).fill(null);
        const idx = [...Array(12).keys()].sort(()=>Math.random()-0.5);
        for(let i=0;i<count;i++) cells[idx[i]] = target;
        for(let i=count;i<12;i++) cells[idx[i]] = choice(symbols.filter(s=>s!==target));
        const view = `<div class="card">
          <div class="card-head">Symbol Hunt <span class="pill"><span class="icon coin"></span>Price: ${price}</span></div>
          <div class="card-body">
            <div class="pill">Target symbol: <span class="symbol">${target}</span></div>
            <div class="grid-4" style="margin-top:8px;">
              ${cells.map(s=>`<div class="ticket-cell symbol">${s}</div>`).join('')}
            </div>
            <div class="ticket-meta">
              <div class="tag">2=2×, 3=5×, 4=10×, 5=20×, 6=50×</div>
              <div class="pill">Max win: $${price*50}</div>
            </div>
          </div>
        </div>`;
        return { payout, meta: { target, count }, view };
      }
    },
    {
      id: 'row3',
      name: 'Three in a Row',
      price: 25,
      explain: 'Get three identical symbols in a row, column or diagonal. Each line wins line prize.',
      gen(price){
        // Allowed wins: 0, 1, 2, 3 lines; line prize = 2× price
        const linePrize = price*2;
        const wins = sampleWeighted([{v:0,w:64},{v:1,w:22},{v:2,w:10},{v:3,w:1}]);
        const payout = linePrize * wins;
        const sym = ['♠','♥','♦','♣','★','7'];
        // Build a 3x3 grid with 'wins' lines of same symbol
        const grid = Array(9).fill(null);
        const lines = [
          [0,1,2],[3,4,5],[6,7,8], // rows
          [0,3,6],[1,4,7],[2,5,8], // cols
          [0,4,8],[2,4,6]          // diagonals
        ];
        const usedLines = [];
        const symbol = choice(sym);
        // Ensure lines with same symbol
        const freeIdx = new Set([...Array(9).keys()]);
        const placeLine = (line)=>{
          for(const i of line){ grid[i]=symbol; freeIdx.delete(i); }
          usedLines.push(line);
        };
        // pick 'wins' distinct lines that don't force 4th line accidentally (ok if it happens; payout is based on planned wins)
        const shuffledLines = lines.slice().sort(()=>Math.random()-0.5);
        for(const l of shuffledLines){
          if(usedLines.length>=wins) break;
          // naive: accept if at least one index is free
          if(l.some(i=>freeIdx.has(i))) placeLine(l);
        }
        // fill remaining with random symbols (avoid completing new lines if possible)
        for(const i of freeIdx){
          const avoid = (idx)=>{
            const test = grid.slice(); test[idx]=symbol;
            // Would this create a new line?
            return lines.some(line=>line.every(p=> (p===idx ? true : test[p]===symbol)));
          };
          const s = (wins>0 && Math.random()<0.4 && !avoid(i)) ? symbol : choice(sym.filter(x=>x!==symbol));
          grid[i]=s;
        }
        const view = `<div class="card">
          <div class="card-head">Three in a Row <span class="pill"><span class="icon coin"></span>Price: ${price}</span></div>
          <div class="card-body">
            <div class="ticket-grid">
              ${grid.map(s=>`<div class="ticket-cell symbol">${s}</div>`).join('')}
            </div>
            <div class="ticket-meta">
              <div class="tag">Each line wins $${linePrize}. Max 3 lines.</div>
              <div class="pill">Max win: $${linePrize*3}</div>
            </div>
          </div>
        </div>`;
        return { payout, meta: { wins, linePrize }, view };
      }
    }
  ];

  // ---------- UI Rendering
  const els = {
    balance: $('#balance'),
    ticketList: $('#ticketList'),
    ticketArea: $('#ticketArea'),
    playerSelect: $('#playerSelect'),
    addPlayerBtn: $('#addPlayerBtn'),
    resetBalanceBtn: $('#resetBalanceBtn'),
    exportBtn: $('#exportBtn'),
    importInput: $('#importInput'),
    muteBtn: $('#muteBtn'),
    leaderboardBtn: $('#leaderboardBtn'),
    leaderboardModal: $('#leaderboardModal'),
    leaderboardContainer: $('#leaderboardContainer'),
    toast: $('#toast'),
  };

  function refreshPlayersUI(){
    // Populate players
    els.playerSelect.innerHTML = state.players.map(p=>`<option value="${p.id}">${p.name}</option>`).join('');
    els.playerSelect.value = state.active;
  }

  function refreshWalletUI(){
    const p = getActive();
    els.balance.textContent = fmtCoins(p.coins);
  }

  function renderTicketList(){
    els.ticketList.innerHTML = TICKETS.map(t=>`
      <div class="ticket-card">
        <span class="badge">${t.name}</span>
        <div>
          <h3>${t.name}</h3>
          <small>${t.explain}</small>
        </div>
        <div>
          <button class="buy" data-id="${t.id}"><span class="icon coin"></span> Buy $${t.price}</button>
        </div>
      </div>
    `).join('');
    $$('.buy', els.ticketList).forEach(btn=>{
      btn.addEventListener('click', ()=>{
        buyTicket(btn.dataset.id);
      });
    });
  }

  function toast(msg, ms=2200){
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    setTimeout(()=> els.toast.classList.remove('show'), ms);
  }

  // Scratch overlay engine
  function makeScratchable(container, onReveal){
    const overlay = document.createElement('div');
    overlay.className = 'scratch-overlay';
    const canvas = document.createElement('canvas');
    canvas.className = 'canvas';
    overlay.appendChild(canvas);
    container.appendChild(overlay);

    const ctx = canvas.getContext('2d');
    let isDown = false;
    let lastX=0, lastY=0;

    function resize(){
      const rect = container.getBoundingClientRect();
      canvas.width = Math.round(rect.width);
      canvas.height = Math.round(rect.height);
      // Fill with generated texture
      const off = document.createElement('canvas');
      off.width = 128; off.height = 128;
      const octx = off.getContext('2d');
      // base
      octx.fillStyle = '#b9b9b9'; octx.fillRect(0,0,off.width,off.height);
      // noise speckles
      const img = octx.getImageData(0,0,off.width,off.height);
      for(let i=0;i<img.data.length;i+=4){
        const n = Math.random()*255;
        img.data[i]=img.data[i+1]=img.data[i+2]= 150 + (n>200?20:0) - (n<40?20:0);
        img.data[i+3]=255;
      }
      octx.putImageData(img,0,0);
      // diagonal scratches
      octx.globalAlpha = 0.15;
      octx.strokeStyle = '#ffffff';
      for(let y=0;y<128;y+=8){
        octx.beginPath();
        octx.moveTo(0,y);
        octx.lineTo(128, y-16);
        octx.stroke();
      }
      const pattern = ctx.createPattern(off, 'repeat');
      ctx.clearRect(0,0,canvas.width, canvas.height);
      ctx.fillStyle = pattern;
      ctx.fillRect(0,0,canvas.width, canvas.height);
    }
    resize(); new ResizeObserver(resize).observe(container);

    function scratch(x,y){
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.lineWidth = 30;
      ctx.beginPath();
      ctx.moveTo(lastX, lastY);
      ctx.lineTo(x, y);
      ctx.stroke();
      lastX = x; lastY = y;
    }

    function pointerPos(e){
      const rect = canvas.getBoundingClientRect();
      const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
      const y = (e.touches ? e.touches[0].clientY : e.clientY) - rect.top;
      return {x,y};
    }

    function percentRevealed(sampleStep=8){
      const img = ctx.getImageData(0,0,canvas.width, canvas.height).data;
      let clear=0, total=0;
      for(let i=3;i<img.length;i+=4*sampleStep){
        total++;
        if(img[i]===0) clear++;
      }
      return clear/total;
    }

    const start = (e)=>{
      e.preventDefault();
      Sound.startScratch();
      isDown = true;
      const {x,y} = pointerPos(e);
      lastX=x; lastY=y;
    };
    const move = (e)=>{
      if(!isDown) return;
      e.preventDefault();
      const {x,y} = pointerPos(e);
      scratch(x,y);
    };
    const end = (e)=>{
      if(!isDown) return;
      isDown = false;
      Sound.stopScratch();
      // Check reveal
      const p = percentRevealed();
      if(p >= GAME.REVEAL_THRESHOLD) {
        onReveal();
        // Fade out overlay
        overlay.style.transition = 'opacity .3s ease';
        overlay.style.opacity = '0';
        setTimeout(()=> overlay.remove(), 320);
      }
    };

    canvas.addEventListener('pointerdown', start);
    canvas.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    canvas.addEventListener('touchstart', start, {passive:false});
    canvas.addEventListener('touchmove', move, {passive:false});
    canvas.addEventListener('touchend', end);
  }

  // Ticket buying, rendering, outcome
  let lockPlay = false;

  function buyTicket(id){
    if(lockPlay) { toast('Finish scratching the current ticket first.'); return; }
    const t = TICKETS.find(x=>x.id===id);
    const p = getActive();
    if(p.coins < t.price){
      toast('Not enough coins. Refilling…');
      autoTopUp();
      return;
    }
    // pay
    p.coins -= t.price;
    p.stats.spent += t.price;
    p.stats.tickets[id] = p.stats.tickets[id] || {played:0,wins:0,spent:0,won:0};
    p.stats.tickets[id].played++;
    p.stats.tickets[id].spent += t.price;
    p.stats.games++;
    saveState();
    refreshWalletUI();
    Sound.beep(420, .07,'square');

    // generate ticket
    const { payout, view } = t.gen(t.price);
    els.ticketArea.innerHTML = `<div class="scratch-wrap">${view}</div>`;
    const wrap = $('.scratch-wrap', els.ticketArea);

    // scratch overlay
    lockPlay = true;
    makeScratchable(wrap, ()=>{
      const win = payout>0;
      if(win){
        p.coins += payout;
        p.stats.won += payout;
        p.stats.tickets[id].won += payout;
        p.stats.wins++;
        p.stats.biggestWin = Math.max(p.stats.biggestWin, payout);
        Sound.coinJingle();
        showBanner(wrap, `WIN $${payout}!`, true);
      }else{
        Sound.thud();
        showBanner(wrap, `No win`, false);
      }
      saveState();
      refreshWalletUI();
      lockPlay = false;
      // auto top up if needed
      if(p.coins <= 0){
        setTimeout(()=>{
          autoTopUp();
        }, 450);
      }
    });
  }

  function autoTopUp(){
    const p = getActive();
    p.coins = GAME.START_BALANCE;
    saveState();
    refreshWalletUI();
    toast(`Bank refilled to ${fmtCoins(GAME.START_BALANCE)}.`);
  }

  function showBanner(container, text, isWin){
    const banner = document.createElement('div');
    banner.className = 'reveal-banner ' + (isWin?'win':'lose');
    banner.innerHTML = `<span class="badge">${text}</span>`;
    container.appendChild(banner);
    setTimeout(()=> banner.remove(), 1400);
  }

  // Leaderboard
  function renderLeaderboard(){
    const rows = state.players.slice().sort((a,b)=>{
      // Rank by biggestWin desc, then total won desc
      if(b.stats.biggestWin !== a.stats.biggestWin) return b.stats.biggestWin - a.stats.biggestWin;
      return (b.stats.won - b.stats.spent) - (a.stats.won - a.stats.spent);
    });
    const me = getActive();
    const html = `
      <table class="leaderboard">
        <thead>
          <tr>
            <th>#</th><th>Name</th><th>Games</th><th>Win %</th><th>Spent</th><th>Won</th><th>Biggest Win</th><th>Net</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((p,i)=>`
            <tr class="${p.id===me.id?'me':''}">
              <td>${i+1}</td>
              <td><input data-id="${p.id}" class="nameEdit" value="${p.name}" /></td>
              <td>${p.stats.games}</td>
              <td>${p.stats.games? Math.round((p.stats.wins/p.stats.games)*100):0}%</td>
              <td>$${p.stats.spent}</td>
              <td>$${p.stats.won}</td>
              <td>$${p.stats.biggestWin}</td>
              <td>$${p.stats.won - p.stats.spent}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    els.leaderboardContainer.innerHTML = html;
    $$('.nameEdit', els.leaderboardContainer).forEach(inp=>{
      inp.addEventListener('change', ()=>{
        const p = state.players.find(x=>x.id===inp.dataset.id);
        if(p){ p.name = inp.value || p.name; saveState(); refreshPlayersUI(); renderLeaderboard(); }
      });
    });
  }

  // Export / Import
  function doExport(){
    const data = JSON.stringify(state, null, 2);
    const blob = new Blob([data], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `itchy-fingers-scores-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(()=>{
      URL.revokeObjectURL(url);
      a.remove();
    }, 0);
  }
  function doImport(file){
    const reader = new FileReader();
    reader.onload = () => {
      try{
        const data = JSON.parse(reader.result);
        if(!data.players || !data.active) throw new Error('Invalid file');
        state = data;
        saveState();
        refreshUI();
        toast('Import successful');
      }catch(e){
        toast('Import failed');
      }
    };
    reader.readAsText(file);
  }

  // Controls wiring
  function bindControls(){
    els.playerSelect.addEventListener('change', ()=> setActive(els.playerSelect.value));
    els.addPlayerBtn.addEventListener('click', ()=>{
      const n = `Player ${state.players.length+1}`;
      const p = defaultPlayer(n);
      state.players.push(p); state.active = p.id;
      saveState(); refreshUI();
      toast(`Added ${n}`);
    });
    els.resetBalanceBtn.addEventListener('click', ()=>{
      const p = getActive();
      p.coins = GAME.START_BALANCE;
      saveState(); refreshWalletUI();
      toast(`Balance reset to ${fmtCoins(GAME.START_BALANCE)}.`);
    });
    els.exportBtn.addEventListener('click', doExport);
    els.importInput.addEventListener('change', ()=>{
      if(els.importInput.files[0]) doImport(els.importInput.files[0]);
      els.importInput.value = '';
    });
    els.muteBtn.addEventListener('click', ()=>{
      const m = Sound.toggle();
      els.muteBtn.innerHTML = `<span class="icon ${m?'sound-off':'sound-on'}"></span>` + (m?'Muted':'Sound');
    });
    els.leaderboardBtn.addEventListener('click', ()=>{
      renderLeaderboard();
      els.leaderboardModal.showModal();
    });
    els.leaderboardModal.addEventListener('click', (e)=>{
      const rect = els.leaderboardModal.querySelector('.modal-card').getBoundingClientRect();
      if(e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom){
        els.leaderboardModal.close();
      }
    });
    // Unlock audio context on first interaction
    window.addEventListener('pointerdown', ()=>Sound.unlock(), {once:true});
  }

  function refreshUI(){
    refreshPlayersUI();
    refreshWalletUI();
    renderTicketList();
  }

  // Init
  bindControls();
  refreshUI();

})();
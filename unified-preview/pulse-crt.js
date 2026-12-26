// The desktop console is an optional view of the active draft. Editors own all writes.
(() => {
  "use strict";
  if (!window.matchMedia || !window.HTMLDialogElement) return;
  // Only explicit console links opt into the scaled desktop view on touch screens.
  function consoleRoute() {
    const hash = location.hash;
    if(hash==='#dossier')return '#editor-character-4';
    return /^#editor-(character|regiment|xeno|power-armor|workshop|files)(?:-[0-4])?$/.test(hash) || hash === "#console-dossier" ? hash : "#console";
  }
  const { escape: esc, number, statNames, statScale, segments } = window.KadatUI;
  const character = window.KadatCharacterUI;
  const modes = [
    ["character", "Персонаж"], ["regiment", "Полк"], ["xeno", "Ксенос"],
    ["power-armor", "Серво-броня"], ["workshop", "Мастерская"],
  ];
  const glyphs = {
    character: "M6 27v-5l6-4h8l6 4v5zM11 10V6l5-3 5 3v6l-3 3h-4l-3-3zM11 9h10M16 22v5",
    regiment: "M6 29V4h20v17l-10-4-10 4M3 4h26M11 8l5 5 5-5",
    xeno: "M16 3l9 4 2 9-7 10-4 3-4-3-7-10 2-9zM9 12l5 3v4l-5-3zm14 0-5 3v4l5-3zM14 23h4",
    "power-armor": "M4 9l6-4 6 5 6-5 6 4 2 7-6 1-2 10H10L8 17l-6-1zM8 9l3 5 5 3 5-3 3-5m-13 12h10",
    workshop: "M22 4l-5 5 1 5 5 1 5-5a8 8 0 0 1-10 10L9 29l-6-6 10-9A8 8 0 0 1 22 4zM7 23l2 2",
    dossier: "M3 6h26v20H3zM7 21v-3l4-2 4 2v3M9 11h4v3H9zM19 11h6m-6 5h6m-6 5h4",
    stats: "M4 27h24M6 23v-8h4v8m4 0V5h4v18m4 0V10h4v13",
    development: "M4 25l12-10 12 10M4 15L16 5l12 10",
    editor: "M6 21L22 5l5 5-16 16-7 2zM18 9l5 5M7 20l5 5M17 27h11",
    files: "M3 8h10l3 4h13v15H3zM7 4h8l3 4h8m-16 9h11m-11 5h7",
    back: "M15 6L5 16l10 10M6 16h21",
  };
  function icon(name) {
    return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="${glyphs[name]}"/></svg>`;
  }

  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "Пульт Кадата");
  dialog.style.cssText = "position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#070b0b;overflow:auto";
  const host = document.createElement("div");
  const screen = host.attachShadow({ mode: "open" });
  dialog.append(host);
  const lit = !!document.getElementById("console-style");
  // KADAT-Pulse: original st.rgb after AgX, then dominant light IDs.
  const width=1360, height=720, atlas=new Image();
  const wicks=[[979,99],[1011,67],[1051,89],[1084,107]];
  const phases=Array.from({length:20},(_,j)=>{
    const p=j*2.392+.31;
    const values=Array.from({length:240},(_,k)=>{
      const t=k*Math.PI/120;
      return j>=14 ? .65*Math.sin((4+j%3)*t+p)+.25*Math.sin(8*t+p*2)+.1*Math.sin(11*t-p)
        : .74*Math.sin((2+j%3)*t+p)+.19*Math.sin((4+j%2)*t+1.6*p)+.07*Math.sin(7*t+p);
    });
    const lo=Math.min(...values),hi=Math.max(...values);
    return values.map(v=>1+((v-lo)/(hi-lo)-.5)*(j===0?.16:j<5?.172:j<14?.23:.135));
  });
  let engine=null, ticket=0, start=0;
  function createEngine(){
    const layer=document.createElement("canvas");
    layer.className="pulse";
    layer.width=width;layer.height=height;layer.setAttribute("aria-hidden","true");
    const ctx=layer.getContext("2d",{alpha:false,willReadFrequently:true});
    if(!ctx||atlas.naturalWidth!==width||atlas.naturalHeight!==height*2)throw Error("Missing Cycles layer");
    ctx.drawImage(atlas,0,-height);
    const ids=ctx.getImageData(0,0,width,height).data;
    ctx.drawImage(atlas,0,0);
    const frame=ctx.getImageData(0,0,width,height), out=frame.data, base=out.slice();
    const count=new Uint32Array(21);
    for(let i=0;i<out.length;i+=4) if(base[i]|base[i+1]|base[i+2])count[ids[i]]++;
    if(count.some((n,i)=>!n && i!==14 && i!==15))throw Error("Incomplete light groups");
    const groups=Array.from(count,n=>new Uint32Array(n));
    count.fill(0);
    for(let i=0;i<out.length;i+=4)if(base[i]|base[i+1]|base[i+2]){
      const g=ids[i];groups[g][count[g]++]=i;
    }
    let machine, keys, displays, last=-1, active=-1;
    function mount(next){
      if(machine===next)return;
      machine=next;last=-1;
      keys=Array.from(machine.querySelectorAll(".keyboard button"));
      displays=['.main-glass','.port-top','.port-bottom','.star-top','.star-bottom'].map(q=>machine.querySelector(q));
      machine.prepend(layer);
    }
    function paint(k){
      const selected=keys.findIndex(el=>el.getAttribute("aria-current")==="page");
      if(k===last && selected===active)return;
      last=k;active=selected;
      for(let g=0;g<20;g++){
        const pixels=groups[g], a=phases[g][k];
        if(g>=5&&g<14){
          // Same stroke & reflection mask, remap the peak to the state colour.
          const [r,b]=g-5===active?[.541,.608]:[.859,.42];
          const green=g-5===active?1:.443;
          for(let j=0;j<pixels.length;j++){
            const i=pixels[j], peak=Math.max(base[i],base[i+1],base[i+2])*a;
            const tint=.46+.54*Math.min(1,peak/126);
            out[i]=peak*(.82+(r-.82)*tint);out[i+1]=peak*(.80+(green-.80)*tint);out[i+2]=peak*(.77+(b-.77)*tint);
          }
        }else{
          for(let j=0;j<pixels.length;j++){
            const i=pixels[j];
            out[i]=base[i]*a;out[i+1]=base[i+1]*a;out[i+2]=base[i+2]*a;
          }
          if(g<5) displays[g].style.filter="brightness("+a+")";
        }
      }
      const t=k*Math.PI/120;
      wicks.forEach(([X,Y],index)=>{
        const j=index+2;
        const p=j*2.13+.2,dx=2.45*Math.sin((3+j%3)*t+p)+.85*Math.sin(6*t+1.5*p)+.36*Math.sin(9*t-p);
        const dy=1.02*Math.sin((4+j%3)*t+p+.7)+.55*Math.sin(7*t-p);
        const gain=1+(phases[14+j][k]-1)*.55;
        for(let y=Y-27;y<=Y;y++)for(let x=X-10;x<=X+10;x++){
          const z=Math.min(1,Math.max(0,(Y-y-1)/22))**2;
          const u=x-dx*z,v=y+dy*z,fx=u-Math.floor(u),fy=v-Math.floor(v);
          const r=width*Math.floor(v)+Math.floor(u);
          for(let c=0;c<3;c++){
            const i=r*4+c,j2=i+4*width;
            const a=(1-fy)*((1-fx)*base[i]+fx*base[i+4])+fy*((1-fx)*base[j2]+fx*base[j2+4]);
            out[(y*width+x)*4+c]=a*gain;
          }
        }
      });
      ctx.putImageData(frame,0,0);
      layer.dataset.frame=k;
      machine.classList.add("lit-plate");
    }
    layer.addEventListener('contextlost',fallback);
    return {mount,paint};
  }
  function fallback(){
    if(ticket)cancelAnimationFrame(ticket);
    ticket=0;engine=null;
    screen.querySelector(".pulse")?.remove();
    screen.querySelector(".machine")?.classList.remove("lit-plate");
    screen.querySelectorAll(".slice").forEach(el=>el.style.removeProperty("filter"));
  }
  // Coordinates in cqw. The optical centre is invariant under head rotation.
  const holoFrames=[[0,1,1],[3100,1,1],[3170,.20,.53],[3290,.18,.35],[3400,1,.97],[3530,1,.82],[3670,.18,.40],[3820,.35,.60],[3930,.86,.92],[4250,.92,1],[6250,.92,1],[6770,1,1],[11770,1,1],[11920,.24,.50],[12070,.8,.82],[12240,.28,.52],[12540,.65,.82],[12720,.95,1],[12870,1,1],[17420,1,1]];
function holoSignal(t){for(let i=1;i<holoFrames.length;i++){if(t<=holoFrames[i][0]){const a=holoFrames[i-1],b=holoFrames[i],u=(t-a[0])/(b[0]-a[0]);return [a[1]+(b[1]-a[1])*u,a[2]+(b[2]-a[2])*u]}}return [1,1]}

  const HOLO_MIN_DWELL=15000,HOLO_MAX_DWELL=60000;
  function holoDwell(){return HOLO_MIN_DWELL+Math.floor(Math.random()*(HOLO_MAX_DWELL-HOLO_MIN_DWELL+1));}
  function holoClock(rig,now){
    if(now>=rig.modeSince+rig.modeDuration){
      rig.anomalous=!rig.anomalous;
      rig.recovering=!rig.anomalous;
      rig.modeSince=now;
      rig.modeDuration=holoDwell();
    }
    const age=now-rig.modeSince,remaining=rig.modeDuration-age;
    if(!rig.anomalous){
      // Play the original return and pre-distortion flickers at their original speed.
      if(rig.recovering&&age<630)return 12240+age;
      return Math.max(3100,3670-remaining);
    }
    // Hold each state for a random 15–60 s. Preserve the edge flickers;
    // stretch the coloured projection between those short transitions.
    if(age<580)return 3670+age;
    if(remaining<=470)return 12240-remaining;
    return 4250+(11770-4250)*(age-580)/(rig.modeDuration-580-470);
  }

  // A low-resolution phosphor signal, independent of the lighting renderer.
  // Works even where the mobile editor pauses the physical console animation.
  const bioReducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const bioSignals=new Map();
  const bioDelay=()=>15000+Math.random()*45000;
  function clearBioGlitch(state){
    state.overlay?.remove();
    state.overlay=null;
    state.host.removeAttribute('data-bio-glitch');
    state.started=0;
  }
  function startBioGlitch(state,now){
    const {host}=state;
    const layers=[state.scene];
    if(!state.scene)return;
    const overlay=document.createElement('div');
    overlay.className='bio-glitch-overlay';
    overlay.setAttribute('aria-hidden','true');
    // Map-style torn signal: cut segments, shifted image, and a faint offset echo.
    const bands=state.upper?[[17,22,-4.2],[42,49,6.1],[71,74,-3.6]]:[[19,28,-10.0],[44,54,11.0],[73,79,-8.2]];
    bands.forEach(([top,bottom,shift],i)=>{
      const band=document.createElement('div');
      band.className='bio-glitch-band';
      band.style.setProperty('--top',top+'%');
      band.style.setProperty('--bottom',bottom+'%');
      band.style.setProperty('--shift',shift+'%');
      band.style.setProperty('--cut-left',(state.upper?(i===1?28:12):i===1?10:1)+'%');
      band.style.setProperty('--cut-right',(state.upper?(i===1?11:35):i===1?1:9)+'%');
      band.style.setProperty('--band-delay',(i*22)+'ms');
      for(const name of ['bio-glitch-inner','bio-glitch-echo']){
        const inner=document.createElement('div');
        inner.className=name;
        for(const layer of layers)inner.append(layer.cloneNode(true));
        band.append(inner);
      }
      overlay.append(band);
    });
    host.append(overlay);
    host.setAttribute('data-bio-glitch','true');
    state.overlay=overlay;
    state.started=now;
  }
  function paintBioRaster(state,now,still){
    const {canvas,ctx:g}=state,w=canvas.width,h=canvas.height;
    const airborne=!!state.host.closest('.projected-bio,.mobile-bio,.regiment-hololith');
    const upper=state.upper;
    const age=state.started?now-state.started:-1;
    const fault=age>=0&&age<1000;
    const strength=fault?Math.min(1,age/100,(1000-age)/170):0;
    const rnd=Math.random;
    g.clearRect(0,0,w,h);
    if(upper){
      const energy=still?1:.94+.035*Math.sin(now/310)+.025*Math.sin(now/97)-(fault?.13*strength:0);
      state.host.style.setProperty('--hololith-energy',energy.toFixed(3));
      for(let i=0;i<1050;i++){
        const x=rnd()*w|0,y=rnd()*h|0;
        g.fillStyle='rgba(151,252,95,'+(.10+rnd()*.32)+')';
        g.fillRect(x,y,1+(i%7===0?2:0),1);
      }
      for(let i=0;i<32;i++){
        const x=rnd()*w|0,y=rnd()*h|0;
        g.fillStyle='rgba(207,255,140,'+(.16+rnd()*.35)+')';
        g.fillRect(x,y,1+rnd()*7|0,1);
      }
    }
    // Fine-grained green phosphor snow is always visible, rather than a static stripe texture.
    g.fillStyle=airborne?'rgba(169,255,118,.085)':'rgba(157,240,92,.16)';
    for(let i=0;i<4200;i++)g.fillRect(rnd()*w|0,rnd()*h|0,1,1);
    g.fillStyle=airborne?'rgba(0,9,2,.055)':'rgba(0,9,2,.29)';
    for(let i=0;i<3200;i++)g.fillRect(rnd()*w|0,rnd()*h|0,1+(i%3===0),1);
    g.fillStyle=airborne?'rgba(159,249,110,.12)':'rgba(159,249,110,.20)';
    for(let i=0;i<155;i++)g.fillRect(rnd()*w|0,rnd()*h|0,1+rnd()*6|0,1);
    // Keep the subtle airborne traversal, never paint a bright full-width sweep on the CRT portrait.
    if(airborne&&!upper){
      const y=still?h*.38:(now%3400)/3400*h;
      const sweep=g.createLinearGradient(0,y-18,0,y+11);
      sweep.addColorStop(0,'rgba(87,173,43,0)');
      sweep.addColorStop(.63,'rgba(124,239,83,.025)');
      sweep.addColorStop(.70,'rgba(177,255,124,.075)');
      sweep.addColorStop(1,'rgba(87,173,43,0)');
      g.fillStyle=sweep;g.fillRect(0,y-18,w,29);
    }
    if(fault){
      // A concentrated storm of dots and short digital dropouts migrates across the torn bands.
      const centre=h*(.18+.65*(age/1000)),spread=h*.22;
      for(let i=0;i<1050;i++){
        const py=centre+(rnd()-.5)*spread;
        if(py<0||py>=h)continue;
        const px=rnd()*w|0;
        g.fillStyle=i%6===0?'rgba(0,5,0,'+(.82*strength)+')':'rgba(173,255,110,'+((.3+rnd()*.55)*strength)+')';
        g.fillRect(px,py|0,i%6===0?8+rnd()*28:1+rnd()*8,i%6===0?2+rnd()*2:1);
      }
      for(let i=0;i<9;i++){
        g.fillStyle='rgba(2,15,4,'+(.65*strength)+')';
        g.fillRect(rnd()*w|0,centre+(rnd()-.5)*spread,20+rnd()*92,1+rnd()*3);
      }
      g.fillStyle='rgba(157,255,99,'+(.45*strength)+')';
      if(!upper)g.fillRect(w*.07,centre,w*.86,1);
      else for(let j=0;j<7;j++)g.fillRect(w*(.15+rnd()*.55),centre+(rnd()-.5)*spread,3+rnd()*21,1);
    }
  }
  function tickBioGlitch(){
    if(!dialog.open||document.hidden)return;
    const now=performance.now(),still=bioReducedMotion.matches;
    const mode=screen.querySelector('.bridge')?.dataset.projection;
    const zones=mode==='world'?['.regiment-hololith']:mode==='character'?['.projected-bio','.mobile-bio']:['.main-bio'];
    const hosts=new Set();
    for(const zone of zones){
      const el=screen.querySelector(zone);
      const host=el?.querySelector('.bio-composite')||el?.querySelector('.bio-image')||el?.querySelector('.reg-world-plane');
      if(!host||!host.getClientRects().length||host.getBoundingClientRect().width<2)continue;
      hosts.add(host);
      let state=bioSignals.get(host);
      if(!state){
        const canvas=document.createElement('canvas');
        canvas.className='bio-signal-raster';canvas.width=480;canvas.height=192;
        canvas.setAttribute('aria-hidden','true');
        let scene=Array.from(host.children).find(el=>el.classList.contains('bio-signal-scene'));
        if(!scene){
          scene=document.createElement('div');scene.className='bio-signal-scene';
          while(host.firstChild)scene.append(host.firstChild);
          host.append(scene);
        }
        host.append(canvas);
        const ctx=canvas.getContext('2d');
        if(!ctx){canvas.remove();continue;}
        const upper=wide.matches&&!!host.closest('.projected-bio,.regiment-hololith');
        state={host,canvas,ctx,scene,upper,overlay:null,started:0,next:now+(upper?1800+Math.random()*1800:bioDelay()),painted:false};
        bioSignals.set(host,state);
      }
      if(state.started&&(still||now-state.started>=1000)){
        clearBioGlitch(state);state.next=now+(state.upper?4500+Math.random()*4500:bioDelay());
      }
      if(!still&&!state.started&&now>=state.next)startBioGlitch(state,now);
      if(!still||!state.painted){paintBioRaster(state,now,still);state.painted=true;}
    }
    for(const [host,state] of bioSignals)if(!hosts.has(host)){
      clearBioGlitch(state);state.canvas.remove();bioSignals.delete(host);
    }
  }
  setInterval(tickBioGlitch,85);

  let rig;
  function aim(machine, now) {
    if(machine.inert)return;
    if(!rig||rig.machine!==machine){
      const board=screen.querySelector('.sector-board'), head=screen.querySelector('.servo'), beam=screen.querySelector('.light-cone');
      rig={machine,board,head,beam,ctx:beam.getContext('2d'),anomalous:false,recovering:false,modeSince:now,modeDuration:holoDwell(),dim:screen.querySelector('#green-mask')};
    }
    const {board,head,beam,ctx:g}=rig;
    if(!g)return;
    const phase=now*Math.PI/5000;
    const projection=screen.querySelector(".bridge")?.dataset.projection;
    const projectingRegiment=projection==="world";
    const projectingCharacter=projection==="character"||projectingRegiment;
    const upperOptics=wide.matches&&projectingCharacter;
    const clock=projectingCharacter?0:holoClock(rig,now);
    const [beamPower,mapPower]=holoSignal(clock);
    board.style.filter='opacity('+mapPower+')';
    const anomalous=clock>=3670&&clock<12240;
    const ghost=screen.querySelector('#hostile');
    // Both layers occupy exactly the same moving map plane.
    screen.querySelector('#green-map').setAttribute('display',anomalous?'none':'inline');
    screen.querySelector('.caption-map').style.opacity=anomalous?0:mapPower;
    ghost.setAttribute('display',anomalous?'inline':'none');
    if(anomalous){
      const purple=true;
      const tint=purple?'#bd68ff':'#ff4741'; ghost.setAttribute('color',tint); screen.querySelector('#hostile-grid').setAttribute('color',tint); screen.querySelector('#hostile-scan').setAttribute('color',tint);
      const vanish=Math.max(0,Math.min(1,(12240-clock)/420));
      const focus=screen.querySelector('#prime-focus');
      focus.setAttribute('opacity',(vanish*(.78+.22*Math.sin(now*.004))).toFixed(3));
      const colors=[[255,60,65],[48,155,255],[94,245,31],[204,72,255]];
      const position=Math.min(3.999,Math.max(0,(clock-3670)/2140));
      const index=Math.floor(position),a=colors[index],b=colors[Math.min(3,index+1)];
      const raw=Math.max(0,Math.min(1,((position-index)-.72)/.28)),f=raw*raw*(3-2*raw);
      const rgb=a.map((v,i)=>Math.round(v+(b[i]-v)*f));
      board.querySelector('.chart').style.setProperty('--prime-color','rgb('+rgb.join(',')+')');
      screen.querySelector('#lens-color').setAttribute('values',purple?'0 .76 0 0 0  0 .76 0 0 0  0 .80 0 0 0  0 0 0 1 0':'0 1 0 0 0  0 .11 0 0 0  0 .06 0 0 0  0 0 0 1 0');
      screen.querySelector('#lens-power').setAttribute('slope',beamPower);
      head.style.filter='url(#hostile-lens)';
      beam.style.filter='grayscale(.86) brightness(.92)';
    }else{
      beam.style.filter='none';
      rig.dim.setAttribute('values','0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  '+[-9*(1-beamPower),12*(1-beamPower),-2.4*(1-beamPower),0,-0.07].join(' '));
      head.style.filter=upperOptics?'url(#hololith-lens)':'url(#dim-lens)';
    }
    const u=(1-Math.cos(phase*2))*.5;
    const x=26.56+.14*u, y=8.82+.62*u;
    const s=18.2/330;
    const desiredWidth=projectingCharacter?1360:1040;
    if(beam.width!==desiredWidth)beam.width=desiredWidth;
    let axis,X,Y,opticalEnergy=1;
    if(projectingCharacter){
      // Aim at the visible biological image (not the hidden, tilted sector map).
      // The lens and projected image share the same bridge coordinate space.
      const surface=screen.querySelector(".holo-sector");
      const portrait=(projectingRegiment?screen.querySelector(".regiment-hololith .reg-world-plane"):null) || screen.querySelector(".projected-bio .bio-composite") ||
        screen.querySelector(".projected-bio .bio-image");
      const base=surface.getBoundingClientRect(),target=portrait?.getBoundingClientRect();
      if(upperOptics){opticalEnergy=Number(portrait?.style.getPropertyValue("--hololith-energy"))||.95;const optic=screen.querySelector("#hololith-optic-intensity");if(optic)optic.setAttribute("slope",(.62*opticalEnergy).toFixed(3));}
      if(target?.width>1 && target.height>1 && base.width>1){
        const unit=base.width/100;
        X=(target.left+target.width*.52-base.left)/unit;
        Y=(target.top+target.height*.5-base.top)/unit;
      }else{X=50;Y=7;}
      axis=Math.atan2(Y-y,X-x);
    }else{
      // Original sector-map geometry and footprint are intentionally unchanged.
      axis=Math.atan2(10.065-y,49.1-x);
      const w=machine.getBoundingClientRect().width/100;
      const matrix=getComputedStyle(board).transform;
      const mat=matrix==='none'?new DOMMatrixReadOnly():new DOMMatrixReadOnly(matrix);
      function point(a,b){
        const p=mat.transformPoint({x:(a-.5)*33.4*w,y:(b-.5)*22.85*w});
        return [49.1+p.x/p.w/w,10.065+p.y/p.w/w];
      }
      const landing=anomalous?.40:.086;
      const A=point(landing,0),B=point(landing,1),dx=B[0]-A[0],dy=B[1]-A[1];
      const slope=Math.tan(axis),t=((A[0]-x)*slope+y-A[1])/(dy-dx*slope);
      X=A[0]+dx*t;Y=A[1]+dy*t;
    }
    head.style.transform='translate('+(x-189*s)+'cqw,'+(y-149*s)+'cqw) rotate('+(axis-0.433)+'rad)';
    const cycle=((now-start)%8000)/8000;
    const drive=Math.exp(-(((cycle-.097)/.052)**2));
    if(!rig.sheet){

      // Soft angular density in lens space, with filaments of different lengths.
      const sheet=rig.sheet=document.createElement('canvas');
      sheet.width=512;sheet.height=448;
      const ctx=sheet.getContext('2d'),im=ctx.createImageData(512,448);
      for(let j=0;j<448;j++)for(let i=0;i<512;i++){
        const a=(i-48)/380,b=(j-224)/380;
        const angle=Math.atan2(b,a+.047),r=Math.hypot(a,b);
        const gauss=q=>Math.exp(-q*q);
        const edge=Math.max(0,Math.min(1,(1.08-a+.28*b)/.4));
        const fade=edge*edge*(3-2*edge)*gauss(b/.36);
        const density=(.23*gauss(angle/.4)+.21*gauss((angle+.05)/.21))*
          (.96+.08*Math.sin(21*angle+1.4*r)+.06*Math.sin(37*angle-2*r))*Math.exp(-1.95*r);
        const n=(j*512+i)*4;
        im.data[n]=123;im.data[n+1]=229;im.data[n+2]=32;
        im.data[n+3]=255*(fade*density+.23*gauss(r/.105));
      }
      ctx.putImageData(im,0,0);
      ctx.globalCompositeOperation='lighter';
      for(let i=1;i<=23;i++){
        const angle=.45*Math.sin(i*21.91)*(.65+.35*Math.cos(i*2.76));
        const l=380*(.38+.63*(.5+.5*Math.sin(32.1*i)));
        ctx.save();ctx.translate(48,224);ctx.rotate(angle);
        const color=ctx.createLinearGradient(0,0,l,0);
        for(const [pos,val] of [[0,0],[.1,.15],[.35,.11],[.78,.04],[1,0]])
          color.addColorStop(pos,'rgba(179,255,68,'+val*(.65+.35*Math.cos(i*7.4))+')');
        ctx.strokeStyle=color;ctx.lineWidth=.5+(i%5)*.36;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(l,0);ctx.stroke();ctx.restore();
      }
    }
    if(upperOptics&&!rig.holoOpticSheet){
      // A projected luminous field: soft optical density grows from the lens
      // towards the image volume, with no flashlight spokes or rectangular wall.
      const sheet=rig.holoOpticSheet=document.createElement('canvas');
      sheet.width=512;sheet.height=448;
      const ctx=sheet.getContext('2d'),im=ctx.createImageData(512,448);
      const gaussian=q=>Math.exp(-q*q);
      for(let j=0;j<448;j++)for(let i=0;i<512;i++){
        const a=(i-48)/380,b=(j-224)/380,n=(j*512+i)*4;
        if(a<0||a>1.18)continue;
        const t=Math.min(1,a);
        const radius=.015+.34*Math.pow(t,.98);
        const end=Math.max(0,Math.min(1,(1.18-a)/.44));
        const startFade=Math.min(1,a/.032);
        const body=.20*gaussian(b/(radius+.012))*(.45+.55*t);
        const transmission=.13*gaussian(b/(.012+.07*t))*Math.exp(-1.4*t);
        const fringes=.024*gaussian(b/(radius*.8+.01))*(.6+.4*Math.sin(39*b/(radius+.01)+a*8));
        im.data[n]=166;im.data[n+1]=245;im.data[n+2]=92;
        im.data[n+3]=255*startFade*end*(body+transmission+fringes);
      }
      ctx.putImageData(im,0,0);
    }
    const d=Math.hypot(X-x,Y-y);
    g.setTransform(40,0,0,40,-1000,0);g.clearRect(25,0,beam.width/40,18);
    g.translate(x,y);g.rotate(axis);g.scale(d/380,d/380*(projectingCharacter?1.18:1));
    if(upperOptics){
      // The optic and the projection use the same signal power.
      g.globalAlpha=.78*opticalEnergy;
      g.drawImage(rig.holoOpticSheet,-48,-224);
      const still=bioReducedMotion.matches;
      for(let i=0;i<57;i++){
        const a=((still?0:now*.00026)+i*.381966)%1.04;
        const b=Math.sin(i*12.971)*(.014+.24*a)*(.46+.54*Math.sin(i*i*1.21)**2);
        const alpha=(.08+.25*(.5+.5*Math.sin(i*7.31)))*Math.min(1,a/.15,(1.06-a)/.18);
        if(alpha<=0)continue;
        g.fillStyle='rgba(190,255,124,'+alpha.toFixed(3)+')';
        g.fillRect(a*380,b*380,1.3+(i%4)*1.1,.7+(i%3)*.25);
      }
      g.globalAlpha=1;
    }else{
      g.globalAlpha=(.70+.28*drive+.02*Math.cos(2*phase))*beamPower;
      g.drawImage(rig.sheet,-48,-224);
    }
    const first=clock>=3150&&clock<3670,second=false;
    if(!first&&!second){
      if(rig.distorted){
        rig.clean.removeAttribute("clip-path");
        rig.echo.setAttribute("display","none");
        rig.distorted=false;
      }
      return;
    }
    if(!rig.clean){
      rig.clean=board.querySelector('#stable');
      rig.echo=board.querySelector('#slips');
      rig.keep=board.querySelector('#remain');
      rig.bands=Array.from(rig.echo.children);
    }
    const progress=first?(clock-3150)/520:(clock-6250)/520;
    const envelope=Math.min(1,progress*6,(1-progress)*4);
    const bands=first?[[218,18,-16],[254,29,26],[305,13,15]]:[[326,25,-24],[372,17,18]];
    const travel=first?15*progress:-18*progress;
    let keep='M16 18h760v520H16Z';
    rig.distorted=true;
    rig.echo.removeAttribute('display');
    rig.bands.forEach((row,i)=>{
      if(!bands[i]){row.setAttribute('display','none');return}
      row.removeAttribute('display');
      const [top,height,dx]=bands[i], y=top+travel;
      const offset=dx*envelope*(.95+.05*Math.sin(progress*15+i));
      const left=first?121:177,width=first?479:448;
      const cut='M'+left+' '+y+'h'+width+'v'+height+'h-'+width+'Z';
      keep+=cut;
      board.querySelector('#row'+i).setAttribute('d',cut);
      const [line,ghost,snow]=row.children;
      line.setAttribute('transform','translate('+offset+' 0)');
      line.setAttribute('opacity',1-envelope*(i===0?.36:.11));
      ghost.setAttribute('transform','translate('+(-offset*.46)+' 3)');
      ghost.setAttribute('opacity',envelope*(i===0?.23:.34));
      if(i===(first?1:0)){
        let noise='',drop='';
        for(let j=0;j<65;j++){
          const px=(first?191:347)+(j*67+Math.floor(progress*7)*43)%228,py=y+((j*13.33)%height);
          if(j%5===0)drop+='M'+px+' '+py+'h'+(8+j%31)+'v3h-'+(8+j%31)+'Z';
          else noise+='M'+px+' '+py+'h'+(1+j%12);
        }
        snow.children[0].setAttribute('d',drop);
        snow.children[1].setAttribute('d',noise);
        snow.setAttribute('opacity',envelope);
      }else snow.setAttribute('opacity',0);
    });
    rig.keep.setAttribute('d',keep);
    rig.clean.setAttribute('clip-path','url(#rest)');
  }
  function tick(now){
    ticket=0;
    const machine=screen.querySelector(".machine");
    if(!dialog.open||!machine||document.hidden||!engine)return;
    try{
      if(!start)start=now;
      engine.mount(machine);
      aim(machine,now);
      engine.paint(Math.floor((now-start)*.03)%240);
      if(!machine.inert)ticket=requestAnimationFrame(tick);
    }catch{fallback()}
  }
  function updateMotion(){
    if(ticket)cancelAnimationFrame(ticket);
    if(engine && !document.hidden)ticket=requestAnimationFrame(tick);
  }
  atlas.onload=()=>{
    try {engine=createEngine();updateMotion()} catch {fallback()}
  };
  atlas.onerror=fallback;
  atlas.src="pulse-clear.png";
  document.addEventListener("visibilitychange",updateMotion);
  // Coordinates in the 1800 x 954 Cycles plate. Each crop includes its
  // occluded light on the surrounding steel, but no user text or key labels.
  const sigils = {
    character: "M16 2V30M13 5L16 2L19 5M13 27L16 30L19 27M5 7L27 25M5 25L27 7",
    regiment: "M3 26L12 5L16 17L21 1L26 28M9 16L14 13M18 10L24 14",
    xeno: "M3 16L16 2L29 16L16 30ZM16 3V29M8 16L16 11L24 16L16 21Z",
    "power-armor": "M16 3V30M6 4L7 13L16 17L25 13L26 4M11 21H21M13 26H19",
    workshop: "M3 8L28 26L16 2L3 26L28 8M16 17V30",
    dossier: "M16 1L30 15L16 29L2 15ZM16 4V26M11 15L16 10L21 15L16 20Z",
    stats: "M3 29L8 11L16 2L24 11L29 29M16 3V30M8 11L16 16L24 11",
    development: "M6 2H26L6 30H26ZM13 6L16 10L19 6M13 26L16 22L19 26",
    files: "M3 6L26 26M6 3L2 8M29 6L6 26M26 3L30 8M10 10L16 5L22 10",
  };
  // Approved visual references selected by the owner; original generator data is unchanged.
  const BIO_REFERENCES = {"human": {"url": "assets/bio-test/darktide-human-reference.png", "style": "--iw:296.30%;--ih:133.33%;--ix:-175.19%;--iy:-2.00%", "crop": true, "source": "https://forums.fatsharkgames.com/t/dev-blog-character-customization/49024"}, "astartes": {"url": "https://i.pinimg.com/originals/9f/6d/c2/9f6dc2eed12010f88a02aba158755743.jpg", "style": "--pos:50% 30%;--zoom:1.08", "crop": false, "source": "https://www.pinterest.com/pin/space-marine-portrait-art-by-toni-justamante-jacobs-40k-gallery--582090320619836470/"}, "eldar": {"url": "https://i.pinimg.com/736x/7b/20/09/7b2009e0914a46f3b34612624c473b63.jpg", "style": "--iw:101.41%;--ih:125.00%;--ix:-1.41%;--iy:-2.50%", "crop": true, "source": "https://dk.pinterest.com/pin/706431891591206189/"}, "drukhari": {"url": "https://www.gamerguides.com/assets/media/crop768/15/35872/marazhai_icon-61b88038.png", "style": "--pos:50% 25%;--zoom:1.12", "crop": false, "source": "https://www.gamerguides.com/warhammer-40k-rogue-trader/database/companions/companions/marazhai"}, "ogryn": {"url": "https://darktide.gameslantern.com/storage/sites/darktide/build-editor/cover-images/RmoOvYtN9hjh9DpLeSWoH66dL3DRUITqy25A6d4I.jpg", "style": "--iw:226.73%;--ih:102.04%;--ix:-63.36%;--iy:0.00%", "crop": true, "source": "https://darktide.gameslantern.com/builds/9b89f339-3aba-490d-9de1-8fc37876f5b9/ogryn-tanky-and-indomitable"}, "ratling": {"url": "https://wh40k.lexicanum.com/mediawiki/images/9/91/Ratling_squad.jpg", "style": "--iw:191.22%;--ih:204.08%;--ix:0.00%;--iy:-58.16%", "crop": true, "source": "https://wh40k.lexicanum.com/wiki/File:Ratling_squad.jpg"}, "squat": {"url": "https://www.belloflostsouls.net/wp-content/uploads/2022/05/Leagues-of-votann-face-3.jpg", "style": "--pos:48% 45%;--zoom:1.12", "crop": false, "source": "https://www.belloflostsouls.net/2022/05/warhammer-40k-the-leagues-of-votann-are-clones.html"}, "beastman": {"url": "https://i.pinimg.com/originals/06/a6/46/06a646fc85283b38c5ba5ae2a5887428.png", "style": "--iw:182.43%;--ih:263.16%;--ix:-39.39%;--iy:0.00%", "crop": true, "source": "https://www.pinterest.com/pin/591941944793634858/"}, "mutant": {"url": "https://wh40k.lexicanum.com/mediawiki/images/0/0f/Dark_Heresy_-_Creatures_Anathema_-_Hullghast.jpg", "style": "--iw:205.77%;--ih:125.00%;--ix:-32.31%;--iy:-10.00%", "crop": true, "source": "https://wh40k.lexicanum.com/wiki/File:Dark_Heresy_-_Creatures_Anathema_-_Hullghast.jpg"}, "tau": {"url": "https://i.pinimg.com/originals/5e/35/29/5e352921a4c164995007fe4e104151b7.jpg", "style": "--pos:50% 30%;--zoom:1.22", "crop": false, "source": "https://www.pinterest.com/pin/a-warrior-calls-tau-concept-marcus-whinney--250160954293144513/"}};
  function portraitInfo(c){
    return BIO_REFERENCES[c.race.id] || BIO_REFERENCES.human;
  }
  // Approved landscape catalog; no character/regiment mechanics modified.
  const WORLD_ART = {"wild-world": {"url": "https://wh40k.lexicanum.com/mediawiki/images/2/2a/Feral_World.jpg", "name": "Дикий мир", "source": "https://wh40k.lexicanum.com/wiki/Feral_World"}, "feudal-world": {"url": "https://cdn.sega.co.uk/mhc-tw/public/styles/3840/public/content/post/image/brettonia_0201.jpg.webp?itok=hro0diJn", "name": "Феодальный мир", "source": "https://www.totalwar.com/news/total-war-warhammer-assembly-kit-terry-intro"}, "death-world-nature": {"url": "https://i.pinimg.com/736x/74/7c/01/747c01e6977fe5dbaac7bbab6e567e81.jpg", "name": "Мир смерти — природа", "source": "https://www.pinterest.com/pin/526780487656205266/"}, "death-world-technogenic": {"url": "https://i.pinimg.com/originals/7e/dc/89/7edc89cd764a3349715d21e20905e7cf.jpg", "name": "Мир смерти — техногенный", "source": "https://www.pinterest.com/pin/521010250641645949/"}, "frontier": {"url": "https://cdnb.artstation.com/p/assets/images/images/051/891/229/large/toni-justamante-jacobs-imperium-outpos2.jpg?1658417608", "name": "Мир-фронтир", "source": "https://justaman.artstation.com/projects/3q41RB"}, "prison-world": {"url": "https://3.bp.blogspot.com/-P_pLppB09mA/US0ATgaRtEI/AAAAAAAAF7Q/oKCb8DRQJSU/s1600/RogueTrader_Prison_Mine_MarkMolnar.jpg", "name": "Мир-тюрьма", "source": "https://momarkmagic.blogspot.com/2013/02/rogue-trader-prison-mine.html"}, "agri-world": {"url": "https://wh40k.lexicanum.com/mediawiki/images/d/d3/40k-190-swords-to-plowshares.jpg", "name": "Агро-мир", "source": "https://wh40k.lexicanum.com/wiki/Agri_World"}, "hive-world": {"url": "https://assets-global.website-files.com/65786ec854ee7451f4f72921/66226732112fe1e8f8bb63c1_65786ec854ee7451f4f72be1_Artboard-3.jpg", "name": "Мир-улей", "source": "https://www.playdarktide.com/news/dev-blog-level-design"}, "imperial-world": {"url": "https://i.pinimg.com/originals/f6/a5/9a/f6a59adf7b462420504cf4ea80df039a.png", "name": "Имперский мир", "source": "https://www.pinterest.com/pin/521010250645791535/"}, "fortress-world": {"url": "https://www.belloflostsouls.net/wp-content/uploads/2017/12/600px-HowlingGriffonsFortress.jpg", "name": "Мир-крепость", "source": "https://www.belloflostsouls.net/2017/12/"}, "forge-world": {"url": "https://i.pinimg.com/originals/f2/c0/60/f2c060f602e580fa2e9b7911a3c681cc.jpg", "name": "Мир-кузня", "source": "https://www.pinterest.com/pin/768286017715034674/"}, "battle-fleet": {"url": "https://cdna.artstation.com/p/assets/images/images/011/487/000/large/samuel-allan-battlefleet-interior-10.jpg?1529851257", "name": "Боевой флот", "source": "https://samuelallan.artstation.com/projects/ygwm5"}, "voidborn": {"url": "https://blogger.googleusercontent.com/img/b/R29vZ2xl/AVvXsEjPXFBTfRwxNxBY5Qpc8iFUhOLrtHh-C5XF4pyKs2pQ0dShxEWakChFrFKYhnaUQ-2T-qsWquD6jlIGWeEol94CZhXhs6C0QtPnWURISeOO2n2RXHiaj9TgpkRgm_U7BxSfWl8__xXBNDI/s1600/Dark_Heresy_Panopticon_Station_MarkMolnar.jpg", "name": "Пустотные суда и станции", "source": "https://momarkmagic.blogspot.com/2012/07/warhammer-40k-dark-heresy-illustrations.html"}, "homeworld-016-agromir": {"url": "https://wh40k.lexicanum.com/mediawiki/images/d/d3/40k-190-swords-to-plowshares.jpg", "name": "Агро-мир", "source": "https://wh40k.lexicanum.com/wiki/Agri_World"}, "homeworld-017-dikiy-mir": {"url": "https://wh40k.lexicanum.com/mediawiki/images/2/2a/Feral_World.jpg", "name": "Дикий мир", "source": "https://wh40k.lexicanum.com/wiki/Feral_World"}, "homeworld-018-pogranichnyy-mir": {"url": "https://cdnb.artstation.com/p/assets/images/images/051/891/229/large/toni-justamante-jacobs-imperium-outpos2.jpg?1658417608", "name": "Мир-фронтир", "source": "https://justaman.artstation.com/projects/3q41RB"}, "homeworld-019-imperskiy-mir": {"url": "https://i.pinimg.com/originals/f6/a5/9a/f6a59adf7b462420504cf4ea80df039a.png", "name": "Имперский мир", "source": "https://www.pinterest.com/pin/521010250645791535/"}, "homeworld-020-mir-smerti": {"url": "https://i.pinimg.com/736x/74/7c/01/747c01e6977fe5dbaac7bbab6e567e81.jpg", "name": "Мир смерти — природа", "source": "https://www.pinterest.com/pin/526780487656205266/"}, "homeworld-021-mir-krepost": {"url": "https://www.belloflostsouls.net/wp-content/uploads/2017/12/600px-HowlingGriffonsFortress.jpg", "name": "Мир-крепость", "source": "https://www.belloflostsouls.net/2017/12/"}, "homeworld-022-mir-uley": {"url": "https://assets-global.website-files.com/65786ec854ee7451f4f72921/66226732112fe1e8f8bb63c1_65786ec854ee7451f4f72be1_Artboard-3.jpg", "name": "Мир-улей", "source": "https://www.playdarktide.com/news/dev-blog-level-design"}, "homeworld-023-mir-hram": {"url": "", "name": "Мир-храм", "source": "https://40k.gallery/shrine-world/"}, "homeworld-024-mir-kuznica": {"url": "https://i.pinimg.com/originals/f2/c0/60/f2c060f602e580fa2e9b7911a3c681cc.jpg", "name": "Мир-кузня", "source": "https://www.pinterest.com/pin/768286017715034674/"}, "homeworld-025-mir-ratlingov": {"url": "https://cubicle7games.com/media/wysiwyg/TOW_72904_0054_Introducing_Hernhausen.jpg", "name": "Мир ратлингов", "source": "https://cubicle7games.com/en_EU/blog/a-gms-trusted-shield-%E2%80%93-behind-the-warhammer-the-old-world-roleplaying-game-gamemasters-screen"}, "homeworld-026-mir-ogrinov": {"url": "https://www.joemadart.com/images/mainart/max/Warhammer-40k-Dark-Millennium-decor-madureira-color-m.jpg", "name": "Мир огринов", "source": "https://www.joemadart.com/artpages/dark-angels-temple-ruins-alternative-concept-art.php"}, "homeworld-027-mir-zverolyudov": {"url": "https://whfb.lexicanum.com/mediawiki/images/4/42/Herdstone_TW.jpg", "name": "Мир зверолюдов", "source": "https://whfb.lexicanum.com/wiki/Herdstone"}, "homeworld-028-postapokalipticheskiy-mir": {"url": "https://vignette.wikia.nocookie.net/warhammer40k/images/e/e4/Urgall_Depression_Aftermath.png/revision/latest?cb=20140415173824", "name": "Постапокалиптический мир", "source": "https://warhammer40k.wikia.com/wiki/Drop_Site_Massacre"}, "homeworld-029-pustota": {"url": "https://blogger.googleusercontent.com/img/b/R29vZ2xl/AVvXsEjPXFBTfRwxNxBY5Qpc8iFUhOLrtHh-C5XF4pyKs2pQ0dShxEWakChFrFKYhnaUQ-2T-qsWquD6jlIGWeEol94CZhXhs6C0QtPnWURISeOO2n2RXHiaj9TgpkRgm_U7BxSfWl8__xXBNDI/s1600/Dark_Heresy_Panopticon_Station_MarkMolnar.jpg", "name": "Пустотные суда и станции", "source": "https://momarkmagic.blogspot.com/2012/07/warhammer-40k-dark-heresy-illustrations.html"}, "homeworld-030-feodalnyy-mir": {"url": "https://cdn.sega.co.uk/mhc-tw/public/styles/3840/public/content/post/image/brettonia_0201.jpg.webp?itok=hro0diJn", "name": "Феодальный мир", "source": "https://www.totalwar.com/news/total-war-warhammer-assembly-kit-terry-intro"}, "homeworld-031-shahterskiy-mir": {"url": "https://www.belloflostsouls.net/wp-content/uploads/2024/07/necromunda-hive-secundus-crane-art.jpg", "name": "Шахтёрский мир", "source": "https://www.belloflostsouls.net/2024/07/necromunda-hive-secundus-we-need-this-as-an-rpg-setting-now.html"}, "race-eldar": {"url": "https://wh40k.lexicanum.com/mediawiki/images/5/5f/CraftworldArt7.jpg", "name": "Эльдари — мир-корабль", "source": "https://wh40k.lexicanum.com/wiki/Craftworld"}, "race-drukhari": {"url": "https://wh40k.lexicanum.com/mediawiki/images/thumb/6/68/Commorragh_art_2.jpg/600px-Commorragh_art_2.jpg", "name": "Друкхари — Комморра", "source": "https://wh40k.lexicanum.com/wiki/Commorragh"}, "race-tau": {"url": "https://assets.warhammer-community.com/gallery/all/249ed685.jpg", "name": "Тау — мир септа", "source": "https://www.warhammer-community.com/en-gb/articles/6t4uXwVK/psychic-awakening-beyond-the-startide-nexus/"}};
  // Preserve the source catalogue, but serve the original illustrations locally.
  for (const [id,art] of Object.entries(WORLD_ART)) {
    if (art.url) art.url = 'assets/worlds/'+id+'.webp';
  }
  const RACE_WORLD_ART = Object.freeze({
    eldar:'race-eldar', drukhari:'race-drukhari', tau:'race-tau',
    ogryn:'homeworld-026-mir-ogrinov', ratling:'homeworld-025-mir-ratlingov',
    beastman:'homeworld-027-mir-zverolyudov', mutant:'homeworld-028-postapokalipticheskiy-mir',
    squat:'homeworld-031-shahterskiy-mir'
  });
  function portraitWorld(c){
    if(c.race.id!=='human' && c.race.id!=='astartes') return RACE_WORLD_ART[c.race.id] || '';
    const key=c.world.regimentSnapshot?.homeworldId || c.world.id;
    return WORLD_ART[key] ? key : '';
  }
  function worldPicture(w){
    if(!w.url) return '';
    return `<img class="bio-land-image" src="${esc(w.url)}" alt="" referrerpolicy="no-referrer" onerror="this.hidden=true">`;
  }
  function portraitPane(c,zone){
    const ref=portraitInfo(c),wid=portraitWorld(c),w=WORLD_ART[wid];
    const photo=`<div class="bio-image ${ref.crop?'bio-crop':''}" style="${ref.style}"><img src="${esc(ref.url)}" alt="${esc(c.race.name)}" referrerpolicy="no-referrer"><div class="bio-raster"></div></div>`;
    const label=`<div class="bio-preview-caption"><b>${esc(c.race.name)}</b><span>${esc(c.specialty.name)}</span>${w?`<small>${esc(w.name)}</small>`:''}</div>`;
    const content=w?`<div class="bio-composite"><div class="bio-landscape">${worldPicture(w)}</div><div class="bio-person">${photo}</div><div class="bio-composite-scan"></div></div>${label}`:`<div class="bio-person">${photo}${label}</div>`;
    return `<div class="bio-portrait ${zone}" data-bio-race="${esc(c.race.id)}" data-bio-world="${esc(wid)}" ${w?'data-composite="true"':''}>${content}</div>`;
  }

  function projectWorld(bridge,id,label){
    const plane=bridge.querySelector('.regiment-hololith');
    const art=WORLD_ART[id];
    const mobile=bridge.querySelector('.world-strip');
    bridge.dataset.projection=art?.url && wide.matches?'world':'sector';
    bridge.dataset.editor=window.KadatModes.current();
    const target=wide.matches?plane:mobile;
    if(!target)return;
    target.hidden=!art?.url;
    if(target.dataset.world===id && target.querySelector('img')?.naturalWidth)return;
    if(target.dataset.world===id && target.childElementCount){
      const img=target.querySelector('img');
      if(img?.complete && !img.naturalWidth){target.hidden=true;bridge.dataset.projection='sector'}
      return;
    }
    target.dataset.world=id;
    target.replaceChildren();
    if(!art?.url)return;
    const image=new Image();
    image.alt='';image.referrerPolicy='no-referrer';
    image.onerror=()=>{
      if(!target.contains(image))return;
      target.hidden=true;
      bridge.dataset.projection='sector';
    };
    target.innerHTML='<div class="reg-world-plane"></div><div class="reg-world-title">'+esc(label||art.name)+'</div>';
    target.firstElementChild.append(image);
    image.src=art.url;
  }
  function syncRegiment(){
    const bridge=screen.querySelector('.bridge');
    if(!bridge||page.parentNode!==host||window.KadatModes.current()!=='regiment')return;
    const root=page.querySelector('#regiment-builder-view');
    const view=window.KadatFeatures?.regiment?.view?.();
    if(!root||!view)return;
    const {calc,step,problems}=view;
    const world=calc.selected.homeworld;
    projectWorld(bridge,world?.id||'',world?.name);
    if(!wide.matches)return;
    const footer=bridge.querySelector('.hud.editing footer');
    if(footer&&!footer.querySelector('.regiment-title')){const t=document.createElement('span');t.className='regiment-title';t.textContent='КАДАТ / ПОЛКОВОЙ ФОРМУЛЯР';footer.insertBefore(t,footer.lastChild);}
    let plates=root.querySelector('.regiment-pc-plates');
    if(!plates){plates=document.createElement('div');plates.className='regiment-pc-plates';root.append(plates);}
    const p=(n)=>String(n).padStart(2,'0');
    const cap=calc.remaining+calc.spent;
    const progress=root.querySelector('.regiment-progress');
    let stage=progress.querySelector('.regiment-pc-stage');
    if(!stage){stage=document.createElement('span');stage.className='regiment-pc-stage';progress.append(stage);}
    const stepString=(step+1)+' / 5';
    if(stage.textContent!==stepString)stage.textContent=stepString;
    const result=!root.querySelector('#regiment-result-view').classList.contains('hidden');
    const n=(calc.selected.regimentType?1:0)+calc.selected.training.length+calc.selected.equipmentDoctrines.length;
    const markup='<div class="regiment-pc-screen regiment-pc-status"><small>Состояние</small><strong>'+ (result?'Формуляр сформирован':problems.some(Boolean)?'Формуляр не завершён':'Готово к формированию')+'</strong></div>'+
      '<div class="regiment-pc-screen regiment-pc-budget"><small>Полковые очки</small><div class="reg-amount"><b data-over="'+(calc.remaining<0)+'">'+p(calc.remaining)+'</b><span>/ '+cap+'</span></div><div class="reg-segments">'+Array.from({length:Math.max(1,cap)},(_,i)=>'<i'+(i<calc.remaining?' class="active"':'')+'></i>').join('')+'</div><div class="reg-sub">Израсходовано: '+calc.spent+'</div><small>Очки снабжения</small><div class="reg-amount"><b data-over="'+(calc.equipmentRemaining<0)+'">'+p(calc.equipmentRemaining)+'</b><span>ОС</span></div></div>'+
      '<div class="regiment-pc-screen regiment-pc-doctrines"><small>Доктрины</small><strong>'+n+'/3</strong></div>'+
      '<div class="regiment-pc-screen regiment-pc-type"><small>Тип полка</small><strong>'+esc(calc.selected.regimentType?.name||'Не выбран')+'</strong></div>';
    if(plates.dataset.content!==markup){plates.dataset.content=markup;plates.innerHTML=markup;}
  }
  function syncPortrait(){
    const bridge=screen.querySelector('.bridge');
    if(!bridge)return;
    const c=character.getCharacter();
    if(page.parentNode!==host)return;
    const mode=window.KadatModes.current();
    if(mode==='regiment')return syncRegiment();
    const title=bridge.querySelector('.regiment-title');
    if(title)title.remove();
    projectWorld(bridge,mode==='character'?portraitWorld(c):'',c.world.name);
  }
  function instrument(c, ready, status) {
    const crop = (name,x,y,w,h,content="") =>
      `<div class="slice ${name}" style="--x:${x};--y:${y};--w:${w};--h:${h}">${content}</div>`;

    return `
      ${crop("main-glass",595,145,618,535,`
        <header><strong>КАДАТ</strong><span>Личное дело</span><b>${esc(status)}</b></header>
        ${portraitPane(c,"main-bio")}`)}
      <div class="instrument-side lhs"><div class="slice port-top">
        <div class="bio"><div>${icon("character")}<span>${esc(c.race.name)}</span></div>
          <strong>${esc(c.specialty.name)}</strong><span>${esc(c.world.name)}</span></div>
        <div class="progress"><span>Этапы</span><b>${ready} / 4</b>${segments(ready,4,"Этапы")}</div></div><div class="slice port-bottom">
        <div class="totals"><div>Навыки<b>${number(c.skills.size)}</b></div>
        <div>Таланты<b>${number(c.talents.length)}</b></div></div></div></div><div class="instrument-side rhs"><div class="slice star-top">
        <div class="gauges"><h2>Параметры</h2>${readings(c,true)}</div></div><div class="slice star-bottom">
        <div class="health">Раны<b>${number(c.wounds)}</b></div>
        <div class="funds">Осталось ОО<strong>${number(c.availableXp)}</strong></div></div></div>`;
  }
  function keys(items) {
    return items.map(([id, label]) =>
      `<button data-command="${id}">${lit ? `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="${sigils[id]}"/></svg>` : icon(id)}<span>${label}</span></button>`
    ).join("");
  }
  function readings(profile, compact) {
    const max = statScale(profile.stats);
    return Object.entries(profile.stats).map(([name, value]) =>
      `<div class="reading" title="${esc(statNames[name])}"><span>${esc(compact ? name : statNames[name])}</span>
        <b>${number(value)}</b>${segments(value, max, statNames[name])}</div>`
    ).join("");
  }
  function record(errors) {
    const titles = window.KadatCharacterViews.steps;
    const names = ["character", "regiment", "stats", "development", "dossier"];
    return titles.map(([title, hint], index) => {
      const issues = errors.filter(error => error.step === index);
      return `<button data-step="${index}">${icon(names[index])}
        <span>${esc(title)}<small>${esc(hint)}</small></span>
        <b aria-label="${issues.length ? "Замечания" : "Открыть"}">${issues.length || "›"}</b></button>`;
    }).join("");
  }
  function render() {
    const c = character.getCharacter();
    const errors = character.engine.validate(character.store.get());
    const status = errors.length ? `К заполнению · ${errors.length}` : "Готово";
    const portrait = '<img src="assets/bridge-scan.svg" alt="Эмблема личного дела Кадата">';
    const scale = statScale(c.stats);
    const ready = 4 - new Set(errors.filter(e => e.step < 4).map(e => e.step)).size;
    const style = document.querySelector("#console-style")?.innerHTML ?? '<link rel="stylesheet" href="styles/bridge.css?v=4">';
    screen.innerHTML = `${style}
      <main class="bridge"><div class="holo-sector" aria-hidden="true"><svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="hololith-world-relief" x="-12%" y="-12%" width="124%" height="124%" color-interpolation-filters="sRGB">
<feColorMatrix in="SourceGraphic" type="saturate" values="0" result="gray"/>
<feColorMatrix in="gray" type="matrix" values="0 0 0 0 .30  0 0 0 0 .91  0 0 0 0 .24  1.05 0 0 0 -.16" result="body"/>
<feComponentTransfer in="body" result="soft"><feFuncA type="gamma" amplitude="0.48" exponent="1.18" offset="0"/></feComponentTransfer>
<feConvolveMatrix in="gray" order="3" kernelMatrix="0 -1 0 -1 4 -1 0 -1 0" divisor="1" preserveAlpha="true" result="contours"/>
<feColorMatrix in="contours" type="matrix" values="0 0 0 0 .73  0 0 0 0 1  0 0 0 0 .43  4.4 0 0 0 -.024" result="trace"/>
<feGaussianBlur in="trace" stdDeviation="1.8" result="halo"/>
<feComponentTransfer in="halo" result="mist"><feFuncA type="linear" slope=".88"/></feComponentTransfer>
<feMerge><feMergeNode in="mist"/><feMergeNode in="soft"/><feMergeNode in="trace"/></feMerge></filter><filter id="hololith-person-relief" x="-12%" y="-12%" width="124%" height="124%" color-interpolation-filters="sRGB">
<feColorMatrix in="SourceGraphic" type="saturate" values="0" result="gray"/>
<feColorMatrix in="gray" type="matrix" values="0 0 0 0 .30  0 0 0 0 .91  0 0 0 0 .24  1.42 0 0 0 -.16" result="body"/>
<feComponentTransfer in="body" result="soft"><feFuncA type="gamma" amplitude="0.73" exponent="1.18" offset="0"/></feComponentTransfer>
<feConvolveMatrix in="gray" order="3" kernelMatrix="0 -1 0 -1 4 -1 0 -1 0" divisor="1" preserveAlpha="true" result="contours"/>
<feColorMatrix in="contours" type="matrix" values="0 0 0 0 .73  0 0 0 0 1  0 0 0 0 .43  3.8 0 0 0 -.024" result="trace"/>
<feGaussianBlur in="trace" stdDeviation="1.8" result="halo"/>
<feComponentTransfer in="halo" result="mist"><feFuncA type="linear" slope=".88"/></feComponentTransfer>
<feMerge><feMergeNode in="mist"/><feMergeNode in="soft"/><feMergeNode in="trace"/></feMerge></filter><filter id="bio-project-light" x="-12%" y="-12%" width="124%" height="124%" color-interpolation-filters="sRGB">
<feColorMatrix in="SourceGraphic" type="saturate" values="0" result="gray"/>
<feColorMatrix in="gray" type="matrix" values="0 0 0 0 .30  0 0 0 0 .91  0 0 0 0 .23  1.75 0 0 0 -.24" result="body"/>
<feComponentTransfer in="body" result="soft"><feFuncA type="gamma" amplitude="1" exponent="1.04" offset="0"/></feComponentTransfer>
<feConvolveMatrix in="gray" order="3" kernelMatrix="0 -1 0 -1 4 -1 0 -1 0" divisor="1" preserveAlpha="true" result="contours"/>
<feColorMatrix in="contours" type="matrix" values="0 0 0 0 .76  0 0 0 0 1  0 0 0 0 .44  3.8 0 0 0 -.024" result="trace"/>
<feGaussianBlur in="trace" stdDeviation="1.5" result="halo"/>
<feComponentTransfer in="halo" result="faint"><feFuncA type="linear" slope=".9"/></feComponentTransfer>
<feMerge><feMergeNode in="faint"/><feMergeNode in="soft"/><feMergeNode in="trace"/></feMerge>
</filter><filter id="bio-world-light" x="-12%" y="-12%" width="124%" height="124%" color-interpolation-filters="sRGB">
<feColorMatrix in="SourceGraphic" type="saturate" values="0" result="gray"/>
<feColorMatrix in="gray" type="matrix" values="0 0 0 0 .30  0 0 0 0 .91  0 0 0 0 .23  1.00 0 0 0 -.22" result="body"/>
<feComponentTransfer in="body" result="soft"><feFuncA type="gamma" amplitude=".83" exponent="1.25" offset="0"/></feComponentTransfer>
<feConvolveMatrix in="gray" order="3" kernelMatrix="0 -1 0 -1 4 -1 0 -1 0" divisor="1" preserveAlpha="true" result="contours"/>
<feColorMatrix in="contours" type="matrix" values="0 0 0 0 .76  0 0 0 0 1  0 0 0 0 .44  3.4 0 0 0 -.024" result="trace"/>
<feGaussianBlur in="trace" stdDeviation="1.5" result="halo"/>
<feComponentTransfer in="halo" result="faint"><feFuncA type="linear" slope=".8"/></feComponentTransfer>
<feMerge><feMergeNode in="faint"/><feMergeNode in="soft"/><feMergeNode in="trace"/></feMerge>
</filter><filter id="bio-phosphor" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncR type="table" tableValues=".005 .04 .13 .38 .71 .96"/><feFuncG type="table" tableValues=".015 .17 .40 .70 .93 1"/><feFuncB type="table" tableValues=".008 .055 .12 .23 .46 .73"/></feComponentTransfer></filter><filter id="hololith-lens" color-interpolation-filters="sRGB">
<feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -3.6 5.2 -1.6 0 -.16" result="green"/>
<feComposite in="SourceGraphic" in2="green" operator="out" result="base"/>
<feColorMatrix in="SourceGraphic" type="matrix" values="0 .74 0 0 0  0 .96 0 0 0  0 .37 0 0 0  0 0 0 1 0" result="emission"/>
<feComposite in="emission" in2="green" operator="in" result="optical"/>
<feComponentTransfer in="optical" result="light"><feFuncA id="hololith-optic-intensity" type="linear" slope=".62"/></feComponentTransfer>
<feMerge><feMergeNode in="base"/><feMergeNode in="light"/></feMerge></filter><filter id="dim-lens" color-interpolation-filters="sRGB"><feColorMatrix id="green-mask" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0 0" result="mask"/><feComposite in="SourceGraphic" in2="mask" operator="out"/></filter><filter id="hostile-lens" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -9 12 -2.4 0 -.07" result="green"/><feComposite in="SourceGraphic" in2="green" operator="out" result="base"/><feColorMatrix id="lens-color" in="SourceGraphic" type="matrix" values="0 1 0 0 0  .12 0 0 0 0  0 .1 0 0 0  0 0 0 1 0" result="colored"/><feComposite in="colored" in2="green" operator="in" result="lens"/><feComponentTransfer in="lens" result="dimmed"><feFuncA id="lens-power" type="linear" slope="1"/></feComponentTransfer><feMerge><feMergeNode in="base"/><feMergeNode in="dimmed"/></feMerge></filter></svg><div class="sector-board"><svg class="chart" viewBox="16 18 760 520">
<defs><radialGradient id="star"><stop stop-color="#fffed3"/><stop offset=".29" stop-color="#d2ff95"/><stop offset=".34" stop-color="#c3ff4f" stop-opacity=".38"/><stop offset="1" stop-color="#a9fa45" stop-opacity="0"/></radialGradient>
<clipPath id="rest"><path id="remain" clip-rule="evenodd"/></clipPath>
<clipPath id="cut0"><path id="row0"/></clipPath><clipPath id="cut1"><path id="row1"/></clipPath><clipPath id="cut2"><path id="row2"/></clipPath>
<filter id="gray-nebula" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
<feColorMatrix type="saturate" values="0"/><feGaussianBlur stdDeviation="3.5"/>
<feComponentTransfer><feFuncR type="linear" slope="1.85"/><feFuncG type="linear" slope="1.85"/><feFuncB type="linear" slope="1.85"/></feComponentTransfer></filter>
<radialGradient id="prime-halo"><stop style="stop-color:var(--prime-hot)" stop-opacity=".85"/><stop offset=".16" style="stop-color:var(--prime-bright)" stop-opacity=".63"/><stop offset=".40" style="stop-color:var(--prime-mid)" stop-opacity=".25"/><stop offset="1" style="stop-color:var(--prime-dark)" stop-opacity="0"/></radialGradient>
<filter id="prime-dust-glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="1.25" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="gray-stars" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/></filter>
<pattern id="gray-grid" width="11" height="11" patternUnits="userSpaceOnUse"><path d="M11 0H0V11" stroke="#828b91" stroke-width=".5" opacity=".34" fill="none"/></pattern>
<g id="field"><image href="sector-map.webp" x="16" y="18" width="760" height="520" preserveAspectRatio="none"/>
<g id="points" fill="url(#star)"><circle cx="30" cy="39" r="7"/><circle cx="125" cy="125" r="6"/><circle cx="246" cy="85" r="7"/><circle cx="349" cy="84" r="6"/><circle cx="297" cy="100" r="6"/><circle cx="336" cy="133" r="14"/><circle cx="291" cy="142" r="8"/><circle cx="371" cy="145" r="8"/><circle cx="394" cy="154" r="7"/><circle cx="260" cy="169" r="5"/><circle cx="302" cy="181" r="7"/><circle cx="336" cy="174" r="14"/><circle cx="355" cy="188" r="8"/><circle cx="248" cy="201" r="5"/><circle cx="338" cy="213" r="7"/><circle cx="400" cy="207" r="5"/><circle cx="298" cy="224" r="7"/><circle cx="371" cy="232" r="8"/><circle cx="343" cy="241" r="8"/><circle cx="432" cy="235" r="5"/><circle cx="206" cy="249" r="7"/><circle cx="252" cy="248" r="5"/><circle cx="348" cy="262" r="5"/><circle cx="277" cy="272" r="6"/><circle cx="216" cy="279" r="5"/><circle cx="261" cy="281" r="6"/><circle cx="432" cy="269" r="5"/><circle cx="398" cy="284" r="14"/><circle cx="323" cy="290" r="8"/><circle cx="346" cy="301" r="7"/><circle cx="247" cy="307" r="8"/><circle cx="203" cy="314" r="8"/><circle cx="283" cy="317" r="8"/><circle cx="228" cy="329" r="5"/><circle cx="317" cy="330" r="6"/><circle cx="356" cy="341" r="5"/><circle cx="280" cy="354" r="5"/><circle cx="308" cy="366" r="5"/><circle cx="173" cy="371" r="6"/><circle cx="216" cy="379" r="5"/><circle cx="386" cy="376" r="7"/><circle cx="332" cy="394" r="5"/><circle cx="387" cy="401" r="8"/><circle cx="379" cy="410" r="8"/><circle cx="166" cy="403" r="7"/><circle cx="215" cy="427" r="8"/><circle cx="252" cy="433" r="5"/><circle cx="307" cy="434" r="8"/><circle cx="339" cy="449" r="8"/><circle cx="363" cy="455" r="8"/><circle cx="631" cy="173" r="8"/><circle cx="758" cy="65" r="7"/><circle cx="575" cy="444" r="8"/><circle cx="655" cy="471" r="8"/><circle cx="535" cy="516" r="8"/><circle cx="495" cy="386" r="8"/></g>
</g><pattern id="hostile-grid" width="21" height="21" patternUnits="userSpaceOnUse"><path d="M21 0H0V21" fill="none" stroke="currentColor" stroke-width=".8" opacity=".3"/></pattern>
<pattern id="hostile-scan" width="8" height="5" patternUnits="userSpaceOnUse"><path d="M0 1H8" stroke="currentColor" opacity=".25" stroke-width=".9"/></pattern>
<filter id="mark-glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<clipPath id="faultslice"><rect x="16" y="270" width="760" height="40"/></clipPath>
<path id="khorne-mark" fill-rule="evenodd" d="M10 10H59L75 28L91 10H140V40H119L99 57H140V84H99L140 111V141H10V111L51 84H10V57H51L31 40H10Z M36 104L75 86L114 104H100L75 97L50 104Z M44 26L64 47L56 52L35 26Z M106 26L86 47L94 52L115 26Z"/>
<path id="slaanesh-mark" fill-rule="evenodd" d="M54 10Q54 30 75 29Q96 30 96 10Q108 32 84 44V55Q110 61 119 95Q104 77 84 70V87Q117 93 117 120A42 42 0 1 1 33 120Q33 93 66 87V70Q46 77 31 95Q40 61 66 55V44Q42 32 54 10Z M75 99A21 21 0 1 0 75 141A21 21 0 1 0 75 99Z"/></defs><g id="green-map"><use id="stable" href="#field"/>
<g id="slips" display="none"><g clip-path="url(#cut0)"><use href="#field"/><use href="#field" style="mix-blend-mode:screen"/><g><path fill="black" opacity=".8"/><path stroke="#baff71" stroke-width="2.5" opacity=".75"/></g></g><g clip-path="url(#cut1)"><use href="#field"/><use href="#field" style="mix-blend-mode:screen"/><g><path fill="black" opacity=".8"/><path stroke="#baff71" stroke-width="2.5" opacity=".75"/></g></g><g clip-path="url(#cut2)"><use href="#field"/><use href="#field" style="mix-blend-mode:screen"/><g><path fill="black" opacity=".8"/><path stroke="#baff71" stroke-width="2.5" opacity=".75"/></g></g></g>
<g transform="scale(1 1.4)"><text x="316" y="85">Альфа-скопление</text><text x="349" y="128">КАДАТ-ПРАЙМ</text><text x="411" y="205">КАДАТ-АСТРА</text><text x="531" y="244">Бедственная</text><text x="531" y="267">туманность</text></g></g><g id="hostile" display="none" color="#b9bfc4">
<g id="gray-map"><image id="integrated-map" href="assets/warp-integrated/map-04-complete.webp" x="16" y="18" width="760" height="520" preserveAspectRatio="none"/><rect x="16" y="18" width="760" height="520" fill="url(#gray-grid)"/><g fill="url(#star)" filter="url(#gray-stars)" opacity=".90"><circle cx="30" cy="39" r="7"/><circle cx="125" cy="125" r="6"/><circle cx="246" cy="85" r="7"/><circle cx="349" cy="84" r="6"/><circle cx="297" cy="100" r="6"/><circle cx="336" cy="133" r="14"/><circle cx="291" cy="142" r="8"/><circle cx="371" cy="145" r="8"/><circle cx="394" cy="154" r="7"/><circle cx="260" cy="169" r="5"/><circle cx="302" cy="181" r="7"/><circle cx="355" cy="188" r="8"/><circle cx="248" cy="201" r="5"/><circle cx="338" cy="213" r="7"/><circle cx="400" cy="207" r="5"/><circle cx="298" cy="224" r="7"/><circle cx="371" cy="232" r="8"/><circle cx="343" cy="241" r="8"/><circle cx="432" cy="235" r="5"/><circle cx="206" cy="249" r="7"/><circle cx="252" cy="248" r="5"/><circle cx="348" cy="262" r="5"/><circle cx="277" cy="272" r="6"/><circle cx="216" cy="279" r="5"/><circle cx="261" cy="281" r="6"/><circle cx="432" cy="269" r="5"/><circle cx="398" cy="284" r="14"/><circle cx="323" cy="290" r="8"/><circle cx="346" cy="301" r="7"/><circle cx="247" cy="307" r="8"/><circle cx="203" cy="314" r="8"/><circle cx="283" cy="317" r="8"/><circle cx="228" cy="329" r="5"/><circle cx="317" cy="330" r="6"/><circle cx="356" cy="341" r="5"/><circle cx="280" cy="354" r="5"/><circle cx="308" cy="366" r="5"/><circle cx="173" cy="371" r="6"/><circle cx="216" cy="379" r="5"/><circle cx="386" cy="376" r="7"/><circle cx="332" cy="394" r="5"/><circle cx="387" cy="401" r="8"/><circle cx="379" cy="410" r="8"/><circle cx="166" cy="403" r="7"/><circle cx="215" cy="427" r="8"/><circle cx="252" cy="433" r="5"/><circle cx="307" cy="434" r="8"/><circle cx="339" cy="449" r="8"/><circle cx="363" cy="455" r="8"/><circle cx="631" cy="173" r="8"/><circle cx="758" cy="65" r="7"/><circle cx="575" cy="444" r="8"/><circle cx="655" cy="471" r="8"/><circle cx="535" cy="516" r="8"/><circle cx="495" cy="386" r="8"/></g></g>


<g id="prime-focus" opacity="0" style="mix-blend-mode:screen">
<ellipse class="prime-bloom" cx="336" cy="174" rx="33" ry="25" fill="url(#prime-halo)" opacity=".78"/>
<g class="prime-dust" filter="url(#prime-dust-glow)"><circle cx="332.97" cy="174.02" r="1.12" style="fill:var(--prime-hot)" opacity="0.73"/><circle cx="323.73" cy="174.55" r="0.49" style="fill:var(--prime-hot)" opacity="0.30"/><circle cx="340.69" cy="190.05" r="0.26" style="fill:var(--prime-mid)" opacity="0.41"/><circle cx="333.19" cy="173.70" r="0.33" style="fill:var(--prime-mid)" opacity="0.63"/><circle cx="334.94" cy="175.71" r="0.80" style="fill:var(--prime-dark)" opacity="0.35"/><circle cx="332.04" cy="176.56" r="1.25" style="fill:var(--prime-bright)" opacity="0.44"/><circle cx="340.26" cy="174.50" r="0.68" style="fill:var(--prime-mid)" opacity="0.32"/><circle cx="336.46" cy="166.50" r="0.48" style="fill:var(--prime-bright)" opacity="0.32"/><circle cx="334.79" cy="175.88" r="0.75" style="fill:var(--prime-dark)" opacity="0.67"/><circle cx="331.39" cy="178.11" r="0.96" style="fill:var(--prime-mid)" opacity="0.64"/><circle cx="329.24" cy="165.15" r="0.53" style="fill:var(--prime-bright)" opacity="0.51"/><circle cx="329.46" cy="168.26" r="0.94" style="fill:var(--prime-mid)" opacity="0.29"/><circle cx="345.34" cy="170.61" r="0.77" style="fill:var(--prime-bright)" opacity="0.24"/><circle cx="332.65" cy="168.85" r="1.13" style="fill:var(--prime-mid)" opacity="0.30"/><circle cx="341.85" cy="175.18" r="1.14" style="fill:var(--prime-bright)" opacity="0.47"/><circle cx="334.27" cy="172.13" r="0.99" style="fill:var(--prime-mid)" opacity="0.23"/><circle cx="362.47" cy="178.53" r="0.51" style="fill:var(--prime-hot)" opacity="0.16"/><circle cx="325.78" cy="174.57" r="1.02" style="fill:var(--prime-bright)" opacity="0.58"/><circle cx="351.00" cy="181.85" r="0.71" style="fill:var(--prime-bright)" opacity="0.11"/><circle cx="350.26" cy="172.38" r="0.79" style="fill:var(--prime-mid)" opacity="0.20"/><circle cx="339.13" cy="183.29" r="0.30" style="fill:var(--prime-hot)" opacity="0.66"/><circle cx="339.34" cy="169.83" r="1.16" style="fill:var(--prime-bright)" opacity="0.23"/><circle cx="338.39" cy="168.04" r="0.30" style="fill:var(--prime-mid)" opacity="0.67"/><circle cx="348.98" cy="188.79" r="0.34" style="fill:var(--prime-hot)" opacity="0.27"/><circle cx="336.07" cy="174.19" r="1.04" style="fill:var(--prime-bright)" opacity="0.48"/><circle cx="342.24" cy="163.14" r="0.93" style="fill:var(--prime-mid)" opacity="0.26"/><circle cx="335.42" cy="174.59" r="0.44" style="fill:var(--prime-bright)" opacity="0.78"/><circle cx="326.02" cy="162.22" r="0.61" style="fill:var(--prime-hot)" opacity="0.15"/><circle cx="337.66" cy="173.32" r="0.76" style="fill:var(--prime-mid)" opacity="0.82"/><circle cx="342.82" cy="172.00" r="0.43" style="fill:var(--prime-bright)" opacity="0.62"/><circle cx="338.41" cy="177.20" r="1.21" style="fill:var(--prime-bright)" opacity="0.47"/><circle cx="340.89" cy="172.84" r="1.17" style="fill:var(--prime-bright)" opacity="0.36"/><circle cx="331.79" cy="175.82" r="0.92" style="fill:var(--prime-mid)" opacity="0.51"/><circle cx="334.90" cy="169.90" r="1.09" style="fill:var(--prime-bright)" opacity="0.66"/><circle cx="331.84" cy="173.01" r="0.93" style="fill:var(--prime-hot)" opacity="0.73"/><circle cx="336.05" cy="174.01" r="1.39" style="fill:var(--prime-bright)" opacity="0.76"/><circle cx="332.07" cy="168.08" r="1.05" style="fill:var(--prime-mid)" opacity="0.65"/><circle cx="340.59" cy="172.91" r="0.92" style="fill:var(--prime-hot)" opacity="0.29"/><circle cx="335.16" cy="174.32" r="0.93" style="fill:var(--prime-hot)" opacity="0.29"/><circle cx="333.84" cy="177.72" r="0.98" style="fill:var(--prime-hot)" opacity="0.41"/><circle cx="333.38" cy="175.31" r="0.55" style="fill:var(--prime-mid)" opacity="0.33"/><circle cx="334.28" cy="174.06" r="1.09" style="fill:var(--prime-bright)" opacity="0.36"/><circle cx="336.16" cy="179.49" r="0.69" style="fill:var(--prime-dark)" opacity="0.64"/><circle cx="340.32" cy="178.27" r="0.53" style="fill:var(--prime-mid)" opacity="0.71"/><circle cx="333.54" cy="170.66" r="0.49" style="fill:var(--prime-bright)" opacity="0.57"/><circle cx="336.21" cy="174.26" r="0.76" style="fill:var(--prime-bright)" opacity="0.92"/><circle cx="334.21" cy="177.28" r="0.36" style="fill:var(--prime-bright)" opacity="0.64"/><circle cx="340.73" cy="190.06" r="0.25" style="fill:var(--prime-bright)" opacity="0.31"/><circle cx="336.97" cy="173.70" r="0.96" style="fill:var(--prime-hot)" opacity="0.57"/><circle cx="336.99" cy="186.99" r="0.56" style="fill:var(--prime-dark)" opacity="0.34"/><circle cx="328.60" cy="167.58" r="0.35" style="fill:var(--prime-bright)" opacity="0.32"/><circle cx="328.84" cy="163.01" r="0.83" style="fill:var(--prime-dark)" opacity="0.48"/><circle cx="339.39" cy="174.44" r="0.72" style="fill:var(--prime-bright)" opacity="0.47"/><circle cx="326.63" cy="164.07" r="0.52" style="fill:var(--prime-dark)" opacity="0.33"/><circle cx="336.02" cy="183.91" r="0.72" style="fill:var(--prime-bright)" opacity="0.36"/><circle cx="337.58" cy="173.35" r="0.77" style="fill:var(--prime-mid)" opacity="0.41"/><circle cx="332.97" cy="170.90" r="0.33" style="fill:var(--prime-dark)" opacity="0.31"/><circle cx="343.71" cy="162.40" r="0.53" style="fill:var(--prime-hot)" opacity="0.36"/><circle cx="342.96" cy="171.14" r="0.45" style="fill:var(--prime-mid)" opacity="0.39"/><circle cx="343.89" cy="170.76" r="0.66" style="fill:var(--prime-mid)" opacity="0.32"/><circle cx="333.51" cy="170.98" r="1.04" style="fill:var(--prime-bright)" opacity="0.21"/><circle cx="337.57" cy="184.37" r="0.62" style="fill:var(--prime-hot)" opacity="0.47"/><circle cx="336.36" cy="173.73" r="0.63" style="fill:var(--prime-hot)" opacity="0.36"/><circle cx="341.70" cy="180.98" r="0.71" style="fill:var(--prime-dark)" opacity="0.38"/><circle cx="336.41" cy="173.79" r="0.37" style="fill:var(--prime-dark)" opacity="0.37"/><circle cx="337.31" cy="180.46" r="0.97" style="fill:var(--prime-bright)" opacity="0.63"/><circle cx="336.79" cy="172.52" r="1.30" style="fill:var(--prime-bright)" opacity="0.77"/><circle cx="341.59" cy="177.09" r="0.79" style="fill:var(--prime-hot)" opacity="0.45"/><circle cx="348.25" cy="176.23" r="0.40" style="fill:var(--prime-hot)" opacity="0.20"/><circle cx="334.94" cy="175.32" r="1.19" style="fill:var(--prime-dark)" opacity="0.75"/><circle cx="336.69" cy="174.14" r="1.12" style="fill:var(--prime-hot)" opacity="0.47"/><circle cx="331.21" cy="168.38" r="0.72" style="fill:var(--prime-bright)" opacity="0.39"/><circle cx="329.03" cy="171.41" r="0.62" style="fill:var(--prime-bright)" opacity="0.26"/><circle cx="330.64" cy="174.00" r="1.14" style="fill:var(--prime-mid)" opacity="0.23"/><circle cx="336.91" cy="168.92" r="0.49" style="fill:var(--prime-dark)" opacity="0.57"/><circle cx="338.90" cy="174.69" r="0.77" style="fill:var(--prime-hot)" opacity="0.72"/><circle cx="333.56" cy="176.79" r="0.84" style="fill:var(--prime-mid)" opacity="0.40"/><circle cx="337.51" cy="173.90" r="0.85" style="fill:var(--prime-dark)" opacity="0.28"/><circle cx="341.44" cy="174.81" r="1.01" style="fill:var(--prime-bright)" opacity="0.53"/><circle cx="334.39" cy="167.69" r="0.59" style="fill:var(--prime-bright)" opacity="0.25"/><circle cx="344.02" cy="182.88" r="0.84" style="fill:var(--prime-dark)" opacity="0.36"/><circle cx="326.87" cy="180.05" r="1.11" style="fill:var(--prime-bright)" opacity="0.60"/><circle cx="332.77" cy="169.06" r="0.79" style="fill:var(--prime-mid)" opacity="0.61"/><circle cx="344.34" cy="175.69" r="0.68" style="fill:var(--prime-bright)" opacity="0.40"/><circle cx="333.07" cy="178.10" r="0.56" style="fill:var(--prime-hot)" opacity="0.43"/><circle cx="336.17" cy="174.75" r="0.88" style="fill:var(--prime-hot)" opacity="0.55"/><circle cx="334.51" cy="175.51" r="0.34" style="fill:var(--prime-mid)" opacity="0.38"/><circle cx="346.13" cy="176.05" r="0.60" style="fill:var(--prime-bright)" opacity="0.19"/><circle cx="334.96" cy="175.07" r="0.71" style="fill:var(--prime-hot)" opacity="0.55"/><circle cx="335.60" cy="173.62" r="0.69" style="fill:var(--prime-bright)" opacity="0.82"/></g>
<circle cx="336" cy="174" r="1.9" style="fill:var(--prime-hot)" opacity=".8" filter="url(#prime-dust-glow)"/>
</g>
</g></svg></div>
<div class="regiment-hololith" hidden></div><img class="caption-map" src="sector.webp" alt=""><canvas aria-hidden="true" width="1040" height="720" class="light-cone"></canvas><img class="servo" src="servo.webp" alt=""></div>
        <section class="machine">
          ${instrument(c, ready, status)}
          <nav class="keyboard" aria-label="Управление пультом">
            <div>${keys(modes)}</div>
            <div>${keys([["dossier","Досье"],["stats","Параметры"],["development","Развитие"],["files","Черновики"]])}</div>
          </nav>
        </section>
        <section class="overlay" aria-label="Досье" hidden>
          <div class="hud">
            <nav class="tabs">${keys([["dossier","Досье"],...modes])}</nav>
            <div class="workspace" data-sheet="profile"><nav class="sheets" aria-label="Раздел досье"><button data-sheet-key="records" aria-pressed="false">Этапы</button><button data-sheet-key="profile" aria-pressed="true">Профиль</button><button data-sheet-key="stats" aria-pressed="false">Показатели</button></nav>
              <section class="records"><h2>Реестр</h2>${record(errors)}</section>
              <section class="profile">
                <h2>Личное дело</h2>
                <div class="holo">${portrait}</div>
                <div class="caption"><strong>${esc(c.name)}</strong><span>${esc(c.race.name)} · ${esc(c.specialty.name)}</span></div>
                <div class="facts"><span>${esc(c.world.name)}</span>
                  <div>Раны<b>${number(c.wounds)}</b></div>
                  <div>Осталось ОО<b>${number(c.availableXp)}</b></div>
                </div>
              <button class="inventory" data-command="inventory">Снаряжение</button></section>
              <section class="stats"><h2>Характеристики <small>0–${number(scale)}</small></h2>${readings(c,false)}</section>
            </div>
            <footer><button data-command="back">${icon("back")}К пульту</button><span>${esc(status)}</span>
            <button data-step="4">${icon("editor")}Открыть редактор досье</button></footer>
          </div>
        </section>
      </main>`;
  }

  function markView(view) {
    screen.querySelectorAll(".keyboard [aria-current]").forEach(key => key.removeAttribute("aria-current"));
    for (const tab of screen.querySelectorAll(".tabs button")) {
      const command = tab.dataset.command;
      const active = command === view;
      tab.setAttribute("aria-pressed", String(active));
      const key = screen.querySelector(`.keyboard [data-command="${command}"]`);
      if (active) key.setAttribute("aria-current", "page");
      else key.removeAttribute("aria-current");
    }
  }

  function showPanel(open) {
    const panel = screen.querySelector(".overlay");
    panel.hidden = !open;
    // The console itself displays the character profile. Shortcuts and menus
    // are actions within a module, not additional navigation modes.
    if (page.parentNode !== host) markView(open ? "dossier" : "character");
    screen.querySelector(".machine").inert = open && !wide.matches;
    if (lit) updateMotion();
    const focus = open ? '.overlay [data-command="back"]' : '.keyboard [data-command="dossier"]';
    screen.querySelector(focus).focus({ preventScroll: true });
  }
  // Slot the original light DOM into the HUD so document selectors, delegated
  // events and all editor stores keep referring to the same elements.
  const wide=matchMedia('(min-width:781px)');
 wide.addEventListener('change',()=>{const m=screen.querySelector('.machine');if(m){m.inert=!wide.matches&&!screen.querySelector('.overlay').hidden;updateMotion()}});
 function layoutCatalog(){
 const root=page.querySelector('#workshop-stage');
 if(!root)return;
 const list=root.querySelector('.ws-catalog-list,.ws-catalog-empty');
 if(!list)return;
 const work=root.querySelector('.station-work'),catalog=root.querySelector('.ws-catalog');
 if(wide.matches && !work.contains(list)) work.prepend(list);
 if(!wide.matches && !catalog.contains(list)) catalog.append(list);
}
wide.addEventListener('change',()=>{layoutCatalog();syncPortrait();});
function updateTerminals(){
 layoutCatalog();
 syncRegiment();
 if(!wide.matches||!screen.querySelector('.hud.editing'))return;
 const c=character.getCharacter();
 const old=screen.querySelectorAll('.totals b,.funds strong');
 [c.skills.size,c.talents.length,c.availableXp].forEach((v,i)=>{if(old[i])old[i].textContent=number(v)});
}
new MutationObserver(updateTerminals).observe(document.querySelector('#main-content'),{childList:true,subtree:true});
async function inventory(button){
 const source=editors.content.querySelector("script[src*=arsenal-workshop]");
 if(source&&!loading){button.disabled=true;try{await (source.pending ||= loadScript(source));source.remove()}catch{delete source.pending;button.textContent="Повторить загрузку";return}finally{button.disabled=false}}
 if(!button.isConnected||loading)return;
 const profile=button.parentElement,previous=profile.querySelector('.cargo');
 if(previous){previous.remove();button.textContent='Снаряжение';return}
 const c=character.getCharacter(),V=window.KadatCharacterViews;
 const kit=V.kitSummary(character.store.get(),c);
 if(kit)c.startingKit={named:kit.named,groups:kit.groups.map(x=>x.group),items:kit.groups.flatMap(({picks},group)=>picks.map(p=>({...p.item,group,quality:p.quality})))};
 const t=document.createElement('template');t.innerHTML=V.dossier(c);
 const cargo=t.content.querySelector('[data-station-page="Снаряжение"]');
 cargo.className='cargo';button.before(cargo);button.textContent='К профилю';
}
function selection(card){
 const target=page.querySelector('#builder-view .station-telemetry');
 if(!target)return;
 const stage=page.querySelector('#character-stage');
 let note=target.querySelector('.selected-reading');
 const skill=stage.querySelector('#adv-skill-name');
 const opened=card?.open?card:stage.querySelector('.talent-catalog-card[open]');
 if(!wide.matches||(!skill&&!opened)){note?.remove();return}
 const rows=skill?[skill.selectedOptions[0]?.text,stage.querySelector('.purchase-panel .muted')?.textContent,stage.querySelector('.purchase-panel .availability')?.textContent]:[opened.querySelector('strong').textContent,...Array.from(opened.querySelectorAll('.detail-body>p'),p=>p.textContent)];
 const content=rows.filter(Boolean).join('\n\n');
 if(!note){note=document.createElement('div');note.className='selected-reading';target.prepend(note)}
 if(note.textContent!==content){note.textContent=content;target.scrollTop=0}
}
document.querySelector("#main-content").addEventListener('toggle',e=>{if(e.target.matches('.talent-catalog-card'))selection(e.target)},true);
wide.addEventListener('change',()=>selection());
new MutationObserver(()=>selection()).observe(document.querySelector('#character-stage'),{subtree:true,childList:true});
document.querySelector("#main-content").addEventListener('click',e=>{
 if(wide.matches&&e.target.closest('.wizard-step-button,.wizard-controls button'))requestAnimationFrame(()=>{
 const root=e.target.closest('.station-grid')||page;
 for(const box of root.querySelectorAll('.station-work,.station-telemetry'))box.scrollTop=0;
 })
});


  const page = document.querySelector("#main-content");
  const feedback = document.querySelector("#system-feedback");
  const home = document.createComment("Generator home");
  page.before(home);
  const frameStyle = document.createElement("link");
  frameStyle.rel = "stylesheet";
  frameStyle.href = "styles/bridge-editor.css?v=2";
  function syncMode() {
    syncPortrait();
    const current=window.KadatModes.current();
    const route=consoleRoute();
    if(route.startsWith('#editor-') && !route.startsWith('#editor-'+current) && route!=='#editor-files')
      history.replaceState(null,'','#editor-'+current);
    markView(current);
    if (["#editor-character-2","#editor-character-3"].includes(consoleRoute()) && window.KadatModes.current()==="character") {
      screen.querySelector(".keyboard [aria-current]")?.removeAttribute("aria-current");
      screen.querySelector(consoleRoute().endsWith("-3") ? ".keyboard [data-command=development]" : ".keyboard [data-command=stats]").setAttribute("aria-current","page");
    }
    updateMotion();
    screen.querySelector(".editor-scroll").scrollTop = 0;
  }
  page.addEventListener("click",event=>{
    if(event.target.closest("#regiment-builder-view :is([data-station-show],[data-regiment-go],#regiment-prev,#regiment-next)"))
      screen.querySelector(".editor-scroll")?.scrollTo(0,0);
  });
    // Keep the original content and headings, expose long rule texts on demand.
  const previews = new MutationObserver(() => {
    for(const card of page.querySelectorAll('#regiment-form .regiment-preview-grid > article.regiment-entry-preview')){
      const header=card.querySelector(':scope > header');
      if(!header)continue;
      const detail=document.createElement("details"),title=document.createElement("summary");
      title.append(...header.childNodes);
      header.remove();
      detail.append(title,...card.childNodes);
      card.append(detail);
    }
  });
  previews.observe(page,{childList:true,subtree:true});
  page.addEventListener("click",e=>{
    if(document.body.dataset.registryMode!=="regiment" && e.target.closest("[data-station-show],.wizard-step-button,.wizard-controls button,[data-ws-base],[data-ws-edit]"))
      screen.querySelector(".editor-scroll")?.scrollTo(0,0)
  });
  const modeObserver = new MutationObserver(syncMode);
  const sizeEditor = new ResizeObserver(([entry]) => {
    // The form is sized by the physical screen or mobile HUD, never by legacy page zoom.
    page.style.removeProperty("zoom");
  });
  function mountEditor() {
    if (!frameStyle.isConnected) document.head.append(frameStyle);
    const hud = screen.querySelector(".hud");
    hud.classList.add("editing");
    hud.querySelector(".workspace").innerHTML = '<div class="editor-scroll"><div class="world-strip" hidden></div><slot></slot></div>';
    hud.querySelector("footer").innerHTML =
      '<button data-command="back">' + icon("back") + 'К пульту</button>' +
      '<button data-command="files">' + icon("files") + 'Черновики</button>';
    host.dataset.bridgeHost = "";
    page.hidden=false;host.append(page, feedback);
    if (editors) sizeEditor.observe(hud.querySelector(".editor-scroll"));
    modeObserver.observe(document.body, {attributes:true, attributeFilter:["data-registry-mode"]});
    showPanel(true);
  }
  function unmountEditor() {
    if (page.parentNode !== host) return;
    modeObserver.disconnect();
    sizeEditor.disconnect();
    page.style.removeProperty("zoom");
    document.querySelector(".backup-menu").open = false;
    page.hidden=true;home.after(page, feedback);
    delete host.dataset.bridgeHost;
    render();
  }
  function route() {
    const view = consoleRoute();
    const editor = (dialog.open || editors) && /^#editor-([a-z-]+)(?:-([0-4]))?$/.exec(view);
    const embedded = editor && (editor[1] === "files" || modes.some(([mode]) => mode === editor[1]));
    if (!embedded) {
      notice.remove();
      unmountEditor();
    }
    if (!embedded && !["#console", "#console-dossier"].includes(view)) {
      if (dialog.open) dialog.close();
      return;
    }
    if (!dialog.open) {
      document.body.append(dialog);
      render();
      dialog.showModal();
      document.querySelector("#console-start")?.remove();
    }
    if (embedded && editor[1] === "files") edit("character", undefined, true, true);
    else if (embedded) edit(editor[1], editor[2], false, true);
    else showPanel(view === "#console-dossier");
  }
  // The direct console pages keep the other editors in an inert template.
  // Preserve their classic-script order, including the catalogue before workshop.
  const editors = document.querySelector("#console-editors");
  const notice = document.createElement("div");
  notice.className = "load-note";
  notice.innerHTML = `<span role="status"></span>
    <button data-command="retry">Повторить</button>
    <button data-command="back">К пульту</button>`;
  function message(text, failed = false) {
    notice.querySelector("span").textContent = text;
    notice.querySelector("[data-command=retry]").hidden = !failed;
    screen.append(notice);
  }
  let loading = false;
  let stalled = false;
  function loadScript(source) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = source.getAttribute("src");
      const timer = setTimeout(() => {
        // A late classic script can still execute. Never insert a second copy.
        stalled = true;
        reject(new Error("timeout"));
      }, 15000);
      script.onload = () => { clearTimeout(timer); resolve(); };
      script.onerror = () => { clearTimeout(timer); reject(new Error("network")); };
      document.body.append(script);
    });
  }
  function preloadEditors() {
    // Download in parallel on first demand, then execute in dependency order.
    for (const source of editors.content.children) {
      const link = document.createElement("link");
      link.rel = "preload";
      link.as = "script";
      link.href = source.getAttribute("src");
      document.head.append(link);
    }
    document.head.append(frameStyle);
  }
  async function edit(mode, step, files = false, routed = false) {
    if (!routed && !files) {
      const hash = "#editor-" + mode + (step === undefined ? "" : "-" + step);
      if (location.hash !== hash) {
        location.hash = hash;
        return;
      }
    }
    const requested = consoleRoute();
    if (stalled) {
      message("Загрузка остановилась. Повтор перезагрузит страницу.", true);
      return;
    }
    if (editors?.content.childElementCount) {
      message("Загрузка · " + modes.find(([id]) => id === mode)[1]);
      if (loading) return;
      loading = true;
      dialog.setAttribute("aria-busy", "true");
      try {
        if (!frameStyle.isConnected) preloadEditors();
        while (editors.content.firstElementChild) {
          const source = editors.content.firstElementChild;
          await (source.pending || loadScript(source));
          source.remove();
        }
        notice.remove();
      } catch {
        if (notice.isConnected) message(stalled
          ? "Загрузка остановилась. Повтор перезагрузит страницу."
          : "Не удалось загрузить редактор.", true);
        return;
      } finally {
        dialog.removeAttribute("aria-busy");
        loading = false;
      }
    }
    if (requested !== consoleRoute()) return route();
    {
      if (page.parentNode !== host) mountEditor();
      if (!files) document.querySelector(".backup-menu").open = false;
      window.KadatModes.open(mode);
      syncMode();
    }
    if (files) {
      const menu = document.querySelector(".backup-menu");
      menu.open = true;
      menu.querySelector("#backup-export").focus();
    }
    if (step !== undefined) {
      if (!document.querySelector("#result-view").classList.contains("hidden"))
        document.querySelector("#return-to-builder").click();
      document.querySelector(`#wizard-progress [data-wizard-go="${step}"]`).click();
    }
  }
  screen.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || button.getRootNode() !== screen) return;
    if(button.dataset.sheetKey){
      const zone=button.closest(".workspace");
      zone.dataset.sheet=button.dataset.sheetKey;
      zone.querySelectorAll("[data-sheet-key]").forEach(b=>b.setAttribute("aria-pressed",String(b===button)));
      zone.scrollTop=0;return;
    }
    const { command, step } = button.dataset;
    if(command==="inventory")return inventory(button);if (command === "retry") {
      if (stalled) location.reload();
      else route();
    } else if (command === "files") {
      if (page.parentNode === host) {
        const menu = document.querySelector(".backup-menu");
        menu.open = !menu.open;
        if (menu.open) menu.querySelector("#backup-export").focus();
      } else location.hash = "editor-files";
    } else if (command === "dossier" || command === "back") {
      location.hash = command === "back" ? "console" : "console-dossier";
    } else if (step !== undefined) edit("character", step);
    else if (command === "stats" || command === "development") edit("character", command === "stats" ? 2 : 3);
    else if (command === "files") edit("character", undefined, true);
    else edit(command);
  });
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    if (page.parentNode === host && document.querySelector(".backup-menu").open) {
      document.querySelector(".backup-menu").open = false;
      return;
    }
    if (notice.isConnected || page.parentNode === host || consoleRoute() === "#console-dossier") location.hash = "console";

  });
  character.store.subscribe(()=>syncPortrait());
  // Reflect internal wizard navigation in the address and the active rune too.
  page.addEventListener('click',event=>{
    if(!event.target.closest('#builder-view [data-wizard-go],#wizard-prev,#wizard-next,#return-to-builder'))return;
    queueMicrotask(()=>{
      const step=page.querySelector('#wizard-progress [aria-current=step]')?.dataset.wizardGo;
      if(!step || window.KadatModes.current()!=='character')return;
      const hash='#editor-character-'+step;
      if(location.hash!==hash)history.replaceState(null,'',hash);
      syncMode();
    });
  });
  window.addEventListener("hashchange", route);
  route();
})();

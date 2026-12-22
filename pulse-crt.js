// The desktop console is an optional view of the active draft. Editors own all writes.
(() => {
  "use strict";
  if (!window.matchMedia || !window.HTMLDialogElement) return;
  // Only explicit console links opt into the scaled desktop view on touch screens.
  function consoleRoute() {
    if (location.hash) return location.hash;
    if (true) return "#console";
    if (location.pathname.endsWith("/console-dossier.html")) return "#console-dossier";
    return "";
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
  let rig;
  function aim(machine, now) {
    if(machine.inert)return;
    if(!rig||rig.machine!==machine){
      const board=screen.querySelector('.sector-board'), head=screen.querySelector('.servo'), beam=screen.querySelector('.light-cone');
      rig={machine,board,head,beam,ctx:beam.getContext('2d')};
    }
    const {board,head,beam,ctx:g}=rig;
    if(!g)return;
    const phase=(now-start)*Math.PI/5000;
    const u=(1-Math.cos(phase*2))*.5;
    const x=26.56+.14*u, y=8.82+.62*u;
    const axis=Math.atan2(10.065-y,49.1-x);
    const s=18.2/330;
    head.style.transform='translate('+(x-189*s)+'cqw,'+(y-149*s)+'cqw) rotate('+(axis-0.433)+'rad)';
    const w=machine.getBoundingClientRect().width/100;
    const mat=new DOMMatrixReadOnly(getComputedStyle(board).transform);
    function point(a,b){
      const p=mat.transformPoint({x:(a-.5)*33.4*w,y:(b-.5)*22.85*w});
      return [49.1+p.x/p.w/w,10.065+p.y/p.w/w];
    }
    // The footprint lies just inside the visible plane. Intersect its centreline
    // with the ray from the moving lens to the centre of the projected chart.
    const A=point(.086,0),B=point(.086,1),dx=B[0]-A[0],dy=B[1]-A[1];
    const slope=Math.tan(axis),t=((A[0]-x)*slope+y-A[1])/(dy-dx*slope);
    const X=A[0]+dx*t,Y=A[1]+dy*t;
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
    const d=Math.hypot(X-x,Y-y);
    g.setTransform(40,0,0,40,-1000,0);g.clearRect(25,0,16,18);
    g.translate(x,y);g.rotate(axis);g.scale(d/380,d/380);
    g.globalAlpha=.70+.28*drive+.02*Math.cos(2*phase);
    g.drawImage(rig.sheet,-48,-224);
    const clock=(now-start)%12000;
    const first=clock>=2250&&clock<2670,second=clock>=8370&&clock<8710;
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
    const progress=first?(clock-2250)/420:(clock-8370)/340;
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
  function instrument(c, ready, status) {
    const crop = (name,x,y,w,h,content="") =>
      `<div class="slice ${name}" style="--x:${x};--y:${y};--w:${w};--h:${h}">${content}</div>`;

    return `
      ${crop("main-glass",595,145,618,535,`
        <header><strong>КАДАТ</strong><span>Личное дело</span><b>${esc(status)}</b></header>
        <div class="signal"><span>Профиль</span><span>${esc(c.race.name)}</span></div>
        <div class="identity"><strong title="${esc(c.name)}">${esc(c.name)}</strong><span>${esc(c.specialty.name)}</span></div>`)}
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
  const returnKey = document.createElement("button");
  returnKey.type = "button";
  returnKey.textContent = "К пульту";
  returnKey.className = "secondary";
  returnKey.addEventListener("click", () => { location.hash = "console"; });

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
      <main class="bridge"><div class="holo-sector" aria-hidden="true"><div class="sector-board"><svg class="chart" viewBox="16 18 760 520">
<defs><radialGradient id="star"><stop stop-color="#fffed3"/><stop offset=".29" stop-color="#d2ff95"/><stop offset=".34" stop-color="#c3ff4f" stop-opacity=".38"/><stop offset="1" stop-color="#a9fa45" stop-opacity="0"/></radialGradient>
<clipPath id="rest"><path id="remain" clip-rule="evenodd"/></clipPath>
<clipPath id="cut0"><path id="row0"/></clipPath><clipPath id="cut1"><path id="row1"/></clipPath><clipPath id="cut2"><path id="row2"/></clipPath>
<g id="field"><image href="sector-map.webp" x="16" y="18" width="760" height="520" preserveAspectRatio="none"/>
<g id="points" fill="url(#star)"><circle cx="30" cy="39" r="7"/><circle cx="125" cy="125" r="6"/><circle cx="246" cy="85" r="7"/><circle cx="349" cy="84" r="6"/><circle cx="297" cy="100" r="6"/><circle cx="336" cy="133" r="14"/><circle cx="291" cy="142" r="8"/><circle cx="371" cy="145" r="8"/><circle cx="394" cy="154" r="7"/><circle cx="260" cy="169" r="5"/><circle cx="302" cy="181" r="7"/><circle cx="336" cy="174" r="14"/><circle cx="355" cy="188" r="8"/><circle cx="248" cy="201" r="5"/><circle cx="338" cy="213" r="7"/><circle cx="400" cy="207" r="5"/><circle cx="298" cy="224" r="7"/><circle cx="371" cy="232" r="8"/><circle cx="343" cy="241" r="8"/><circle cx="432" cy="235" r="5"/><circle cx="206" cy="249" r="7"/><circle cx="252" cy="248" r="5"/><circle cx="348" cy="262" r="5"/><circle cx="277" cy="272" r="6"/><circle cx="216" cy="279" r="5"/><circle cx="261" cy="281" r="6"/><circle cx="432" cy="269" r="5"/><circle cx="398" cy="284" r="14"/><circle cx="323" cy="290" r="8"/><circle cx="346" cy="301" r="7"/><circle cx="247" cy="307" r="8"/><circle cx="203" cy="314" r="8"/><circle cx="283" cy="317" r="8"/><circle cx="228" cy="329" r="5"/><circle cx="317" cy="330" r="6"/><circle cx="356" cy="341" r="5"/><circle cx="280" cy="354" r="5"/><circle cx="308" cy="366" r="5"/><circle cx="173" cy="371" r="6"/><circle cx="216" cy="379" r="5"/><circle cx="386" cy="376" r="7"/><circle cx="332" cy="394" r="5"/><circle cx="387" cy="401" r="8"/><circle cx="379" cy="410" r="8"/><circle cx="166" cy="403" r="7"/><circle cx="215" cy="427" r="8"/><circle cx="252" cy="433" r="5"/><circle cx="307" cy="434" r="8"/><circle cx="339" cy="449" r="8"/><circle cx="363" cy="455" r="8"/><circle cx="631" cy="173" r="8"/><circle cx="758" cy="65" r="7"/><circle cx="575" cy="444" r="8"/><circle cx="655" cy="471" r="8"/><circle cx="535" cy="516" r="8"/><circle cx="495" cy="386" r="8"/></g>
</g></defs><use id="stable" href="#field"/>
<g id="slips" display="none"><g clip-path="url(#cut0)"><use href="#field"/><use href="#field" style="mix-blend-mode:screen"/><g><path fill="black" opacity=".8"/><path stroke="#baff71" stroke-width="2.5" opacity=".75"/></g></g><g clip-path="url(#cut1)"><use href="#field"/><use href="#field" style="mix-blend-mode:screen"/><g><path fill="black" opacity=".8"/><path stroke="#baff71" stroke-width="2.5" opacity=".75"/></g></g><g clip-path="url(#cut2)"><use href="#field"/><use href="#field" style="mix-blend-mode:screen"/><g><path fill="black" opacity=".8"/><path stroke="#baff71" stroke-width="2.5" opacity=".75"/></g></g></g>
<g transform="scale(1 1.4)"><text x="316" y="85">Альфа-скопление</text><text x="349" y="128">КАДАТ-ПРАЙМ</text><text x="411" y="205">КАДАТ-АСТРА</text><text x="531" y="244">Бедственная</text><text x="531" y="267">туманность</text></g></svg></div>
<img class="caption-map" src="sector.webp" alt=""><canvas aria-hidden="true" width="640" height="720" class="light-cone"></canvas><img class="servo" src="servo.webp" alt=""></div>
        <section class="machine">
          ${lit ? instrument(c, ready, status) : `
          <header><strong>КАДАТ</strong><span>Личное дело</span><b>${esc(status)}</b></header>
          <aside class="left wing">
            <div class="screws"></div><div class="vents"></div>
            <div class="tube identification">
              <div class="mini">${icon("character")}<span>${esc(c.race.name)}</span></div>
              <strong>${esc(c.specialty.name)}</strong>
              <span>${esc(c.world.name)}</span>
            </div>
            <div class="plate"><span>Этапы</span><b>${ready} / 4</b>${segments(ready, 4, "Этапы")}</div>
            <div class="red">
              <div class="screws"></div>
              <div class="tube counters">
                <div>Навыки<b>${number(c.skills.size)}</b></div>
                <div>Таланты<b>${number(c.talents.length)}</b></div>
              </div><div class="vents"></div>
            </div>
          </aside>
          <section class="chassis">
            <div class="screws"></div>
            <div class="recess">
              <div class="crt">
                <div class="signal"><span>Профиль</span><span>${esc(c.race.name)}</span></div>
                <div class="target">${portrait}</div>
                <div class="identity"><strong>${esc(c.name)}</strong><span>${esc(c.specialty.name)}</span></div>
              </div>
            </div>
            <div class="trim"><i></i><div class="vents"></div><i></i></div>
          </section>
          <aside class="right wing">
            <div class="screws"></div>
            <div class="tube gauges"><h2>Параметры</h2>${readings(c,true)}</div>
            <div class="plate wounds"><span>Раны</span><b>${number(c.wounds)}</b></div>
            <div class="tube budget"><span>Осталось ОО</span><strong>${number(c.availableXp)}</strong></div>
            <div class="vents"></div>
          </aside>
          `}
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
wide.addEventListener('change',layoutCatalog);
function updateTerminals(){
 layoutCatalog();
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

 const desktop = matchMedia("(min-width: 1100px) and (pointer: fine)");
  // The explicit console pages keep the HUD even on a coarse pointer.
  const useConsole = () => Boolean(editors) || desktop.matches;
  const page = document.querySelector("#main-content");
  const feedback = document.querySelector("#system-feedback");
  const home = document.createComment("Generator home");
  page.before(home);
  const frameStyle = document.createElement("link");
  frameStyle.rel = "stylesheet";
  frameStyle.href = "styles/bridge-editor.css?v=2";
  function syncMode() {
    markView(window.KadatModes.current());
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
    const width = entry.contentRect.width;
    if (width) page.style.zoom = String(Math.min(1, width / 1130));
  });
  function mountEditor() {
    if (!frameStyle.isConnected) document.head.append(frameStyle);
    returnKey.remove();
    const hud = screen.querySelector(".hud");
    hud.classList.add("editing");
    hud.querySelector(".workspace").innerHTML = '<div class="editor-scroll"><slot></slot></div>';
    hud.querySelector("footer").innerHTML =
      '<button data-command="back">' + icon("back") + 'К пульту</button>' +
      '<button data-command="files">' + icon("files") + 'Черновики</button>';
    host.dataset.bridgeHost = "";
    host.append(page, feedback);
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
    home.after(page, feedback);
    delete host.dataset.bridgeHost;
    render();
  }
  function route() {
    const view = consoleRoute();
    const editor = (dialog.open || editors) && useConsole() && /^#editor-([a-z-]+)(?:-([0-4]))?$/.exec(view);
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
      if (!useConsole()) document.querySelector(".header-vtt").before(returnKey);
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
    if (useConsole() && !routed && !files) {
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
    if (useConsole()) {
      if (page.parentNode !== host) mountEditor();
      if (!files) document.querySelector(".backup-menu").open = false;
      window.KadatModes.open(mode);
      syncMode();
    } else {
      dialog.close();
      const editorPath = location.pathname;
      history.replaceState(history.state, "", editorPath + location.search);
      window.KadatModes.open(mode);
    }
    if (files) {
      const menu = document.querySelector(".backup-menu");
      menu.open = true;
      menu.querySelector(useConsole() ? "#backup-export" : "summary").focus();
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
    } else if (command === "files" && useConsole()) {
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
    else if (!useConsole()) edit(window.KadatModes.current());
  });
  window.addEventListener("hashchange", route);
  route();
})();

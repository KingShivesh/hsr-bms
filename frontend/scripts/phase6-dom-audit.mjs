// Read-only CUA measurements; gradients are reported, never guessed as pixel-verified.
export function navigationReadiness() {
  const shown = e => { const r=e.getBoundingClientRect(),s=getComputedStyle(e); return r.width>0&&r.height>0&&s.visibility==='visible'&&s.display!=='none'&&!e.closest('[inert],[aria-hidden="true"]'); };
  return {
    loading:[...document.querySelectorAll('.page-skeleton,.ui-skeleton-stack,.ui-skeleton-grid,.lf-skeleton')].filter(shown).map(e=>e.getAttribute('aria-label')||e.className),
    opacity:Number(getComputedStyle(document.querySelector('.route-page')||document.body).opacity),
    headings:[...document.querySelectorAll('h1,h2,h3')].filter(shown).map(e=>e.textContent.trim()),
  };
}

export function auditNavigationDom() {
  const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility==='visible'&&s.display!=='none'&&!e.closest('[inert],[aria-hidden="true"]');};
  const inViewport=e=>{const r=e.getBoundingClientRect();return visible(e)&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight;};
  const modal=[...document.querySelectorAll('[role="dialog"]')].filter(visible).at(-1);
  const root=modal||document.body;
  const parse=value=>{
    if(value==='transparent')return[0,0,0,0];
    let m=value.match(/^rgba?\(([^)]+)\)$/);
    if(m){const a=m[1].split(/[,/\s]+/).filter(Boolean).map(Number);return[a[0],a[1],a[2],a[3]??1];}
    m=value.match(/^color\(srgb\s+([^)]+)\)$/);
    if(m){const a=m[1].split(/[/\s]+/).filter(Boolean).map(Number);return[a[0]*255,a[1]*255,a[2]*255,a[3]??1];}
    return null;
  };
  const blend=(f,b)=>[0,1,2].map(i=>f[i]*f[3]+b[i]*(1-f[3])).concat(1);
  const luminance=c=>c.slice(0,3).map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[0.2126,0.7152,0.0722][i],0);
  const violations=[],unsupported=[],gradients=[];
  let samples=0,minContrast=Infinity;
  for(const e of root.querySelectorAll('*')){
    if(!visible(e)||['SCRIPT','STYLE','OPTION'].includes(e.tagName))continue;
    const rect=e.getBoundingClientRect();
    if(modal&&!inViewport(e))continue;
    let text=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join(' ').trim();
    let style=getComputedStyle(e);
    if(e.matches('input:not([type=password]):not([type=checkbox]):not([type=radio]):not([type=hidden]),textarea,select')){
      text=e.tagName==='SELECT'?e.selectedOptions[0]?.textContent:e.value;
      if(!text&&e.placeholder){text=e.placeholder;style=getComputedStyle(e,'::placeholder');}
    }
    if(!text)continue;
    let chain=[],opacity=1,clipped=false;
    for(let n=e;n;n=n.parentElement){
      chain.unshift(n);const s=getComputedStyle(n);opacity*=Number(s.opacity);
      if(s.display==='none'||s.visibility!=='visible'||n.inert||n.getAttribute('aria-hidden')==='true')clipped=true;
      if(n!==e&&['hidden','clip','auto','scroll'].includes(s.overflowY)){const r=n.getBoundingClientRect();if(rect.bottom<=r.top||rect.top>=r.bottom)clipped=true;}
    }
    if(clipped||opacity<0.01)continue;
    let background=document.body.classList.contains('dark')?[11,11,15,1]:[250,250,250,1];
    let gradient=false,unparsed=false;
    for(const n of chain){const s=getComputedStyle(n),b=parse(s.backgroundColor);if(!b){unparsed=true;break;}background=blend(b,background);if(s.backgroundImage!=='none')gradient=true;}
    const s=getComputedStyle(e),paint=e.namespaceURI==='http://www.w3.org/2000/svg'&&e.matches('text,tspan')?s.fill:style.webkitTextFillColor||style.color;
    const foreground=parse(paint);
    if(unparsed||!foreground){unsupported.push({text:text.slice(0,80),paint});continue;}
    if(gradient){gradients.push(text.slice(0,80));continue;}
    foreground[3]*=opacity*(e.matches('input,textarea')&&!e.value?Number(style.opacity):1);
    const a=luminance(blend(foreground,background)),b=luminance(background),ratio=(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
    samples++;minContrast=Math.min(minContrast,ratio);
    if(ratio+0.005<4.5)violations.push({text:text.slice(0,90),selector:e.tagName.toLowerCase()+'.'+[...e.classList].slice(0,3).join('.'),ratio:+ratio.toFixed(2),color:paint,fontSize:style.fontSize});
  }
  const controls=[...root.querySelectorAll('button,input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea,label.ui-checkbox')].filter(inViewport).map(e=>{const r=e.getBoundingClientRect();return{label:e.getAttribute('aria-label')||e.textContent.trim().replace(/\s+/g,' ').slice(0,70)||e.type,width:r.width,height:r.height,disabled:e.disabled||e.getAttribute('aria-disabled')==='true'};});
  return {
    path:location.pathname+location.search+location.hash,width:innerWidth,height:innerHeight,theme:document.body.classList.contains('dark')?'dark':'light',
    overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),
    headings:[...root.querySelectorAll('h1,h2,h3')].filter(visible).map(e=>e.textContent.trim()),
    badText:(root.innerText.match(/\b(?:undefined|NaN|Lorem ipsum|TODO)\b/g)||[]),
    controls,smallControls:controls.filter(c=>!c.disabled&&(c.width<43.9||c.height<43.9)).map(c=>({...c})),
    images:[...root.querySelectorAll('img')].filter(inViewport).map(e=>({alt:e.alt,loaded:e.complete&&e.naturalWidth>0})),
    contrast:{method:'Computed sRGB/opacity, 4.5:1 including large/disabled text; no pixel/gradient sampling',samples,minRatio:Number.isFinite(minContrast)?+minContrast.toFixed(2):null,violations,unsupported,gradients},
    font:getComputedStyle(root).fontFamily,
  };
}

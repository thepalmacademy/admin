(function(){
'use strict';
const T=window.TPA,$=T.$,SCHOOL='THE PALM ACADEMY';
const DEFAULT_PHOTO='data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 35 45"><rect width="35" height="45" fill="#e3f4e8"/><path d="M17 44V22" stroke="#7a5230" stroke-width="2.2"/><g fill="#1c8a55"><path d="M17 22C10 16 6 17 3 21c5-2 9 0 14 1z"/><path d="M17 22C24 16 28 17 32 21c-5-2-9 0-15 1z"/><path d="M17 22C14 13 17 9 20 7c-1 5-1 9-3 15z"/><path d="M17 22C21 14 18 10 14 8c2 5 2 9 3 14z"/></g></svg>');
const st=document.createElement('style');
st.textContent=`#cardSheet{display:none}.cardpair{display:block;white-space:nowrap;margin:0 0 2mm}
.idc{width:85.6mm;height:54mm;border-radius:3.2mm;overflow:hidden;position:relative;background:#fff;border:.25mm solid #9fb3a8;font-family:Arial,sans-serif;color:#12261c;display:inline-block;vertical-align:top;margin:0 2mm 3mm 0;text-align:left;white-space:normal;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.idc *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.idh{position:absolute;left:0;top:0;right:0;height:15mm;background:#14452f;display:flex;align-items:center;gap:2.5mm;padding:0 3.5mm;border-bottom:.8mm solid #c9a227}.idh.sm{height:7mm;border-bottom-width:.6mm}
.lg{width:14mm;height:10.5mm;object-fit:contain;flex:none;background:#fff;border-radius:1.6mm;padding:.4mm}
.ids{color:#fff;font-size:3.5mm;font-weight:700;letter-spacing:.2mm;line-height:1.1}.idk{color:#e8c85a;font-size:2.2mm;font-weight:700;letter-spacing:.35mm;margin-top:.8mm}
.idp{position:absolute;left:4mm;top:18mm;width:21mm;height:27mm;border:.3mm solid #14452f;overflow:hidden;background:#f4f7f5}.idp img{width:100%;height:100%;object-fit:cover;display:block}
.idi{position:absolute;left:28mm;top:18.5mm;right:3.5mm}.idn{font-size:3.7mm;font-weight:800;text-transform:uppercase;line-height:1.15;color:#14452f;word-break:break-word}
.idr{font-size:2.9mm;font-weight:700;margin-top:1.2mm}.idd{font-size:2.6mm;color:#4b5d54;margin-top:.6mm}
.idno{display:inline-block;margin-top:2mm;padding:.7mm 2mm;border:.3mm solid #14452f;border-radius:1mm;font-size:3mm;font-weight:800;color:#14452f}
.idf{position:absolute;left:0;right:0;bottom:0;height:6.5mm;background:#14452f;color:#fff;font-size:2.1mm;letter-spacing:.2mm;display:flex;align-items:center;justify-content:center;text-align:center;padding:0 2mm}
.idq{position:absolute;left:4mm;top:10mm;width:32mm;height:32mm;padding:1.5mm;border:.3mm solid #cdd9d2;background:#fff}.idq canvas,.idq img{width:100%!important;height:100%!important;display:block}
.idt2{position:absolute;left:39mm;top:10mm;right:3.5mm}.idt2 h4{margin:0;font-size:3.1mm;color:#14452f;letter-spacing:.2mm}.idt2 p{margin:1.2mm 0 0;font-size:2.4mm;line-height:1.35;color:#33443b}.idt2 p.office{font-size:2.15mm;font-weight:700;color:#14452f;margin-top:.8mm}
.idsig{position:absolute;left:39mm;right:3.5mm;bottom:9mm;border-top:.25mm solid #333;font-size:2mm;padding-top:.6mm;color:#333}
@page cards{size:A4 portrait;margin:8mm}@media print{body.pcards header,body.pcards main{display:none!important}body.pcards #cardSheet{display:block;page:cards}}`;
document.head.appendChild(st);
const sheet=document.createElement('div');sheet.id='cardSheet';document.body.appendChild(sheet);

function mk(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
const issued=()=>new Date().toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'Africa/Dar_es_Salaam'});
function side(e,front){
  const c=mk('div','idc');
  if(front){
    const h=mk('div','idh'),lg=mk('img','lg');lg.src='logo.png';lg.alt='';h.appendChild(lg);
    const t=mk('div');t.appendChild(mk('div','ids',SCHOOL));t.appendChild(mk('div','idk','STAFF IDENTITY CARD'));h.appendChild(t);c.appendChild(h);
    const pf=mk('div','idp'),pi=mk('img');pi.alt='';pi.src=e.photo||DEFAULT_PHOTO;pf.appendChild(pi);c.appendChild(pf);
    const i=mk('div','idi');i.appendChild(mk('div','idn',e.name));i.appendChild(mk('div','idr',e.position||''));
    if(e.department)i.appendChild(mk('div','idd',e.department));
    i.appendChild(mk('div','idno','ID No. '+(e.empNo||'-')));c.appendChild(i);
    c.appendChild(mk('div','idf','VALID WHILE EMPLOYED AT '+SCHOOL));
  }else{
    const h=mk('div','idh sm');h.appendChild(mk('div','ids',SCHOOL));c.appendChild(h);
    const q=mk('div','idq');
    if(window.QRCode){try{new QRCode(q,{text:String(e.token),width:256,height:256,correctLevel:QRCode.CorrectLevel.M});}catch(x){q.appendChild(mk('span',null,'QR error'));}}
    else q.appendChild(mk('span',null,'QR library not loaded'));
    c.appendChild(q);
    const t=mk('div','idt2');t.appendChild(mk('h4',null,'SCAN TO RECORD ATTENDANCE'));
    t.appendChild(mk('p',null,'This card is the property of '+SCHOOL+'. If found, please return it to the school office.'));
    t.appendChild(mk('p','office','School office: 0777250676 / 0705992400'));
    c.appendChild(t);c.appendChild(mk('div','idsig','Authorised signature'));c.appendChild(mk('div','idf',e.id+'   |   Issued '+issued()));
  }
  return c;
}
function pair(e){const w=mk('div','cardpair');w.appendChild(side(e,true));w.appendChild(side(e,false));return w;}

const PH={};
async function withPhotos(list){
  const need=list.filter(e=>e.hasPhoto&&!(e.id in PH)).map(e=>e.id);
  for(let i=0;i<need.length;i+=15){const ch=need.slice(i,i+15),m=await T.api('photos',{ids:ch})||{};ch.forEach(id=>{PH[id]=m[id]||'';});}
  list.forEach(e=>{e.photo=e.hasPhoto?(PH[e.id]||''):'';});
}
/* shrinks a photo to passport shape (35:45) and a small JPEG */
T.compress=function(file){
  return new Promise((ok,no)=>{
    if(!file||!/^image\//.test(file.type))return no(new Error('Please choose an image file.'));
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      URL.revokeObjectURL(url);
      try{
        const ratio=35/45;let sw=img.naturalWidth,sh=img.naturalHeight,sx=0,sy=0;
        if(sw/sh>ratio){const w=sh*ratio;sx=(sw-w)/2;sw=w;}else{const h=sw/ratio;sy=(sh-h)*0.25;sh=h;}
        let W=240,H=312;
        for(let k=0;k<3;k++){
          const c=document.createElement('canvas');c.width=W;c.height=H;
          const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,W,H);x.drawImage(img,sx,sy,sw,sh,0,0,W,H);
          for(let q=0.88;q>=0.44;q-=0.08){const u=c.toDataURL('image/jpeg',q);if(u.length<=42000)return ok(u);}
          W=Math.round(W*0.8);H=Math.round(H*0.8);
        }
        no(new Error('This photo is too detailed. Please try another one.'));
      }catch(e){no(e);}
    };
    img.onerror=()=>{URL.revokeObjectURL(url);no(new Error('Could not read this image.'));};
    img.src=url;
  });
};
function pick(cb){const f=document.createElement('input');f.type='file';f.accept='image/*';f.onchange=()=>{if(f.files&&f.files[0])cb(f.files[0]);};f.click();}

const sec=document.createElement('section');
sec.innerHTML=`<h3>Employee ID cards</h3>
<p class="hint">Credit-card size (85.6 x 54 mm): front with name and photo, back with the QR code. Tick the staff and press PRINT. In the print window choose <b>Scale 100%</b> and turn on <b>Background graphics</b>. Use thick paper or PVC card stock.</p>
<div class="bar"><input id="cQ" placeholder="Search name or number"><button id="cAll" class="s">Select all</button><button id="cNone" class="s">Clear</button><button id="cPrint">PRINT SELECTED CARDS</button></div>
<h3>Card preview</h3><div id="cPrev" class="wrap"><p class="hint">Press Preview next to a name.</p></div>
<h3 style="margin-top:18px">Staff list</h3>
<div class="wrap"><table><thead><tr><th></th><th>Emp No.</th><th>Name</th><th>Position</th><th>Department</th><th>Photo</th><th></th></tr></thead><tbody id="cBody"></tbody></table></div>`;
let EMP=[],SEL={};
async function load(){try{EMP=await T.loadEmps();draw();}catch(e){T.fail(e);}}
async function preview(e){try{await withPhotos([e]);const p=$('cPrev');p.replaceChildren(pair(e));}catch(x){T.fail(x);}}
function draw(){
  const q=$('cQ').value.toLowerCase(),b=$('cBody');b.replaceChildren();
  EMP.filter(e=>e.status==='Active'&&(!q||(e.name+' '+e.empNo).toLowerCase().indexOf(q)>-1)).forEach(e=>{
    const tr=document.createElement('tr'),t0=document.createElement('td'),cb=document.createElement('input');
    cb.type='checkbox';cb.checked=!!SEL[e.id];cb.onchange=()=>{if(cb.checked)SEL[e.id]=true;else delete SEL[e.id];};t0.appendChild(cb);tr.appendChild(t0);
    [e.empNo||'-',e.name,e.position,e.department].forEach(v=>{const td=document.createElement('td');td.textContent=v||'';tr.appendChild(td);});
    const tp=document.createElement('td');tp.appendChild(document.createTextNode(e.hasPhoto?'Yes ':'Default '));
    tp.appendChild(T.btn(e.hasPhoto?'Change':'Add photo','s',()=>pick(async f=>{
      try{const u=await T.compress(f);await T.api('setphoto',{id:e.id,photo:u});PH[e.id]=u;e.hasPhoto=true;T.msg('Photo saved for '+e.name+'.');draw();preview(e);}catch(x){T.fail(x);}
    })));
    if(e.hasPhoto)tp.appendChild(T.btn('Remove','d',async()=>{
      if(!confirm('Remove the photo of '+e.name+'?'))return;
      try{await T.api('removephoto',{id:e.id});PH[e.id]='';e.hasPhoto=false;T.msg('Photo removed.');draw();preview(e);}catch(x){T.fail(x);}
    }));
    tr.appendChild(tp);
    const t5=document.createElement('td');t5.appendChild(T.btn('Preview','s',()=>preview(e)));tr.appendChild(t5);b.appendChild(tr);
  });
  if(!b.children.length)T.fill('cBody',[]);
}
async function printCards(list){
  await withPhotos(list);sheet.replaceChildren();list.forEach(e=>sheet.appendChild(pair(e)));
  document.body.classList.add('pcards');
  const done=()=>{document.body.classList.remove('pcards');sheet.replaceChildren();window.removeEventListener('afterprint',done);};
  window.addEventListener('afterprint',done);setTimeout(()=>window.print(),600);
}
T.addTab('cards','ID Cards',sec,load);
$('cQ').oninput=draw;
$('cAll').onclick=()=>{EMP.filter(e=>e.status==='Active').forEach(e=>{SEL[e.id]=true;});draw();};
$('cNone').onclick=()=>{SEL={};draw();};
$('cPrint').onclick=()=>{
  const list=EMP.filter(e=>e.status==='Active'&&SEL[e.id]);
  if(!list.length){T.msg('Tick at least one employee first.',true);return;}
  T.msg('');printCards(list).catch(T.fail);
};
})();

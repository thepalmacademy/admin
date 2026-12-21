(function(){
'use strict';
const API='https://palm-attendance-api.thepalmacademy.workers.dev';
const $=id=>document.getElementById(id);
let S=sessionStorage.getItem('tpa_admin')||'',EMP=[],LOG=[],DAY=[],MON=[];
const TABS=[['emp','Employees'],['log','Attendance log'],['day','Daily report'],['mon','Monthly report'],['hol','Holidays']];
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Dar_es_Salaam'});

async function api(op,p){
  let d;
  try{const r=await fetch(API,{method:'POST',body:JSON.stringify({dash:Object.assign({op:op,token:S},p||{})})});d=await r.json();}
  catch(e){throw new Error('No connection to the server.');}
  if(!d.ok)throw new Error(d.error);
  return d.result;
}
function msg(t,err){const m=$('msg');m.textContent=t||'';m.style.display=t?'block':'none';m.style.background=err?'#ffe8e8':'#e2f5e9';m.style.color=err?'#8a2020':'#16452d';}
function fail(e){const t=e&&e.message||String(e);msg(t,true);window.scrollTo(0,0);if(/session|expired/i.test(t))logout(true);}
function fill(id,rows,statusCol){
  const b=$(id);b.replaceChildren();
  rows.forEach(r=>{const tr=document.createElement('tr');r.forEach((v,i)=>{const td=document.createElement('td');td.textContent=v==null?'':v;if(statusCol===i&&v)td.className='st-'+v;tr.appendChild(td);});b.appendChild(tr);});
  if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=12;td.textContent='No records.';tr.appendChild(td);b.appendChild(tr);}
}
function csv(name,head,rows){
  const q=s=>'"'+String(s==null?'':s).replace(/"/g,'""')+'"';
  const t=[head.map(q).join(',')].concat(rows.map(r=>r.map(q).join(','))).join('\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([t],{type:'text/csv'}));a.download=name;a.click();
}
function btn(text,cls,fn){const b=document.createElement('button');b.textContent=text;b.className=cls+' sm';b.style.marginRight='6px';b.onclick=fn;return b;}

/* tabs */
const LOADERS={emp:loadEmp,log:loadLog,hol:loadHol};
function addBtn(k,l){const b=document.createElement('button');b.id='t_'+k;b.textContent=l;b.onclick=()=>show(k);$('tabs').appendChild(b);}
TABS.forEach(t=>addBtn(t[0],t[1]));
window.TPA={api:api,$:$,msg:msg,fail:fail,fill:fill,csv:csv,btn:btn,today:today,
  loadEmps:async()=>{EMP=await api('employees');return EMP;},
  addTab:(k,l,sec,loader)=>{sec.id='p_'+k;sec.hidden=true;$('app').appendChild(sec);TABS.push([k,l]);addBtn(k,l);LOADERS[k]=loader;}};
function show(p){
  TABS.forEach(t=>{$('p_'+t[0]).hidden=t[0]!==p;$('t_'+t[0]).className=t[0]===p?'on':'';});
  if(LOADERS[p])LOADERS[p]();
}
function enter(school){$('school').textContent=school||'THE PALM ACADEMY';$('login').hidden=true;$('app').hidden=false;msg('');show('emp');}
function logout(silent){S='';sessionStorage.removeItem('tpa_admin');$('app').hidden=true;$('login').hidden=false;$('pw').value='';if(silent!==true)msg('');}

/* login */
$('go').onclick=async()=>{
  $('go').disabled=true;
  try{const r=await api('login',{username:$('un').value,password:$('pw').value});S=r.token;sessionStorage.setItem('tpa_admin',S);enter(r.school);}
  catch(e){fail(e);}finally{$('go').disabled=false;}
};
$('pw').onkeydown=e=>{if(e.key==='Enter')$('go').click();};
$('out').onclick=()=>logout();

/* employees */
async function loadEmp(){
  try{
    EMP=await api('employees');
    const b=$('empBody');b.replaceChildren();
    EMP.forEach(e=>{
      const tr=document.createElement('tr');
      [e.empNo||'-',e.id,e.name,e.position,e.department,e.phone,e.status].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.appendChild(td);});
      const td=document.createElement('td'),on=e.status==='Active';
      td.appendChild(btn(on?'Deactivate':'Activate','s',async()=>{
        if(on&&!confirm('Deactivate '+e.name+'?\nThey can no longer scan. Past records are kept.'))return;
        try{await api('setstatus',{id:e.id,status:on?'Inactive':'Active'});msg(e.name+(on?' deactivated.':' activated.'));loadEmp();}catch(x){fail(x);}
      }));
      td.appendChild(btn('Delete','d',async()=>{
        if(!confirm('Permanently delete '+e.name+'?\nOnly works if they have no attendance records.'))return;
        try{await api('delete',{id:e.id});msg(e.name+' deleted.');loadEmp();}catch(x){fail(x);}
      }));
      td.appendChild(btn('Delete with records','d',async()=>{
        if(!confirm('PERMANENTLY delete '+e.name+' AND all their scans, reports and excused days?\nThis cannot be undone.'))return;
        const t=prompt('To confirm, type the full name exactly:\n'+e.name);if(t===null)return;
        try{const r=await api('deleteall',{id:e.id,confirmName:t});msg(r.fullName+' deleted with all records.\nRemoved: '+r.scans+' scans, '+r.reports+' report rows, '+r.leaves+' excused days.');loadEmp();}catch(x){fail(x);}
      }));
      tr.appendChild(td);if(!on)tr.style.opacity='.55';b.appendChild(tr);
    });
    if(!EMP.length)fill('empBody',[]);
  }catch(e){fail(e);}
}
$('add').onclick=async()=>{
  $('add').disabled=true;
  try{
    const pf=$('ePhoto').files&&$('ePhoto').files[0],photo=pf?await TPA.compress(pf):'';
    const r=await api('register',{data:{fullName:$('eName').value,position:$('ePos').value,department:$('eDep').value,phone:$('ePhone').value,photo:photo}});
    ['eName','ePos','eDep','ePhone','ePhoto'].forEach(i=>{$(i).value='';});
    msg('Employee added: '+r.fullName+'. Employee number: '+r.employeeNo);loadEmp();
  }catch(e){fail(e);}finally{$('add').disabled=false;}
};

/* attendance log */
async function loadLog(){try{LOG=await api('attendance');drawLog();}catch(e){fail(e);}}
function drawLog(){const q=$('logQ').value.toLowerCase();fill('logBody',LOG.filter(r=>!q||(r[2]+' '+r[3]).toLowerCase().indexOf(q)>-1));}
$('logQ').oninput=drawLog;$('logRf').onclick=loadLog;
$('logCsv').onclick=()=>csv('attendance_log.csv',['Timestamp','Date','ID','Name','Action','Status','Device'],LOG);

/* daily report */
$('dDate').value=today();$('mMonth').value=today().slice(0,7);
const DAY_HEAD=['Date','ID','Name','Check in','Check out','Status','Min late','Hours','Early leave','No check-out','Leave type','Note'];
async function viewDay(){try{DAY=await api('dailyreport',{date:$('dDate').value});fill('dBody',DAY,5);}catch(e){fail(e);}}
$('dView').onclick=viewDay;
$('dProc').onclick=async()=>{
  $('dProc').disabled=true;
  try{const r=await api('processday',{date:$('dDate').value});
    msg('Processed '+r.processed+' employees for '+r.date+'.\nExcused: '+r.excused+'  |  Early leaves: '+r.earlyLeave+'  |  No check-out: '+r.noCheckout);await viewDay();}
  catch(e){fail(e);}finally{$('dProc').disabled=false;}
};
$('dCsv').onclick=()=>csv('daily_'+$('dDate').value+'.csv',DAY_HEAD,DAY);

/* monthly report */
const monRow=r=>[r.employeeId,r.fullName,r.schoolDays,r.present,r.late,r.absent,r.excused,r.earlyLeave,r.noCheckout,r.hoursWorked];
$('mView').onclick=async()=>{try{MON=await api('monthly',{month:$('mMonth').value});fill('mBody',MON.map(monRow));}catch(e){fail(e);}};
$('mCsv').onclick=()=>csv('monthly_'+$('mMonth').value+'.csv',['ID','Name','School days','Present','Late','Absent','Excused','Early leave','No check-out','Hours'],MON.map(monRow));

/* holidays */
async function loadHol(){
  try{
    const list=await api('holidays'),b=$('hBody');b.replaceChildren();
    list.forEach(h=>{
      const tr=document.createElement('tr');
      [h.date,h.weekday,h.reason].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.appendChild(td);});
      const td=document.createElement('td');
      td.appendChild(btn('Remove','d',async()=>{
        if(!confirm('Remove holiday '+h.date+' ('+h.reason+')?'))return;
        try{await api('removeholiday',{date:h.date});msg('Holiday removed. Process that day if you need a report for it.');loadHol();}catch(e){fail(e);}
      }));
      tr.appendChild(td);b.appendChild(tr);
    });
    if(!list.length)fill('hBody',[]);
  }catch(e){fail(e);}
}
$('hAdd').onclick=async()=>{
  $('hAdd').disabled=true;
  try{const r=await api('addholiday',{date:$('hDate').value,reason:$('hWhy').value});
    msg('Holiday added: '+r.date+' ('+r.reason+').'+(r.removedReportRows?'\nRemoved '+r.removedReportRows+' report rows for that date.':''));
    $('hDate').value='';$('hWhy').value='';loadHol();}
  catch(e){fail(e);}finally{$('hAdd').disabled=false;}
};

if(S){api('employees').then(()=>enter()).catch(()=>logout(true));}
})();

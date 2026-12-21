(function(){
'use strict';
const T=window.TPA,$=T.$,sec=document.createElement('section');
sec.innerHTML=`<h3>Corrections and excused absences</h3>
<p class="hint">Every change is saved permanently with your username and reason.</p>
<div class="card"><h3>Fix a record (add a missing scan)</h3>
<div class="bar"><label class="fl">Teacher<select id="cT"></select></label><label class="fl">Date<input id="cD" type="date"></label>
<label class="fl">Missing scan<select id="cA"><option value="CHECK_IN">Check in</option><option value="CHECK_OUT">Check out</option></select></label><label class="fl">Time<input id="cTm" type="time"></label></div>
<div class="bar"><label class="fl" style="flex:3">Reason (required)<input id="cR" placeholder="e.g. Phone battery died, confirmed by head teacher"></label><button id="cGo">SAVE CORRECTION</button></div></div>
<div class="card"><h3>Excuse a day (sick leave, permission...)</h3>
<div class="bar"><label class="fl">Teacher<select id="xT"></select></label><label class="fl">From date<input id="xD" type="date"></label>
<label class="fl">To date (optional)<input id="xD2" type="date"></label><label class="fl">Type<select id="xTy"></select></label></div>
<div class="bar"><label class="fl" style="flex:3">Note (required)<input id="xN" placeholder="e.g. Doctor's note received"></label><button id="xGo">EXCUSE</button></div></div>
<h3>Excused days</h3>
<div class="bar"><label class="fl" style="max-width:190px">Month<input id="xM" type="month"></label><button id="xView" class="s">VIEW</button></div>
<div class="wrap"><table><thead><tr><th>Date</th><th>Teacher</th><th>Type</th><th>Note</th><th>Added</th><th></th></tr></thead><tbody id="xBody"></tbody></table></div>
<h3 style="margin-top:18px">Change history</h3>
<div class="bar"><button id="hisRf" class="s">Refresh</button><button id="hisCsv">Export CSV</button></div>
<div class="wrap"><table><thead><tr><th>When</th><th>Date</th><th>Teacher</th><th>Type</th><th>What changed</th><th>Reason</th><th>By</th></tr></thead><tbody id="hisBody"></tbody></table></div>`;
let HIS=[];
async function load(){
  try{
    const [emps,types]=await Promise.all([T.loadEmps(),T.api('leavetypes')]);
    ['cT','xT'].forEach(id=>{
      const s=$(id),keep=s.value;s.replaceChildren(new Option('Choose a teacher...',''));
      emps.filter(e=>e.status==='Active').sort((a,b)=>a.name.localeCompare(b.name)).forEach(e=>s.appendChild(new Option(e.name+(e.empNo?' ('+e.empNo+')':''),e.id)));
      s.value=keep;
    });
    const ty=$('xTy');ty.replaceChildren();types.forEach(t=>ty.appendChild(new Option(t,t)));
    await Promise.all([leaves(),history()]);
  }catch(e){T.fail(e);}
}
async function leaves(){
  try{
    const list=await T.api('leaves',{month:$('xM').value}),b=$('xBody');b.replaceChildren();
    list.forEach(l=>{
      const tr=document.createElement('tr');
      [l.date,l.fullName,l.type,l.note,l.addedAt].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.appendChild(td);});
      const td=document.createElement('td');
      td.appendChild(T.btn('Remove','d',async()=>{
        if(!confirm('Remove excused day for '+l.fullName+' on '+l.date+'?'))return;
        try{await T.api('removeleave',{date:l.date,employeeId:l.employeeId});T.msg('Excused day removed.');await Promise.all([leaves(),history()]);}catch(e){T.fail(e);}
      }));
      tr.appendChild(td);b.appendChild(tr);
    });
    if(!list.length)T.fill('xBody',[]);
  }catch(e){T.fail(e);}
}
async function history(){
  try{HIS=(await T.api('corrections')).map(r=>[r.timestamp,r.date,r.fullName,r.type,r.detail,r.reason,r.changedBy]);T.fill('hisBody',HIS);}
  catch(e){T.fail(e);}
}
T.addTab('cor','Corrections',sec,load);
$('xM').value=T.today().slice(0,7);$('cD').value=T.today();$('xD').value=T.today();
$('xView').onclick=leaves;$('hisRf').onclick=history;
$('hisCsv').onclick=()=>T.csv('corrections_history.csv',['When','Date','Teacher','Type','What changed','Reason','By'],HIS);
$('cGo').onclick=async()=>{
  $('cGo').disabled=true;
  try{
    const r=await T.api('correct',{data:{employeeId:$('cT').value,date:$('cD').value,action:$('cA').value,time:$('cTm').value,reason:$('cR').value}});
    T.msg('Saved: '+r.fullName+', '+r.action.replace('_',' ').toLowerCase()+' at '+r.time+' on '+r.date+' ('+r.status.replace('_',' ').toLowerCase()+').');
    $('cR').value='';$('cTm').value='';history();
  }catch(e){T.fail(e);}finally{$('cGo').disabled=false;}
};
$('xGo').onclick=async()=>{
  $('xGo').disabled=true;
  try{
    const r=await T.api('addleave',{data:{employeeId:$('xT').value,date:$('xD').value,toDate:$('xD2').value,type:$('xTy').value,note:$('xN').value}});
    T.msg('Excused: '+r.fullName+', '+r.days+' school day(s), '+r.type+'.');
    $('xN').value='';$('xD2').value='';await Promise.all([leaves(),history()]);
  }catch(e){T.fail(e);}finally{$('xGo').disabled=false;}
};
})();

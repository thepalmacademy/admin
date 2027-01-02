(function(){
'use strict';
const T=window.TPA,$=T.$,host=document.getElementById('p_log');
if(!host)return;
const card=document.createElement('div');
card.className='card noprint';card.style.marginTop='18px';
card.innerHTML=`<h3>Delete check-in and check-out records</h3>
<p class="hint">Deletes only the scans (and the daily report rows built from them). Teachers, phone numbers, holidays and excused days are <b>not</b> touched. This cannot be undone: export a CSV first if you want a copy.</p>
<div class="bar"><label class="fl">Teacher<select id="xcT"><option value="">All teachers</option></select></label>
<label class="fl">From<input id="xcF" type="date"></label><label class="fl">To<input id="xcTo" type="date"></label>
<label class="fl" style="flex-direction:row;align-items:center;gap:6px;min-width:120px"><input id="xcAll" type="checkbox" style="width:auto"> All dates</label></div>
<div class="bar"><button id="xcCount" class="s">1. CHECK HOW MANY WILL BE DELETED</button></div>
<div id="xcInfo" class="hint"></div>
<div class="bar"><label class="fl">Type DELETE to confirm<input id="xcConf" autocomplete="off"></label><button id="xcGo" class="d">2. DELETE RECORDS</button></div>`;
host.appendChild(card);
function scope(){return{employeeId:$('xcT').value,from:$('xcF').value,to:$('xcTo').value,all:$('xcAll').checked};}
async function fillTeachers(){
  try{
    const emps=await T.loadEmps(),s=$('xcT'),keep=s.value;s.replaceChildren(new Option('All teachers',''));
    emps.slice().sort((a,b)=>a.name.localeCompare(b.name)).forEach(e=>s.appendChild(new Option(e.name+(e.status!=='Active'?' (inactive)':''),e.id)));
    s.value=keep;
  }catch(e){}
}
new MutationObserver(()=>{if(!host.hidden)fillTeachers();}).observe(host,{attributes:true,attributeFilter:['hidden']});
$('xcAll').onchange=()=>{$('xcF').disabled=$('xcTo').disabled=$('xcAll').checked;};
['xcT','xcF','xcTo','xcAll'].forEach(id=>$(id).addEventListener('change',()=>{$('xcInfo').textContent='';}));
$('xcCount').onclick=async()=>{
  try{const r=await T.api('countattendance',scope());$('xcInfo').textContent='This will delete '+r.scans+' scan record(s) and '+r.reports+' daily report row(s).';}
  catch(e){T.fail(e);}
};
$('xcGo').onclick=async()=>{
  if($('xcConf').value!=='DELETE'){T.msg('Type DELETE (capital letters) in the box to confirm.',true);return;}
  $('xcGo').disabled=true;
  try{
    const c=await T.api('countattendance',scope());
    if(!confirm('Delete '+c.scans+' scan record(s) and '+c.reports+' daily report row(s)?\nTeachers and their details will stay. This cannot be undone.'))return;
    const r=await T.api('clearattendance',Object.assign(scope(),{confirm:'DELETE'}));
    T.msg('Deleted '+r.scans+' scan record(s) and '+r.reports+' daily report row(s). Teachers were not changed.');
    $('xcConf').value='';$('xcInfo').textContent='';$('logRf').click();
  }catch(e){T.fail(e);}finally{$('xcGo').disabled=false;}
};
})();

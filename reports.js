(function(){
'use strict';
const T=window.TPA,$=T.$,sec=document.createElement('section');
sec.innerHTML=`<div class="noprint"><h3>Reports and printing</h3>
<p class="hint">Choose a period and, if you want, one teacher. Press VIEW, then PRINT (in the print window you can also choose "Save as PDF").</p>
<div class="bar"><label class="fl">Period<select id="rType"><option value="week">Weekly</option><option value="month" selected>Monthly</option><option value="year">Yearly</option><option value="custom">Custom dates</option></select></label>
<label class="fl" id="f_week">Any date in the week<input id="rWeek" type="date"></label><label class="fl" id="f_month">Month<input id="rMonth" type="month"></label>
<label class="fl" id="f_year">Year<input id="rYear" type="number" min="2020" max="2100"></label>
<label class="fl" id="f_from">From<input id="rFrom" type="date"></label><label class="fl" id="f_to">To<input id="rTo" type="date"></label>
<label class="fl">Teacher<select id="rEmp"><option value="">All teachers</option></select></label></div>
<div class="bar"><button id="rView">VIEW</button><button id="rPrint" class="s">PRINT / SAVE AS PDF</button><button id="rCsv" class="s">Export CSV</button></div></div>
<div id="rOut"></div>`;
const MN=['January','February','March','April','May','June','July','August','September','October','November','December'];
const pad=n=>('0'+n).slice(-2);
const addD=(s,n)=>{const p=s.split('-').map(Number),d=new Date(Date.UTC(p[0],p[1]-1,p[2]+n));return d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate());};
const dow=s=>{const p=s.split('-').map(Number);return new Date(Date.UTC(p[0],p[1]-1,p[2])).getUTCDay();};
const nice=s=>{const p=s.split('-').map(Number);return p[2]+' '+MN[p[1]-1].slice(0,3)+' '+p[0];};
const niceM=ym=>{const p=ym.split('-').map(Number);return MN[p[1]-1]+' '+p[0];};
let REP=null;
function fields(){const t=$('rType').value;['week','month','year'].forEach(k=>$('f_'+k).style.display=t===k?'':'none');$('f_from').style.display=$('f_to').style.display=t==='custom'?'':'none';}
function range(){
  const t=$('rType').value;
  if(t==='week'){const d=$('rWeek').value;if(!d)throw new Error('Choose a date.');const k=dow(d),mon=addD(d,k===0?-6:1-k);return{from:mon,to:addD(mon,6),label:'Weekly report',period:nice(mon)+' - '+nice(addD(mon,6))};}
  if(t==='month'){const m=$('rMonth').value;if(!m)throw new Error('Choose a month.');const p=m.split('-').map(Number);return{from:m+'-01',to:m+'-'+pad(new Date(Date.UTC(p[0],p[1],0)).getUTCDate()),label:'Monthly report',period:niceM(m)};}
  if(t==='year'){const y=$('rYear').value;if(!/^\d{4}$/.test(y))throw new Error('Enter a 4-digit year.');return{from:y+'-01-01',to:y+'-12-31',label:'Yearly report',period:'Year '+y};}
  const f=$('rFrom').value,e=$('rTo').value;if(!f||!e)throw new Error('Choose both dates.');return{from:f,to:e,label:'Report',period:nice(f)+' - '+nice(e)};
}
async function load(){
  try{
    const emps=await T.loadEmps(),s=$('rEmp'),keep=s.value;s.replaceChildren(new Option('All teachers',''));
    emps.slice().sort((a,b)=>a.name.localeCompare(b.name)).forEach(e=>s.appendChild(new Option(e.name+(e.status!=='Active'?' (inactive)':''),e.id)));s.value=keep;
  }catch(e){T.fail(e);}
}
function el(tag,txt,cls){const e=document.createElement(tag);if(txt!=null)e.textContent=txt;if(cls)e.className=cls;return e;}
function tbl(head,rows,sc){
  const w=el('div',null,'wrap'),t=document.createElement('table'),tr=document.createElement('tr'),th=document.createElement('thead');
  head.forEach(x=>tr.appendChild(el('th',x)));th.appendChild(tr);t.appendChild(th);
  const tb=document.createElement('tbody');
  rows.forEach(r=>{const x=document.createElement('tr');r.forEach((v,i)=>{const td=el('td',v==null?'':v);if(sc===i&&v)td.className='st-'+v;x.appendChild(td);});tb.appendChild(x);});
  if(!rows.length){const x=document.createElement('tr'),td=el('td','No records for this period.');td.colSpan=head.length;x.appendChild(td);tb.appendChild(x);}
  t.appendChild(tb);w.appendChild(t);return w;
}
const yn=v=>v==='YES'?'Yes':'';
function render(r,info){
  const o=$('rOut');o.replaceChildren();
  const ph=el('div',null,'onlyprint'),g=document.createElement('img');g.src='logo.png';g.style.cssText='height:62px;float:left;margin-right:14px';ph.appendChild(g);
  ph.appendChild(el('h2',$('school').textContent));
  ph.appendChild(el('h3',(r.employeeName?'Individual attendance record - '+r.employeeName:info.label)+' - '+info.period));
  ph.appendChild(el('div','Printed: '+r.generated+'   |   School days in period: '+r.schoolDays));o.appendChild(ph);
  o.appendChild(el('h3',(r.employeeName?r.employeeName+' - ':'')+info.label+' - '+info.period,'noprint'));
  if(r.processedDays<r.schoolDays)o.appendChild(el('div','Note: '+(r.schoolDays-r.processedDays)+' of '+r.schoolDays+' school days in this period have not been processed yet, so they are not counted. Use "Process day" in the Daily report tab if needed.','warn'));
  if(r.employeeName&&r.summary.length){
    const t=r.summary[0],box=el('div',null,'sum');
    [['School days',r.schoolDays],['Present',t.present],['Late',t.late],['Absent',t.absent],['Excused',t.excused],['Early leave',t.earlyLeave],['No check-out',t.noCheckout],['Hours',t.hoursWorked]].forEach(x=>{const d=el('div');d.appendChild(el('b',x[1]));d.appendChild(el('span',x[0]));box.appendChild(d);});
    o.appendChild(box);
    if(r.months.length>1){o.appendChild(el('h3','Month by month'));o.appendChild(tbl(['Month','School days','Present','Late','Absent','Excused','Early leave','No check-out','Hours'],r.months.map(m=>[niceM(m.month),m.schoolDays,m.present,m.late,m.absent,m.excused,m.earlyLeave,m.noCheckout,m.hoursWorked])));}
    o.appendChild(el('h3','Day by day'));
    o.appendChild(tbl(['Date','Day','Check in','Check out','Status','Min late','Hours','Early leave','No check-out','Leave type','Note'],r.days.map(d=>[d.date,d.weekday,d.checkIn,d.checkOut,d.status,d.minutesLate,d.hours,yn(d.earlyLeave),yn(d.noCheckout),d.leaveType,d.note]),4));
  }else o.appendChild(tbl(['#','Name','School days','Present','Late','Absent','Excused','Early leave','No check-out','Hours'],r.summary.map((s,i)=>[i+1,s.fullName,s.schoolDays,s.present,s.late,s.absent,s.excused,s.earlyLeave,s.noCheckout,s.hoursWorked])));
  const sg=el('div',null,'onlyprint');sg.style.cssText='display:none;gap:40px;margin-top:50px';
  ['Prepared by','Head teacher / Administrator','Date'].forEach(x=>{const d=el('div',x);d.style.cssText='flex:1;border-top:1px solid #000;padding-top:4px;font-size:12px';sg.appendChild(d);});
  sg.className='onlyprint sig';o.appendChild(sg);
}
async function view(){
  try{
    const info=range();$('rView').disabled=true;
    REP=await T.api('range',{from:info.from,to:info.to,employeeId:$('rEmp').value});
    REP.info=info;T.msg('');render(REP,info);return true;
  }catch(e){T.fail(e);return false;}finally{$('rView').disabled=false;}
}
T.addTab('rep','Reports / Print',sec,load);
const style=document.createElement('style');style.textContent='@media print{.sig{display:flex!important}}';document.head.appendChild(style);
$('rWeek').value=T.today();$('rMonth').value=T.today().slice(0,7);$('rYear').value=T.today().slice(0,4);$('rFrom').value=T.today().slice(0,8)+'01';$('rTo').value=T.today();
$('rType').onchange=fields;fields();
$('rView').onclick=view;
$('rPrint').onclick=async()=>{if(await view()){document.body.classList.add('prep');window.onafterprint=()=>document.body.classList.remove('prep');setTimeout(()=>window.print(),200);}};
$('rCsv').onclick=async()=>{
  if(!(await view()))return;
  const r=REP,nm=(r.employeeName||'all_teachers').replace(/\W+/g,'_')+'_'+r.from+'_to_'+r.to+'.csv';
  if(r.employeeName)T.csv(nm,['Date','Day','Check in','Check out','Status','Min late','Hours','Early leave','No check-out','Leave type','Note'],r.days.map(d=>[d.date,d.weekday,d.checkIn,d.checkOut,d.status,d.minutesLate,d.hours,d.earlyLeave,d.noCheckout,d.leaveType,d.note]));
  else T.csv(nm,['Name','School days','Present','Late','Absent','Excused','Early leave','No check-out','Hours'],r.summary.map(s=>[s.fullName,s.schoolDays,s.present,s.late,s.absent,s.excused,s.earlyLeave,s.noCheckout,s.hoursWorked]));
};
})();
